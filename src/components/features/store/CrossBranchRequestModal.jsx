import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Send, Search, Package, Truck, MessageSquare, CheckCircle2,
  Clock, Ban, Sparkles, AlertTriangle, Inbox, ChevronDown, ChevronUp,
  Plus, Minus, RefreshCw, Layers, Printer, History, Maximize2, Minimize2,
  Table, LayoutGrid, Download
} from 'lucide-react';
import ExcelJS from 'exceljs';
import { supabase } from '../../../utils/supabaseClient';
import { useToast } from '../../ui/ToastProvider';
import {
  CROSS_BRANCH_DEFAULT_TARGET,
  CROSS_BRANCH_SQL_NOTICE,
  applyRoCountsResetAfterCrossBranchSubmit,
  buildCrossBranchPayloadRows,
  buildCrossBranchStatusMap,
  formatUserActor,
  generateCrossBranchBatchId,
  getCrossBranchShortCode,
  getCrossBranchTargetBranch,
  groupCrossBranchBatches,
  isMissingCrossBranchColumnError,
} from '../../../utils/crossBranchRequest';
import { printA4RequisitionDocument } from '../../../utils/crossBranchPrint';

const MIN_SVL_STOCK_TO_REQUEST = 6; // สางปลายทาง <= 5 ชิ้น ห้ามเบิก ให้ไปเอาที่ DC แทน (ต้อง > 5 คือตั้งแต่ 6 ขึ้นไป)

const getQuickMessages = (targetBranchName) => [
  `ຂໍເບີກຕາມໃບ RO ຈາກສາງ ${targetBranchName}`,
  'ຂໍເບີກດ່ວນ ສິນຄ້າໜ້າຮ້ານຂາດ/ໃກ້ໝົດ',
  'ຝາກຈັດໃສ່ກ່ອງລໍຖ້າລົດຮອບບ່າຍ ຂອບໃຈ',
];

const CrossBranchRequestModal = ({
  isOpen,
  onClose,
  inventoryData = [],
  orderCounts = {},
  sourceBranch = 'ໂພນຕ້ອງ',
  targetBranch: targetBranchProp,
  currentUser,
  crossBranchRequests = [],
  initialTab = 'create',
  prefillBarcode = null,
  onSubmitted,
  onRefreshRequests,
  onOpenInbox,
}) => {
  const targetBranch = targetBranchProp || getCrossBranchTargetBranch(sourceBranch) || CROSS_BRANCH_DEFAULT_TARGET;
  const targetShort = getCrossBranchShortCode(targetBranch);
  const QUICK_MESSAGES = useMemo(() => getQuickMessages(targetBranch), [targetBranch]);
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyAvailableInSvl, setOnlyAvailableInSvl] = useState(true);
  const [onlyWithRoOrder, setOnlyWithRoOrder] = useState(false);
  const [selectedMap, setSelectedMap] = useState({}); // { [barcode]: qty }
  const [messageNote, setMessageNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expandedBatchId, setExpandedBatchId] = useState(null);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historyViewMode, setHistoryViewMode] = useState('sheet'); // 'sheet' (Excel-like) | 'cards'
  const [selectedHistoryBatchId, setSelectedHistoryBatchId] = useState(null); // null => auto-select newest bill; '__ALL__' => combined
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  // Deduplicate rows by barcode so multi-shelf items appear once with summed qty
  const catalogItems = useMemo(() => {
    const byBarcode = new Map();

    for (const row of inventoryData) {
      const bc = String(row.barcode || '').trim();
      if (!bc) continue;

      const rowQty = Number(row.qty || 0);
      const svlWhQty = Number(row.sivilayWarehouseQty || 0);
      const svlStoreQty = Number(row.sivilayStoreQty || 0);
      const rawRo = orderCounts?.[bc];
      const orderQty = rawRo !== undefined && rawRo !== null && rawRo !== '' ? Number(rawRo) : 0;

      if (!byBarcode.has(bc)) {
        const usableSvl = svlWhQty >= MIN_SVL_STOCK_TO_REQUEST ? svlWhQty : 0;
        byBarcode.set(bc, {
          barcode: bc,
          itemName: row.itemName || row.masterItemName || bc,
          category1: row.category1 || '',
          phonthongTotalQty: rowQty,
          shelves: row.rackLocation && row.rackLocation !== '—' ? [row.rackLocation] : [],
          sivilayWarehouseQty: svlWhQty,
          sivilayStoreQty: svlStoreQty,
          sivilayWhLocations: Array.isArray(row.sivilayWhLocations) ? row.sivilayWhLocations : [],
          orderQty,
          dcRemainder: orderQty > 0 ? Math.max(0, orderQty - usableSvl) : 0,
        });
      } else {
        const existing = byBarcode.get(bc);
        existing.phonthongTotalQty += rowQty;
        if (row.rackLocation && row.rackLocation !== '—' && !existing.shelves.includes(row.rackLocation)) {
          existing.shelves.push(row.rackLocation);
        }
        if (svlWhQty > existing.sivilayWarehouseQty) {
          existing.sivilayWarehouseQty = svlWhQty;
          existing.sivilayWhLocations = Array.isArray(row.sivilayWhLocations) ? row.sivilayWhLocations : existing.sivilayWhLocations;
          const usableSvl = svlWhQty >= MIN_SVL_STOCK_TO_REQUEST ? svlWhQty : 0;
          existing.dcRemainder = existing.orderQty > 0 ? Math.max(0, existing.orderQty - usableSvl) : 0;
        }
      }
    }

    return Array.from(byBarcode.values()).sort((a, b) => {
      // Prioritize items with RO order > 0 & SVL qty >= MIN_SVL_STOCK_TO_REQUEST first
      const aEligible = a.sivilayWarehouseQty >= MIN_SVL_STOCK_TO_REQUEST;
      const bEligible = b.sivilayWarehouseQty >= MIN_SVL_STOCK_TO_REQUEST;
      const aScore = (a.orderQty > 0 && aEligible ? 4 : 0) + (aEligible ? 2 : 0) + (a.phonthongTotalQty === 0 ? 1 : 0);
      const bScore = (b.orderQty > 0 && bEligible ? 4 : 0) + (bEligible ? 2 : 0) + (b.phonthongTotalQty === 0 ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return b.sivilayWarehouseQty - a.sivilayWarehouseQty;
    });
  }, [inventoryData, orderCounts]);

  const statusMap = useMemo(() => buildCrossBranchStatusMap(crossBranchRequests), [crossBranchRequests]);
  const batches = useMemo(() => groupCrossBranchBatches(crossBranchRequests), [crossBranchRequests]);

  const svlRacksByBarcode = useMemo(() => {
    const map = new Map();
    for (const c of catalogItems) {
      if (c.barcode && Array.isArray(c.sivilayWhLocations) && c.sivilayWhLocations.length > 0) {
        map.set(c.barcode, c.sivilayWhLocations);
      }
    }
    return map;
  }, [catalogItems]);

  const handlePrintBatch = async (batch) => {
    try {
      const enrichedItems = (batch.items || []).map((item) => ({
        ...item,
        sivilayWhLocations: svlRacksByBarcode.get(String(item.barcode || '').trim()) || [],
      }));
      await printA4RequisitionDocument({
        batchId: batch.batch_id,
        createdAt: batch.created_at,
        sourceBranch: batch.branch_id || sourceBranch,
        targetBranch: batch.target_branch_id || targetBranch,
        isCrossBranch: true,
        requestBy: batch.request_by,
        acceptedBy: batch.accepted_by,
        requestNote: batch.request_note,
        replyNote: batch.reply_note,
        items: enrichedItems,
        printedBy: formatUserActor(currentUser, `${sourceBranch} Staff`),
      });
    } catch (err) {
      toast.error('ບໍ່ສາມາດພິມເອກະສານໄດ້: ' + err.message);
    }
  };

  const stats = useMemo(() => {
    let availableAtSvl = 0;
    let roReadyAtSvl = 0;
    let roFullAtSvl = 0;
    let missingReadyAtSvl = 0;

    for (const item of catalogItems) {
      if (item.sivilayWarehouseQty >= MIN_SVL_STOCK_TO_REQUEST) {
        availableAtSvl++;
        if (item.orderQty > 0) {
          roReadyAtSvl++;
          if (item.sivilayWarehouseQty >= item.orderQty) roFullAtSvl++;
        }
        if (item.phonthongTotalQty === 0) missingReadyAtSvl++;
      }
    }

    const activeTrackingBatches = batches.filter((b) => b.pendingCount > 0 || b.acceptedCount > 0);
    const pendingBatches = batches.filter((b) => b.pendingCount > 0).length;
    const readyToReceiveBatches = batches.filter((b) => b.acceptedCount > 0).length;
    const receivedBatches = batches.filter(
      (b) => b.lifecycleStatus === 'received' || b.lifecycleStatus === 'mixed_received'
    ).length;
    const rejectedBatches = batches.filter((b) => b.lifecycleStatus === 'rejected').length;

    return {
      availableAtSvl,
      roReadyAtSvl,
      roFullAtSvl,
      missingReadyAtSvl,
      activeTrackingBatches,
      pendingBatches,
      readyToReceiveBatches,
      receivedBatches,
      rejectedBatches,
    };
  }, [catalogItems, batches]);

  const filteredHistoryBatches = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return batches.filter((batch) => {
      if (historyFilter === 'pending' && batch.lifecycleStatus !== 'pending') return false;
      if (
        historyFilter === 'awaiting_receive' &&
        batch.lifecycleStatus !== 'awaiting_receive' &&
        batch.lifecycleStatus !== 'partial_receive'
      ) return false;
      if (
        historyFilter === 'received' &&
        batch.lifecycleStatus !== 'received' &&
        batch.lifecycleStatus !== 'mixed_received'
      ) return false;
      if (historyFilter === 'rejected' && batch.lifecycleStatus !== 'rejected') return false;

      if (!q) return true;
      const inHeader =
        String(batch.batch_id || '').toLowerCase().includes(q) ||
        String(batch.request_by || '').toLowerCase().includes(q) ||
        String(batch.accepted_by || '').toLowerCase().includes(q) ||
        String(batch.store_confirmed_by || '').toLowerCase().includes(q) ||
        String(batch.request_note || '').toLowerCase().includes(q) ||
        String(batch.reply_note || '').toLowerCase().includes(q);
      if (inHeader) return true;
      return (batch.items || []).some(
        (item) =>
          String(item.barcode || '').toLowerCase().includes(q) ||
          String(item.product_name || '').toLowerCase().includes(q)
      );
    });
  }, [batches, historyFilter, historySearch]);

  const getBatchStatusMeta = (batch) => {
    switch (batch.lifecycleStatus) {
      case 'pending':
        return {
          label: `⏳ ລໍຖ້າສາງ ${batch.target_branch_id} ອະນຸມັດ`,
          badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700',
        };
      case 'awaiting_receive':
        return {
          label: `🚚 ${batch.target_branch_id} ອະນຸມັດແລ້ວ · ຍັງບໍ່ທັນຮັບເຂົ້າສາຂາ`,
          badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300 border border-sky-300 dark:border-sky-700',
        };
      case 'partial_receive':
        return {
          label: `🚚 ອະນຸມັດແລ້ວ · ຍັງຄ້າງຮັບເຂົ້າ ${batch.acceptedCount} ລາຍການ`,
          badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300 border border-sky-300 dark:border-sky-700',
        };
      case 'rejected':
        return {
          label: `❌ ສາງ ${batch.target_branch_id} ປະຕິເສດ`,
          badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 border border-rose-300 dark:border-rose-700',
        };
      case 'mixed_received':
        return {
          label: `✅ ຮັບເຂົ້າ ${batch.confirmedCount} · ❌ ປະຕິເສດ ${batch.rejectedCount}`,
          badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700',
        };
      default:
        return {
          label: `✅ ຮັບເຂົ້າສາຂາ ${batch.branch_id} ແລ້ວ`,
          badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700',
        };
    }
  };

  const formatDateTime = (dt) => (dt ? new Date(dt).toLocaleString('en-GB') : '-');

  const activeSheetBatch = useMemo(() => {
    if (selectedHistoryBatchId === '__ALL__') return null;
    if (selectedHistoryBatchId) {
      const found = filteredHistoryBatches.find((b) => b.batch_id === selectedHistoryBatchId);
      if (found) return found;
    }
    return filteredHistoryBatches[0] || null;
  }, [filteredHistoryBatches, selectedHistoryBatchId]);

  const sheetBatchesToRender = useMemo(() => {
    if (selectedHistoryBatchId === '__ALL__') return filteredHistoryBatches;
    return activeSheetBatch ? [activeSheetBatch] : [];
  }, [selectedHistoryBatchId, filteredHistoryBatches, activeSheetBatch]);

  const flattenedHistoryRows = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const batchById = new Map(batches.map((b) => [b.batch_id, b]));
    const rows = [];

    for (const batch of sheetBatchesToRender) {
      const headerMatched = !q || (
        String(batch.batch_id || '').toLowerCase().includes(q) ||
        String(batch.request_by || '').toLowerCase().includes(q) ||
        String(batch.accepted_by || '').toLowerCase().includes(q) ||
        String(batch.store_confirmed_by || '').toLowerCase().includes(q) ||
        String(batch.request_note || '').toLowerCase().includes(q) ||
        String(batch.reply_note || '').toLowerCase().includes(q)
      );

      for (const item of batch.items || []) {
        if (!headerMatched && q) {
          const itemMatch =
            String(item.barcode || '').toLowerCase().includes(q) ||
            String(item.product_name || '').toLowerCase().includes(q);
          if (!itemMatch) continue;
        }

        const svlState = item.status === 'rejected'
          ? 'rejected'
          : (item.status === 'accepted' || item.status === 'approved')
            ? 'accepted'
            : 'pending';

        const storeState = svlState === 'rejected'
          ? 'rejected'
          : svlState === 'pending'
            ? 'waiting_svl'
            : item.store_confirmed_at
              ? 'received'
              : 'not_received';

        rows.push({
          rowNo: rows.length + 1,
          batch: batchById.get(batch.batch_id) || batch,
          batchId: batch.batch_id,
          createdAt: item.created_at || batch.created_at,
          updatedAt: item.updated_at || batch.updated_at,
          barcode: item.barcode || '-',
          productName: item.product_name || '-',
          qty: Number(item.qty || 0),
          requestBy: item.request_by || batch.request_by || '-',
          requestNote: item.request_note || batch.request_note || '-',
          svlState,
          acceptedBy: item.accepted_by || batch.accepted_by || '-',
          replyNote: item.reply_note || batch.reply_note || '-',
          storeState,
          storeConfirmedBy: item.store_confirmed_by || '-',
          storeConfirmedAt: item.store_confirmed_at || null,
        });
      }
    }
    return rows;
  }, [sheetBatchesToRender, batches, historySearch]);

  const handleExportHistoryExcel = async () => {
    if (flattenedHistoryRows.length === 0) {
      toast.warning('ບໍ່ມີຂໍ້ມູນສຳລັບ Export Excel');
      return;
    }
    setIsExportingExcel(true);
    try {
      const workbook = new ExcelJS.Workbook();
      const ws = workbook.addWorksheet('Cross Branch History');

      const titleRow = ws.addRow([`ປະຫວັດຄຳຂໍເບີກສິນຄ້າຂ້າມສາຂາ (${sourceBranch} ← ${targetBranch})`]);
      ws.mergeCells('A1:M1');
      titleRow.font = { name: 'Phetsarath OT', size: 15, bold: true };
      titleRow.alignment = { horizontal: 'left', vertical: 'middle' };
      titleRow.height = 28;

      const subRow = ws.addRow([`Export ເມື່ອ: ${formatDateTime(new Date().toISOString())} · ລວມ ${flattenedHistoryRows.length} ລາຍການ`]);
      ws.mergeCells('A2:M2');
      subRow.font = { name: 'Phetsarath OT', size: 10, italic: true };

      const headers = [
        'ລ/ດ', 'ເລກບິນ (Batch ID)', 'ວັນ-ເວລາຂໍ', 'ບາໂຄ້ດ', 'ຊື່ສິນຄ້າ',
        'ຈຳນວນ', `ຜູ້ຂໍເບີກ (${sourceBranch})`, 'ຂໍ້ຄວາມຜູ້ຂໍ', `ສະຖານະ ${targetBranch}`,
        `ຜູ້ດຳເນີນການ (${targetBranch})`, 'ຂໍ້ຄວາມຕອບກັບ', `ຮັບເຂົ້າສາຂາ (${sourceBranch})`, 'ຜູ້ຮັບ & ເວລາຮັບເຂົ້າ'
      ];
      const hRow = ws.addRow(headers);
      hRow.height = 24;
      hRow.eachCell((cell) => {
        cell.font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      flattenedHistoryRows.forEach((r) => {
        const svlLabel = r.svlState === 'rejected'
          ? 'ປະຕິເສດ'
          : r.svlState === 'accepted'
            ? 'ອະນຸມັດແລ້ວ'
            : `ລໍຖ້າ ${targetShort}`;
        const storeLabel = r.storeState === 'received'
          ? 'ຮັບເຂົ້າສາຂາແລ້ວ'
          : r.storeState === 'not_received'
            ? 'ຍັງບໍ່ທັນຮັບເຂົ້າ'
            : r.storeState === 'rejected'
              ? '— (ປະຕິເສດ)'
              : `— (ລໍຖ້າ ${targetShort})`;
        const storeActorTime = r.storeState === 'received'
          ? `${r.storeConfirmedBy} (${formatDateTime(r.storeConfirmedAt)})`
          : '-';

        const row = ws.addRow([
          r.rowNo,
          r.batchId,
          formatDateTime(r.createdAt),
          r.barcode,
          r.productName,
          r.qty,
          r.requestBy,
          r.requestNote,
          svlLabel,
          r.acceptedBy,
          r.replyNote,
          storeLabel,
          storeActorTime,
        ]);

        row.eachCell((cell) => {
          cell.font = { name: 'Phetsarath OT', size: 10 };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
          cell.alignment = { vertical: 'middle' };
        });
        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(12).alignment = { horizontal: 'center', vertical: 'middle' };

        if (r.svlState === 'rejected') {
          row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
          row.getCell(9).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FFDC2626' } };
        } else if (r.svlState === 'accepted') {
          row.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
          row.getCell(9).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FF0369A1' } };
        }

        if (r.storeState === 'received') {
          row.getCell(12).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          row.getCell(12).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FF15803D' } };
        } else if (r.storeState === 'not_received') {
          row.getCell(12).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          row.getCell(12).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FFB45309' } };
        }
      });

      ws.columns = [
        { width: 6 }, { width: 22 }, { width: 20 }, { width: 18 }, { width: 34 },
        { width: 10 }, { width: 24 }, { width: 24 }, { width: 16 },
        { width: 24 }, { width: 26 }, { width: 20 }, { width: 30 },
      ];

      const buf = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const exportSuffix = activeSheetBatch ? activeSheetBatch.batch_id : `All_${new Date().toISOString().slice(0, 10)}`;
      a.download = `CrossBranch_${sourceBranch}_${exportSuffix}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success('✅ Export Excel ປະຫວັດຄຳຂໍສຳເລັດ!');
    } catch (err) {
      toast.error('Export Excel ຜິດພາດ: ' + err.message);
    } finally {
      setIsExportingExcel(false);
    }
  };

  const renderBatchItemRow = (item, keyPrefix = 'item') => (
    <div key={`${keyPrefix}-${item.id}`} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <p className="font-bold text-slate-800 dark:text-white truncate">{item.product_name}</p>
        <p className="font-mono text-[11px] text-slate-400">{item.barcode}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-black text-blue-600 dark:text-blue-400">
          ×{item.qty}
        </span>
        {item.status === 'rejected' ? (
          <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 font-black flex items-center gap-1 text-[11px]">
            <Ban size={12} /> {item.target_branch_id || targetBranch} ປະຕິເສດ
          </span>
        ) : item.store_confirmed_at ? (
          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-black text-[11px]">
            ✅ ຮັບເຂົ້າສາຂາແລ້ວ ({item.store_confirmed_by || '-'})
          </span>
        ) : item.status === 'accepted' || item.status === 'approved' ? (
          <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-black text-[11px]">
            ⚠️ {getCrossBranchShortCode(item.target_branch_id || targetBranch)} ອະນຸມັດ · ຍັງບໍ່ຮັບເຂົ້າສາຂາ
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-amber-600 font-black text-[11px]">
            ⏳ ລໍຖ້າ {item.target_branch_id || targetBranch} ອະນຸມັດ
          </span>
        )}
      </div>
    </div>
  );

  // Reset / apply prefill when opened + refresh latest request statuses
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab || 'create');
    if (onRefreshRequests) onRefreshRequests();

    if (prefillBarcode) {
      const targetItem = catalogItems.find((i) => i.barcode === String(prefillBarcode).trim());
      if (targetItem && targetItem.sivilayWarehouseQty >= MIN_SVL_STOCK_TO_REQUEST) {
        const defaultQty = targetItem.orderQty > 0
          ? Math.min(targetItem.orderQty, targetItem.sivilayWarehouseQty)
          : 1;
        setSelectedMap({ [targetItem.barcode]: defaultQty });
        setSearchTerm(targetItem.barcode);
      } else {
        setSelectedMap({});
        setSearchTerm(String(prefillBarcode));
        if (targetItem && targetItem.sivilayWarehouseQty < MIN_SVL_STOCK_TO_REQUEST) {
          toast.warning(
            `ສາງ ${targetBranch} ມີພຽງ ${targetItem.sivilayWarehouseQty} ຊິ້ນ (≤ 5) — ບໍ່ສາມາດເບີກໄດ້, ກະລຸນາໄປເອົາຢູ່ DC ແທນ`
          );
        }
      }
    } else {
      setSearchTerm('');
    }
  }, [isOpen, initialTab, prefillBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-sync when viewing Tracking or History tab
  useEffect(() => {
    if (!isOpen || (activeTab !== 'tracking' && activeTab !== 'history') || !onRefreshRequests) return;

    onRefreshRequests();
    if (stats.pendingBatches === 0 && stats.readyToReceiveBatches === 0) return;

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        onRefreshRequests();
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [isOpen, activeTab, stats.pendingBatches, stats.readyToReceiveBatches, onRefreshRequests]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (onlyAvailableInSvl && item.sivilayWarehouseQty < MIN_SVL_STOCK_TO_REQUEST) return false;
      if (onlyWithRoOrder && item.orderQty <= 0) return false;
      if (!q) return true;
      const racks = (item.sivilayWhLocations || []).map((l) => l.rack).join(' ').toLowerCase();
      return (
        item.barcode.toLowerCase().includes(q) ||
        item.itemName.toLowerCase().includes(q) ||
        item.category1.toLowerCase().includes(q) ||
        racks.includes(q)
      );
    });
  }, [catalogItems, searchTerm, onlyAvailableInSvl, onlyWithRoOrder]);

  const applyPreset = (mode) => {
    const next = {};
    let skippedPending = 0;

    for (const item of catalogItems) {
      if (item.sivilayWarehouseQty < MIN_SVL_STOCK_TO_REQUEST) continue;
      const isAlreadyPending = Boolean(statusMap[item.barcode]?.hasPending);

      let matches = false;
      let qty = 1;

      if (mode === 'ro_all' && item.orderQty > 0) {
        matches = true;
        qty = Math.min(item.orderQty, item.sivilayWarehouseQty);
      } else if (mode === 'ro_full' && item.orderQty > 0 && item.sivilayWarehouseQty >= item.orderQty) {
        matches = true;
        qty = item.orderQty;
      } else if (mode === 'missing_svl' && item.phonthongTotalQty === 0) {
        matches = true;
        qty = Math.min(1, item.sivilayWarehouseQty);
      }

      if (matches) {
        if (isAlreadyPending) {
          skippedPending++;
        } else {
          next[item.barcode] = Math.max(1, qty);
        }
      }
    }

    setSelectedMap(next);
    const count = Object.keys(next).length;
    if (count === 0) {
      toast.info(
        skippedPending > 0
          ? `ລາຍການທີ່ກົງເງື່ອນໄຂ (${skippedPending} ລາຍການ) ກຳລັງລໍຖ້າ ${targetBranch} ອະນຸມັດຢູ່ແລ້ວ`
          : 'ບໍ່ພົບລາຍການທີ່ກົງຕາມເງື່ອນໄຂ'
      );
    } else if (skippedPending > 0) {
      toast.success(`ເລືອກ ${count} ລາຍການ (ຂ້າມ ${skippedPending} ລາຍການທີ່ຄ້າງສົ່ງຢູ່ແລ້ວ)`);
    } else {
      toast.success(`ເລືອກ ${count} ລາຍການພ້ອມຂໍເບີກຈາກ ${targetBranch}`);
    }
  };

  const toggleItem = (item) => {
    if (item.sivilayWarehouseQty < MIN_SVL_STOCK_TO_REQUEST) {
      toast.warning(
        item.sivilayWarehouseQty <= 0
          ? `ສາງ ${targetBranch} ບໍ່ມີສະຕັອກສິນຄ້ານີ້ — ກະລຸນາໄປເອົາຢູ່ DC ແທນ`
          : `ສາງ ${targetBranch} ມີພຽງ ${item.sivilayWarehouseQty} ຊິ້ນ (≤ 5) — ບໍ່ສາມາດເບີກໄດ້, ກະລຸນາໄປເອົາຢູ່ DC ແທນ`
      );
      return;
    }
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[item.barcode] !== undefined) {
        delete next[item.barcode];
      } else {
        const defaultQty = item.orderQty > 0 ? Math.min(item.orderQty, item.sivilayWarehouseQty) : 1;
        next[item.barcode] = Math.max(1, defaultQty);
      }
      return next;
    });
  };

  const updateItemQty = (item, rawVal) => {
    const num = parseInt(rawVal, 10);
    if (Number.isNaN(num) || num <= 0) {
      setSelectedMap((prev) => ({ ...prev, [item.barcode]: 1 }));
      return;
    }
    const capped = Math.min(num, item.sivilayWarehouseQty);
    setSelectedMap((prev) => ({ ...prev, [item.barcode]: capped }));
  };

  const selectedEntries = useMemo(() => {
    const byBc = new Map(catalogItems.map((i) => [i.barcode, i]));
    return Object.entries(selectedMap)
      .map(([bc, qty]) => {
        const item = byBc.get(bc);
        if (!item) return null;
        return {
          ...item,
          requestQty: Math.min(Math.max(1, Number(qty || 1)), item.sivilayWarehouseQty),
          stockAtRequest: item.phonthongTotalQty,
        };
      })
      .filter(Boolean);
  }, [selectedMap, catalogItems]);

  const totalSelectedUnits = useMemo(
    () => selectedEntries.reduce((sum, i) => sum + i.requestQty, 0),
    [selectedEntries]
  );

  const totalDcRemainder = useMemo(
    () => selectedEntries.reduce((sum, i) => sum + (i.orderQty > 0 ? Math.max(0, i.orderQty - i.requestQty) : 0), 0),
    [selectedEntries]
  );

  const handleSubmit = async () => {
    if (selectedEntries.length === 0) {
      toast.warning('ກະລຸນາເລືອກສິນຄ້າຢ່າງໜ້ອຍ 1 ລາຍການ');
      return;
    }

    const blockedItems = selectedEntries.filter((i) => i.sivilayWarehouseQty < MIN_SVL_STOCK_TO_REQUEST);
    if (blockedItems.length > 0) {
      toast.warning(
        `ມີ ${blockedItems.length} ລາຍການທີ່ສາງ ${targetBranch} ມີ ≤ 5 ຊິ້ນ — ບໍ່ສາມາດເບີກໄດ້, ກະລຸນາໄປເອົາຢູ່ DC ແທນ`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const batchId = generateCrossBranchBatchId();
      const requesterStr = formatUserActor(currentUser, `${sourceBranch} Staff`);
      const rows = buildCrossBranchPayloadRows({
        items: selectedEntries,
        sourceBranch,
        targetBranch,
        requesterStr,
        note: messageNote,
        batchId,
      });

      const { error } = await supabase.from('store_requests').insert(rows);
      if (error) throw error;

      // Smart-reset Phonthong physical_count & order_qty so next RO cycle stays unambiguous
      const roResetRes = await applyRoCountsResetAfterCrossBranchSubmit({
        supabaseClient: supabase,
        items: selectedEntries,
        branchId: sourceBranch,
        updatedBy: requesterStr,
      });

      if (roResetRes.error) {
        toast.success(
          `🚚 ສົ່ງຄຳຂໍ ${rows.length} ລາຍການ (${totalSelectedUnits} ຊິ້ນ) + ຂໍ້ຄວາມແຈ້ງເຕືອນໄປສາງ ${targetBranch} ສຳເລັດ!`
        );
        toast.warning(`ລ້າງຄ່ານັບ/ສັ່ງ RO ອັດຕະໂນມັດບໍ່ສຳເລັດ: ${roResetRes.error.message}`);
      } else if (roResetRes.remainingDcCount > 0) {
        toast.success(
          `🚚 ສົ່ງຄຳຂໍ ${rows.length} ລາຍການ (${totalSelectedUnits} ຊິ້ນ) ໄປ ${targetBranch} ສຳເລັດ! (ລ້າງຄ່າ RO ແລະ ເຫຼືອຍອດສັ່ງ DC ${roResetRes.remainingDcCount} ລາຍການ)`
        );
      } else {
        toast.success(
          `🚚 ສົ່ງຄຳຂໍ ${rows.length} ລາຍການ (${totalSelectedUnits} ຊິ້ນ) ໄປ ${targetBranch} ສຳເລັດ! (ລ້າງຄ່ານັບ/ສັ່ງ RO ແລ້ວ)`
        );
      }

      setSelectedMap({});
      setMessageNote('');
      if (onSubmitted) await onSubmitted(batchId);
      setActiveTab('tracking');
    } catch (err) {
      console.error('CrossBranchRequest submit error:', err);
      if (isMissingCrossBranchColumnError(err)) {
        toast.error(CROSS_BRANCH_SQL_NOTICE, 7000);
      } else {
        toast.error('ສົ່ງຄຳຂໍບໍ່ສຳເລັດ: ' + err.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/75 backdrop-blur-md animate-fade-in ${
        isFullscreen ? 'p-0' : 'p-0 sm:p-4'
      }`}
      onClick={(e) => { if (e.target === e.currentTarget && !isFullscreen) onClose(); }}
    >
      <div
        className={`w-full bg-slate-50 dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
          isFullscreen
            ? 'h-screen max-w-none rounded-none border-0'
            : 'h-full sm:h-[94vh] sm:max-w-[95vw] xl:max-w-7xl sm:rounded-[2rem] border-0 sm:border border-white/20 dark:border-slate-800'
        }`}
      >

        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="px-4 sm:px-7 py-4 sm:py-5 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-700 text-white shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 sm:p-3 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 shrink-0">
              <Truck size={22} className="sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-xl font-black tracking-tight truncate">
                  ຂໍເບີກສິນຄ້າຂ້າມສາຂາ
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-[10px] font-black tracking-wider">
                  {sourceBranch} ← {targetBranch}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-sky-100 font-medium mt-0.5 truncate">
                ເລືອກສິນຄ້າທີ່ສາງ {targetBranch} ມີຈຳນວນ ແລ້ວສົ່ງຂໍ້ຄວາມແຈ້ງເຕືອນຫາພະນັກງານສາງ {targetBranch} ແບບ Real-time
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-2.5 rounded-xl bg-white/15 hover:bg-white/25 transition-all active:scale-95 text-xs font-black"
              title={isFullscreen ? 'ຫຍໍ້ຂະໜາດໜ້າຕ່າງ' : 'ຂະຫຍາຍເຕັມຈໍ (Fullscreen)'}
            >
              {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              <span className="hidden sm:inline">{isFullscreen ? 'ຫຍໍ້ຈໍ' : 'ເຕັມຈໍ'}</span>
            </button>
            {onRefreshRequests && (
              <button
                onClick={onRefreshRequests}
                className="p-2 sm:p-2.5 rounded-xl bg-white/15 hover:bg-white/25 transition-all active:scale-95"
                title="ໂຫຼດສະຖານະໃໝ່"
              >
                <RefreshCw size={18} />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 sm:p-2.5 rounded-xl bg-white/15 hover:bg-rose-500 transition-all active:scale-95"
              title="ປິດ"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* ── Tabs Bar ───────────────────────────────────────────── */}
        <div className="px-4 sm:px-7 py-2.5 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('create')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all ${
                activeTab === 'create'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Package size={16} />
              <span>ສ້າງຄຳຂໍໃໝ່</span>
              <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${activeTab === 'create' ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'}`}>
                {targetShort} ມີ {stats.availableAtSvl}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('tracking')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all ${
                activeTab === 'tracking'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/25'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <MessageSquare size={16} />
              <span>ຕິດຕາມ &amp; ຂໍ້ຄວາມຕອບກັບ</span>
              {(stats.pendingBatches > 0 || stats.readyToReceiveBatches > 0) && (
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                  stats.readyToReceiveBatches > 0
                    ? 'bg-emerald-500 text-white animate-pulse'
                    : 'bg-amber-500 text-white'
                }`}>
                  {stats.readyToReceiveBatches > 0 ? `${stats.readyToReceiveBatches} ພ້ອມຮັບ` : `${stats.pendingBatches} ລໍຖ້າ`}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('history')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all ${
                activeTab === 'history'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <History size={16} />
              <span>ປະຫວັດການຂໍລະອຽດ</span>
              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                activeTab === 'history'
                  ? 'bg-white/20 dark:bg-slate-900/15 text-white dark:text-slate-900'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}>
                {batches.length}
              </span>
            </button>
          </div>

          {stats.readyToReceiveBatches > 0 && onOpenInbox && (
            <button
              onClick={() => {
                onClose();
                onOpenInbox();
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black shadow-md shadow-emerald-500/25 transition-all active:scale-95"
            >
              <Inbox size={15} />
              <span>ເປີດ Inbox ກົດຮັບເຄື່ອງ ({stats.readyToReceiveBatches} ບິນ)</span>
            </button>
          )}
        </div>

        {/* ── Tab 1: Create Request ──────────────────────────────── */}
        {activeTab === 'create' && (
          <>
            {/* Quick Preset & Search Controls */}
            <div className="px-4 sm:px-7 py-3 bg-slate-100/70 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 mr-1">
                  ເລືອກດ່ວນ:
                </span>
                <button
                  onClick={() => applyPreset('ro_all')}
                  disabled={stats.roReadyAtSvl === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-black shadow-sm transition-all active:scale-95"
                >
                  <Sparkles size={13} />
                  <span>ດຶງຕາມຍອດສັ່ງ RO ({stats.roReadyAtSvl})</span>
                </button>
                <button
                  onClick={() => applyPreset('ro_full')}
                  disabled={stats.roFullAtSvl === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-black shadow-sm transition-all active:scale-95"
                >
                  <CheckCircle2 size={13} />
                  <span>ສະເພາະ {targetShort} ພໍຄົບ 100% ({stats.roFullAtSvl})</span>
                </button>
                <button
                  onClick={() => applyPreset('missing_svl')}
                  disabled={stats.missingReadyAtSvl === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] font-black shadow-sm transition-all active:scale-95"
                >
                  <AlertTriangle size={13} />
                  <span>ສິນຄ້າ 0 ທີ່ {targetShort} ມີ ({stats.missingReadyAtSvl})</span>
                </button>
                {Object.keys(selectedMap).length > 0 && (
                  <button
                    onClick={() => setSelectedMap({})}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-rose-500 text-[11px] font-black hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-all"
                  >
                    ລ້າງທີ່ເລືອກ ({Object.keys(selectedMap).length})
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={`ຄົ້ນຫາ Barcode, ຊື່ສິນຄ້າ, ໝວດໝູ່, ຫຼື ໂລເຄຊັ່ນ ${targetShort}...`}
                    className="w-full h-10 pl-10 pr-9 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setOnlyAvailableInSvl((v) => !v)}
                    className={`px-3 h-10 rounded-xl border text-xs font-black transition-all ${
                      onlyAvailableInSvl
                        ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    ✓ ສະເພາະ {targetShort} &gt; 5
                  </button>
                  <button
                    onClick={() => setOnlyWithRoOrder((v) => !v)}
                    className={`px-3 h-10 rounded-xl border text-xs font-black transition-all ${
                      onlyWithRoOrder
                        ? 'bg-amber-50 dark:bg-amber-900/30 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    📋 ມີຄ່າສັ່ງ RO
                  </button>
                </div>
              </div>
            </div>

            {/* Catalog Selection List */}
            <div className="flex-1 overflow-y-auto p-4 sm:px-7 space-y-2.5 custom-scrollbar">
              {filteredItems.length === 0 ? (
                <div className="py-16 text-center flex flex-col items-center gap-3 text-slate-400">
                  <Layers size={42} className="opacity-40" />
                  <p className="font-bold text-sm">ບໍ່ພົບສິນຄ້າທີ່ກົງຕາມເງື່ອນໄຂ</p>
                  <p className="text-xs">ລອງປິດຕົວກອງ ຫຼື ປ່ຽນຄຳຄົ້ນຫາ</p>
                </div>
              ) : (
                filteredItems.slice(0, 200).map((item) => {
                  const isSelected = selectedMap[item.barcode] !== undefined;
                  const currentReqQty = isSelected
                    ? selectedMap[item.barcode]
                    : (item.orderQty > 0 ? Math.min(item.orderQty, item.sivilayWarehouseQty) : 1);
                  const bcStatus = statusMap[item.barcode];
                  const canSelect = item.sivilayWarehouseQty >= MIN_SVL_STOCK_TO_REQUEST;

                  return (
                    <div
                      key={item.barcode}
                      onClick={() => toggleItem(item)}
                      className={`p-3 sm:p-4 rounded-2xl border-2 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        !canSelect
                          ? 'opacity-50 bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                          : isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500 shadow-md shadow-blue-500/10'
                            : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700/70 hover:border-sky-300 dark:hover:border-sky-700'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {/* Selection indicator */}
                        <div className={`mt-0.5 w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all ${
                          isSelected
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}>
                          {isSelected && <CheckCircle2 size={15} />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-black text-sm text-slate-800 dark:text-white truncate">
                              {item.itemName}
                            </h4>
                            {item.category1 && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-300">
                                {item.category1}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                              {item.barcode}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              item.phonthongTotalQty === 0
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            }`}>
                              {sourceBranch}: {item.phonthongTotalQty}
                            </span>
                            {item.orderQty > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                RO ສັ່ງ: {item.orderQty}
                              </span>
                            )}
                            {bcStatus?.hasPending && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300 border border-orange-300 dark:border-orange-700">
                                ⏳ ກຳລັງຂໍຄ້າງຢູ່ ({bcStatus.pendingQty})
                              </span>
                            )}
                            {bcStatus?.hasAcceptedUnconfirmed && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                                🚚 {targetShort} ອະນຸມັດແລ້ວ ({bcStatus.acceptedUnconfirmedQty})
                              </span>
                            )}
                          </div>

                          {/* Supplier Racks */}
                          {item.sivilayWhLocations.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-1.5">
                              {item.sivilayWhLocations.map((loc, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-200"
                                >
                                  {targetShort} Rack {loc.rack} · {loc.qty}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right side: SVL qty & Request Qty Stepper */}
                      <div
                        className="flex items-center justify-between sm:justify-end gap-3 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className={`text-left sm:text-right px-3 py-1.5 rounded-xl border ${
                          canSelect
                            ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800'
                            : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                        }`}>
                          <p className={`text-[9px] font-black uppercase leading-none ${canSelect ? 'text-sky-500' : 'text-rose-500'}`}>
                            ສາງ {targetBranch}
                          </p>
                          <p className={`text-lg font-black leading-tight mt-0.5 ${canSelect ? 'text-sky-700 dark:text-sky-300' : 'text-rose-600 dark:text-rose-400'}`}>
                            {item.sivilayWarehouseQty}
                          </p>
                        </div>

                        {!canSelect && (
                          <button
                            type="button"
                            onClick={() => toggleItem(item)}
                            className="px-3 py-2 rounded-xl bg-violet-100 dark:bg-violet-950/60 border border-violet-300 dark:border-violet-700 text-violet-700 dark:text-violet-300 text-[11px] font-black whitespace-nowrap"
                          >
                            🏢 {targetShort} ≤ 5 · ໄປເອົາຢູ່ DC ແທນ
                          </button>
                        )}

                        {canSelect && (
                          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-xl p-1">
                            <button
                              onClick={() => {
                                if (!isSelected) {
                                  setSelectedMap((prev) => ({ ...prev, [item.barcode]: 1 }));
                                } else {
                                  updateItemQty(item, currentReqQty - 1);
                                }
                              }}
                              className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 flex items-center justify-center text-slate-600 dark:text-slate-300"
                            >
                              <Minus size={14} />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={item.sivilayWarehouseQty}
                              value={isSelected ? selectedMap[item.barcode] : ''}
                              placeholder={String(currentReqQty)}
                              onChange={(e) => {
                                if (!isSelected) {
                                  setSelectedMap((prev) => ({ ...prev, [item.barcode]: 1 }));
                                }
                                updateItemQty(item, e.target.value);
                              }}
                              className="w-14 text-center font-black text-sm text-blue-600 dark:text-blue-400 bg-transparent focus:outline-none"
                            />
                            <button
                              onClick={() => {
                                if (!isSelected) {
                                  setSelectedMap((prev) => ({
                                    ...prev,
                                    [item.barcode]: Math.min(currentReqQty, item.sivilayWarehouseQty),
                                  }));
                                } else {
                                  updateItemQty(item, currentReqQty + 1);
                                }
                              }}
                              className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 flex items-center justify-center text-slate-600 dark:text-slate-300"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              {filteredItems.length > 200 && (
                <p className="text-center text-xs text-slate-400 py-2 font-bold">
                  ສະແດງ 200 ລາຍການທຳອິດ — ກະລຸນາໃຊ້ຊ່ອງຄົ້ນຫາເພື່ອລະບຸສິນຄ້າທີ່ຕ້ອງການ
                </p>
              )}
            </div>

            {/* Footer Message & Submit */}
            <div className="px-4 sm:px-7 py-4 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 space-y-3 shrink-0">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                  <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <MessageSquare size={14} className="text-blue-500" />
                    <span>ຂໍ້ຄວາມແຈ້ງເຕືອນຫາພະນັກງານສາງ {targetBranch} (Message):</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_MESSAGES.map((msg, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setMessageNote(msg)}
                        className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 hover:bg-blue-50 dark:hover:bg-blue-900/40 text-[10px] font-bold text-slate-600 dark:text-slate-300 transition-colors"
                      >
                        + {msg}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={messageNote}
                  onChange={(e) => setMessageNote(e.target.value)}
                  placeholder={`ພິມຂໍ້ຄວາມເຖິງສາງ ${targetBranch} ເຊັ່ນ: ຂໍເບີກຮອບບ່າຍ ຫຼື ໝາຍເຫດສິນຄ້າດ່ວນ...`}
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  <span>ເລືອກແລ້ວ: </span>
                  <span className="text-blue-600 dark:text-blue-400 font-black">{selectedEntries.length} ລາຍການ</span>
                  <span> · </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-black">{totalSelectedUnits} ຊິ້ນ</span>
                  {totalDcRemainder > 0 && (
                    <span className="ml-2 text-amber-600 dark:text-amber-400">
                      (ສ່ວນຂາດຈາກ RO {totalDcRemainder} ຊິ້ນ ໄປອອກ RO DC)
                    </span>
                  )}
                </div>

                <button
                  onClick={handleSubmit}
                  disabled={isSubmitting || selectedEntries.length === 0}
                  className="flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm shadow-lg shadow-blue-500/30 transition-all active:scale-95"
                >
                  {isSubmitting ? <RefreshCw size={18} className="animate-spin" /> : <Send size={18} />}
                  <span>
                    {isSubmitting ? 'ກຳລັງສົ່ງຄຳຂໍ...' : `ສົ່ງຄຳຂໍ & ແຈ້ງເຕືອນສາງ ${targetBranch}`}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* ── Tab 2: Active Tracking & Replies (Pending / Awaiting Store Receive only) ── */}
        {activeTab === 'tracking' && (
          <div className="flex-1 overflow-y-auto p-4 sm:px-7 space-y-4 custom-scrollbar">
            {stats.activeTrackingBatches.length === 0 ? (
              <div className="py-16 text-center flex flex-col items-center gap-3 text-slate-400">
                <CheckCircle2 size={46} className="text-emerald-400 opacity-70" />
                <p className="font-black text-base text-slate-700 dark:text-slate-200">
                  ບໍ່ມີລາຍການຄ້າງລໍຖ້າດຳເນີນການ
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ບິນທີ່ສາຂາຮັບເຂົ້າແລ້ວ ຫຼື ຖືກປະຕິເສດ ຈະຖືກຍ້າຍໄປຢູ່ໃນຫ້ອງ "ປະຫວັດການຂໍລະອຽດ" ທັງໝົດ
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                  {batches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black shadow-md transition-all active:scale-95"
                    >
                      <History size={14} />
                      <span>ເບິ່ງປະຫວັດການຂໍລະອຽດ ({batches.length} ບິນ)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('create')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md transition-all active:scale-95"
                  >
                    <Package size={14} />
                    <span>+ ສ້າງຄຳຂໍໃໝ່</span>
                  </button>
                </div>
              </div>
            ) : (
              stats.activeTrackingBatches.map((batch) => {
                const isExpanded = expandedBatchId === batch.batch_id;
                const meta = getBatchStatusMeta(batch);

                return (
                  <div
                    key={batch.batch_id}
                    className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden"
                  >
                    <div
                      onClick={() => setExpandedBatchId(isExpanded ? null : batch.batch_id)}
                      className="p-4 sm:p-5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-sm text-blue-600 dark:text-blue-400">
                            {batch.batch_id}
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                          <span className="flex items-center gap-1">
                            <Clock size={13} />
                            {formatDateTime(batch.created_at)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePrintBatch(batch);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-black transition-colors"
                            title="ພິມໃບຂໍເບີກ A4 (ຂາວ-ດຳ)"
                          >
                            <Printer size={13} />
                            <span>ພິມ A4</span>
                          </button>
                          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-600 dark:text-slate-300 font-bold">
                        <span>📦 {batch.items.length} ລາຍການ ({batch.totalQty} ຊິ້ນ)</span>
                        <span>👤 ຜູ້ຂໍ: {batch.request_by}</span>
                        {batch.accepted_by && <span>✅ ຜູ້ຈັດການ ({getCrossBranchShortCode(batch.target_branch_id || targetBranch)}): {batch.accepted_by}</span>}
                      </div>

                      {batch.request_note && (
                        <div className="mt-2.5 p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200 font-bold">
                          💬 ຂໍ້ຄວາມຈາກ {batch.branch_id}: &quot;{batch.request_note}&quot;
                        </div>
                      )}

                      {batch.reply_note && (
                        <div className="mt-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 font-bold">
                          📩 ຂໍ້ຄວາມຕອບກັບຈາກ {batch.target_branch_id}: &quot;{batch.reply_note}&quot;
                        </div>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 divide-y divide-slate-100 dark:divide-slate-800 px-4 sm:px-5">
                        {batch.items.map((item) => renderBatchItemRow(item, 'trk'))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ── Tab 3: Detailed Request History Room ───────────────── */}
        {activeTab === 'history' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Search, View Switcher (Excel Sheet vs Cards), Fullscreen & Export */}
            <div className="px-4 sm:px-7 py-3 bg-slate-100/80 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="ຄົ້ນຫາປະຫວັດດ້ວຍ ເລກບິນ, ບາໂຄ້ດ, ຊື່ສິນຄ້າ, ຜູ້ຂໍ, ຜູ້ອະນຸມັດ ຫຼື ໝາຍເຫດ..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  {/* View Mode Toggle: Excel Sheet vs Cards */}
                  <div className="inline-flex rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1">
                    <button
                      type="button"
                      onClick={() => setHistoryViewMode('sheet')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                        historyViewMode === 'sheet'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Table size={14} />
                      <span>ແບບ Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryViewMode('cards')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                        historyViewMode === 'cards'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <LayoutGrid size={14} />
                      <span>ແບບກາດ</span>
                    </button>
                  </div>

                  {/* Export Excel Button */}
                  <button
                    type="button"
                    onClick={handleExportHistoryExcel}
                    disabled={isExportingExcel || flattenedHistoryRows.length === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-black shadow-sm transition-all active:scale-95"
                  >
                    <Download size={14} />
                    <span>{isExportingExcel ? 'ກຳລັງ Export...' : 'Export Excel'}</span>
                  </button>

                  {!isFullscreen && (
                    <button
                      type="button"
                      onClick={() => setIsFullscreen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-xs font-black shadow-sm transition-all active:scale-95"
                    >
                      <Maximize2 size={14} />
                      <span>ຂະຫຍາຍເຕັມຈໍ</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'all', label: 'ທັງໝົດ', count: batches.length, activeCls: 'bg-slate-900 dark:bg-white text-white dark:text-slate-900' },
                    { id: 'received', label: '✅ ຮັບເຂົ້າສາຂາແລ້ວ', count: stats.receivedBatches, activeCls: 'bg-emerald-600 text-white' },
                    { id: 'awaiting_receive', label: `🚚 ${targetShort} ຮັບແລ້ວ · ຍັງບໍ່ຮັບເຂົ້າສາຂາ`, count: stats.readyToReceiveBatches, activeCls: 'bg-sky-600 text-white' },
                    { id: 'pending', label: `⏳ ລໍຖ້າ ${targetShort} ອະນຸມັດ`, count: stats.pendingBatches, activeCls: 'bg-amber-500 text-white' },
                    { id: 'rejected', label: '❌ ຖືກປະຕິເສດ', count: stats.rejectedBatches, activeCls: 'bg-rose-600 text-white' },
                  ].map((tabOpt) => (
                    <button
                      key={tabOpt.id}
                      type="button"
                      onClick={() => setHistoryFilter(tabOpt.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-black transition-all flex items-center gap-1.5 ${
                        historyFilter === tabOpt.id
                          ? `${tabOpt.activeCls} shadow-sm`
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span>{tabOpt.label}</span>
                      <span className="opacity-80">({tabOpt.count})</span>
                    </button>
                  ))}
                </div>

                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  ສະແດງ <span className="font-black text-slate-800 dark:text-white">{flattenedHistoryRows.length}</span> ລາຍການ ({filteredHistoryBatches.length} ບິນ)
                </div>
              </div>
            </div>

            {historyViewMode === 'sheet' ? (
              <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-white dark:bg-slate-950">
                {filteredHistoryBatches.length === 0 ? (
                  <div className="flex-1 py-16 text-center flex flex-col items-center justify-center gap-3 text-slate-400">
                    <History size={46} className="opacity-30" />
                    <p className="font-black text-base text-slate-600 dark:text-slate-300">
                      ບໍ່ພົບປະຫວັດຄຳຂໍທີ່ຕົງກັບເງື່ອນໄຂ
                    </p>
                    <p className="text-xs">ລອງປ່ຽນຕົວກອງສະຖານະ ຫຼື ຄຳຄົ້ນຫາ</p>
                  </div>
                ) : (
                  <>
                    {/* Left Batch Selector (Select Batch ID first so sheets never mix!) */}
                    <aside className="lg:w-72 xl:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/80 flex flex-col overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          📋 ເລືອກເລກທີບິນ ({filteredHistoryBatches.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryBatchId(selectedHistoryBatchId === '__ALL__' ? null : '__ALL__')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all ${
                            selectedHistoryBatchId === '__ALL__'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                          title="ກົດເພື່ອເບິ່ງທຸກບິນລວມກັນ"
                        >
                          ທຸກບິນລວມກັນ
                        </button>
                      </div>

                      <div className="flex lg:flex-col gap-2 p-2.5 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto custom-scrollbar">
                        {filteredHistoryBatches.map((batch) => {
                          const isSelected = selectedHistoryBatchId !== '__ALL__' && activeSheetBatch?.batch_id === batch.batch_id;
                          const meta = getBatchStatusMeta(batch);
                          return (
                            <button
                              key={`pick-${batch.batch_id}`}
                              type="button"
                              onClick={() => setSelectedHistoryBatchId(batch.batch_id)}
                              className={`text-left shrink-0 lg:shrink lg:w-full min-w-[220px] lg:min-w-0 p-2.5 rounded-xl border transition-all ${
                                isSelected
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 ring-2 ring-emerald-500/25 shadow-sm'
                                  : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className={`font-mono text-xs font-black truncate ${
                                  isSelected ? 'text-emerald-700 dark:text-emerald-300' : 'text-blue-600 dark:text-blue-400'
                                }`}>
                                  {batch.batch_id}
                                </span>
                                <span className="text-[10px] font-bold text-slate-400 shrink-0">
                                  {batch.items.length} SKU
                                </span>
                              </div>
                              <div className="mt-1">
                                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black max-w-full truncate ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                              </div>
                              <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400 gap-2">
                                <span className="truncate">{formatDateTime(batch.created_at)}</span>
                                <span className="font-black text-slate-700 dark:text-slate-200 shrink-0">{batch.totalQty} ຊິ້ນ</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </aside>

                    {/* Right Pane: Selected Batch Excel Sheet */}
                    <div className="flex-1 flex flex-col overflow-hidden min-w-0">
                      {activeSheetBatch && (
                        <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/20 border-b border-emerald-200/80 dark:border-emerald-900/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-xs font-black text-slate-500 dark:text-slate-400">ກຳລັງເບິ່ງບິນ:</span>
                            <span className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-300">
                              {activeSheetBatch.batch_id}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${getBatchStatusMeta(activeSheetBatch).badgeClass}`}>
                              {getBatchStatusMeta(activeSheetBatch).label}
                            </span>
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              · {activeSheetBatch.items.length} ລາຍການ ({activeSheetBatch.totalQty} ຊິ້ນ)
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {activeSheetBatch.acceptedCount > 0 && onOpenInbox && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenInbox();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black"
                              >
                                <Inbox size={12} />
                                <span>ໄປ Inbox ກົດຮັບເຂົ້າ</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePrintBatch(activeSheetBatch)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-black transition-colors"
                            >
                              <Printer size={12} />
                              <span>ພິມ A4 ບິນນີ້</span>
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex-1 overflow-auto custom-scrollbar">
                        <table className="w-full border-collapse text-left text-xs min-w-[1380px]">
                          <thead className="sticky top-0 z-10 bg-emerald-700 text-white shadow-sm">
                            <tr>
                              <th className="border border-emerald-600 px-2.5 py-2.5 text-center font-black w-11">#</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ເລກທີບິນ (Batch ID)</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ວັນ-ເວລາຂໍ</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ບາໂຄ້ດ</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black min-w-[210px]">ຊື່ສິນຄ້າ</th>
                              <th className="border border-emerald-600 px-2.5 py-2.5 text-center font-black whitespace-nowrap">ຈຳນວນ</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ຜູ້ຂໍເບີກ ({sourceBranch})</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black min-w-[160px]">ຂໍ້ຄວາມຜູ້ຂໍ</th>
                              <th className="border border-emerald-600 px-3 py-2.5 text-center font-black whitespace-nowrap">ສະຖານະ {targetBranch}</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ຜູ້ດຳເນີນການ ({targetBranch})</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black min-w-[160px]">ຂໍ້ຄວາມຕອບກັບ</th>
                              <th className="border border-emerald-600 px-3 py-2.5 text-center font-black whitespace-nowrap">ຮັບເຂົ້າສາຂາ ({sourceBranch})</th>
                              <th className="border border-emerald-600 px-3 py-2.5 font-black whitespace-nowrap">ຜູ້ຮັບ &amp; ເວລາຮັບເຂົ້າ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {flattenedHistoryRows.map((r) => (
                              <tr
                                key={`sheet-${r.batchId}-${r.barcode}-${r.rowNo}`}
                                className="odd:bg-white even:bg-slate-50/90 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 transition-colors"
                              >
                                <td className="border border-slate-200 dark:border-slate-800 px-2 py-2 text-center font-mono text-[11px] font-bold text-slate-400">
                                  {r.rowNo}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="font-mono font-black text-blue-600 dark:text-blue-400 text-[11px]">
                                      {r.batchId}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handlePrintBatch(r.batch)}
                                      className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-500 transition-colors"
                                      title="ພິມໃບ A4 ຂອງບິນນີ້"
                                    >
                                      <Printer size={12} />
                                    </button>
                                  </div>
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                  {formatDateTime(r.createdAt)}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap font-mono font-bold text-slate-800 dark:text-slate-200">
                                  {r.barcode}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-3 py-2 font-bold text-slate-800 dark:text-white">
                                  {r.productName}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-center font-black text-sm text-blue-600 dark:text-blue-400">
                                  {r.qty.toLocaleString()}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap font-semibold text-slate-700 dark:text-slate-300">
                                  {r.requestBy}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-slate-600 dark:text-slate-300">
                                  {r.requestNote}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-center whitespace-nowrap">
                                  {r.svlState === 'rejected' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-black text-[11px]">
                                      ❌ ປະຕິເສດ
                                    </span>
                                  ) : r.svlState === 'accepted' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 font-black text-[11px]">
                                      ✓ ອະນຸມັດແລ້ວ
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-black text-[11px]">
                                      ⏳ ລໍຖ້າ {targetShort}
                                    </span>
                                  )}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  <div>{r.acceptedBy}</div>
                                  {r.svlState !== 'pending' && r.updatedAt && (
                                    <div className="text-[10px] font-mono text-slate-400">{formatDateTime(r.updatedAt)}</div>
                                  )}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 font-medium text-slate-700 dark:text-slate-200">
                                  {r.replyNote}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 text-center whitespace-nowrap">
                                  {r.storeState === 'received' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-black text-[11px]">
                                      ✅ ຮັບເຂົ້າສາຂາແລ້ວ
                                    </span>
                                  ) : r.storeState === 'not_received' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-black text-[11px]">
                                      ⚠️ ຍັງບໍ່ຮັບເຂົ້າສາຂາ
                                    </span>
                                  ) : r.storeState === 'rejected' ? (
                                    <span className="text-[11px] font-bold text-rose-400">— ປະຕິເສດ</span>
                                  ) : (
                                    <span className="text-[11px] font-bold text-slate-400">— ລໍຖ້າ {targetShort}</span>
                                  )}
                                </td>
                                <td className="border border-slate-200 dark:border-slate-800 px-2.5 py-2 whitespace-nowrap text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                  {r.storeState === 'received' ? (
                                    <>
                                      <div className="text-emerald-700 dark:text-emerald-300 font-bold">{r.storeConfirmedBy}</div>
                                      <div className="text-[10px] font-mono text-slate-400">{formatDateTime(r.storeConfirmedAt)}</div>
                                    </>
                                  ) : r.storeState === 'not_received' && onOpenInbox ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onClose();
                                        onOpenInbox();
                                      }}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black"
                                    >
                                      ໄປ Inbox ກົດຮັບ
                                    </button>
                                  ) : (
                                    <span className="text-slate-400">-</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Excel-style Bottom Summary Bar */}
                      <div className="px-4 sm:px-6 py-2.5 bg-slate-100 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                        <div className="flex flex-wrap items-center gap-4">
                          <span>
                            {activeSheetBatch ? `ບິນ ${activeSheetBatch.batch_id}` : `ລວມ ${sheetBatchesToRender.length} ບິນ`}:{' '}
                            <strong className="text-slate-900 dark:text-white">{flattenedHistoryRows.length} ແຖວ</strong>
                          </span>
                          <span>ຈຳນວນລວມ: <strong className="text-blue-600 dark:text-blue-400">{flattenedHistoryRows.reduce((s, r) => s + r.qty, 0).toLocaleString()} ຊິ້ນ</strong></span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {activeSheetBatch ? 'ເລືອກບິນອື່ນຢູ່ແຖບດ້ານຊ້າຍເພື່ອສະຫຼັບໜ້າ Excel' : 'ໂໝດລວມທຸກບິນ'}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto p-4 sm:px-7 space-y-4 custom-scrollbar">
              {filteredHistoryBatches.length === 0 ? (
                <div className="py-16 text-center flex flex-col items-center gap-3 text-slate-400">
                  <History size={46} className="opacity-30" />
                  <p className="font-black text-base text-slate-600 dark:text-slate-300">
                    ບໍ່ພົບປະຫວັດຄຳຂໍທີ່ຕົງກັບເງື່ອນໄຂ
                  </p>
                  <p className="text-xs">ລອງປ່ຽນຕົວກອງສະຖານະ ຫຼື ຄຳຄົ້ນຫາ</p>
                </div>
              ) : (
                filteredHistoryBatches.map((batch) => {
                  const isExpanded = expandedBatchId === `hist_${batch.batch_id}`;
                  const meta = getBatchStatusMeta(batch);

                  return (
                    <div
                      key={`hist-${batch.batch_id}`}
                      className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden"
                    >
                      <div
                        onClick={() => setExpandedBatchId(isExpanded ? null : `hist_${batch.batch_id}`)}
                        className="p-4 sm:p-5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors space-y-3"
                      >
                        {/* Top row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-black text-sm text-blue-600 dark:text-blue-400">
                              {batch.batch_id}
                            </span>
                            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-900 text-[10px] font-black text-slate-600 dark:text-slate-300">
                              {batch.items.length} SKU · {batch.totalQty} ຊິ້ນ
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                            <span className="flex items-center gap-1">
                              <Clock size={13} />
                              {formatDateTime(batch.created_at)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrintBatch(batch);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-black transition-colors"
                              title="ພິມໃບເອກະສານ A4 (ຂາວ-ດຳ)"
                            >
                              <Printer size={13} />
                              <span>ພິມ A4</span>
                            </button>
                            {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                          </div>
                        </div>

                        {/* 3-Step Detailed Lifecycle Box */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
                          {/* Step 1: Requested */}
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                            <p className="font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[9px]">
                              1. ສົ່ງຄຳຂໍ ({batch.branch_id})
                            </p>
                            <p className="font-black text-slate-800 dark:text-white mt-0.5">
                              ✓ ສົ່ງຄຳຂໍແລ້ວ
                            </p>
                            <p className="text-slate-600 dark:text-slate-300 font-bold truncate mt-0.5">
                              ໂດຍ: {batch.request_by || '-'}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {formatDateTime(batch.created_at)}
                            </p>
                          </div>

                          {/* Step 2: Sivilai Decision */}
                          <div className={`p-2.5 rounded-xl border ${
                            batch.lifecycleStatus === 'rejected'
                              ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                              : batch.lifecycleStatus === 'pending'
                                ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60'
                                : 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/60'
                          }`}>
                            <p className="font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[9px]">
                              2. ສາງ {batch.target_branch_id} ຕອບຮັບ/ປະຕິເສດ
                            </p>
                            {batch.lifecycleStatus === 'pending' ? (
                              <p className="font-black text-amber-700 dark:text-amber-300 mt-0.5">
                                ⏳ ລໍຖ້າສາງ {batch.target_branch_id} ກວດສອບ
                              </p>
                            ) : batch.lifecycleStatus === 'rejected' ? (
                              <>
                                <p className="font-black text-rose-600 dark:text-rose-400 mt-0.5">
                                  ❌ ຖືກປະຕິເສດ
                                </p>
                                <p className="text-slate-600 dark:text-slate-300 font-bold truncate mt-0.5">
                                  ໂດຍ: {batch.accepted_by || '-'}
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                  {formatDateTime(batch.updated_at)}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="font-black text-sky-700 dark:text-sky-300 mt-0.5">
                                  ✓ {batch.target_branch_id} ອະນຸມັດແລ້ວ
                                </p>
                                <p className="text-slate-600 dark:text-slate-300 font-bold truncate mt-0.5">
                                  ໂດຍ: {batch.accepted_by || '-'}
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                  {formatDateTime(batch.updated_at)}
                                </p>
                              </>
                            )}
                          </div>

                          {/* Step 3: Store Branch Receipt */}
                          <div className={`p-2.5 rounded-xl border ${
                            batch.lifecycleStatus === 'received' || batch.lifecycleStatus === 'mixed_received'
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
                              : batch.acceptedCount > 0
                                ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/70'
                                : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700'
                          }`}>
                            <p className="font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[9px]">
                              3. ຮັບເຂົ້າສາຂາ {batch.branch_id}
                            </p>
                            {batch.lifecycleStatus === 'rejected' ? (
                              <p className="font-bold text-rose-500 mt-0.5">
                                — ບໍ່ມີການຮັບເຂົ້າ (ບິນຖືກປະຕິເສດ)
                              </p>
                            ) : batch.lifecycleStatus === 'pending' ? (
                              <p className="font-bold text-slate-400 mt-0.5">
                                — ລໍຖ້າ {batch.target_branch_id} ອະນຸມັດກ່ອນ
                              </p>
                            ) : batch.acceptedCount > 0 ? (
                              <>
                                <p className="font-black text-amber-700 dark:text-amber-300 mt-0.5">
                                  ⚠️ ຍັງບໍ່ທັນຮັບເຂົ້າສາຂາ ({batch.acceptedCount} ລາຍການ)
                                </p>
                                {onOpenInbox && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      onOpenInbox();
                                    }}
                                    className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black transition-colors"
                                  >
                                    <Inbox size={11} />
                                    <span>ໄປ Inbox ກົດຮັບເຂົ້າ</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <p className="font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                                  ✅ ຮັບເຂົ້າສາຂາແລ້ວ
                                </p>
                                <p className="text-slate-600 dark:text-slate-300 font-bold truncate mt-0.5">
                                  ໂດຍ: {batch.store_confirmed_by || batch.request_by || '-'}
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5">
                                  {formatDateTime(batch.store_confirmed_at)}
                                </p>
                              </>
                            )}
                          </div>
                        </div>

                        {(batch.request_note || batch.reply_note) && (
                          <div className="space-y-1.5">
                            {batch.request_note && (
                              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200 font-bold">
                                💬 ຂໍ້ຄວາມຜູ້ຂໍ ({batch.branch_id}): &quot;{batch.request_note}&quot;
                              </div>
                            )}
                            {batch.reply_note && (
                              <div className={`p-2 rounded-xl border text-xs font-bold ${
                                batch.lifecycleStatus === 'rejected'
                                  ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                              }`}>
                                📩 ຂໍ້ຄວາມຈາກ {batch.target_branch_id}: &quot;{batch.reply_note}&quot;
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 divide-y divide-slate-100 dark:divide-slate-800 px-4 sm:px-5">
                          {batch.items.map((item) => renderBatchItemRow(item, 'hitem'))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default CrossBranchRequestModal;

