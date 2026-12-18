import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import {
  X,
  Upload,
  FileSpreadsheet,
  Search,
  Trash2,
  Scissors,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Download,
  RotateCcw,
  ShieldAlert,
  Building2,
  ChevronLeft,
  ChevronRight,
  Database,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';

const BRANCHES = [
  { value: 'ໂພນສີນວນ', label: 'ໂພນສີນວນ' },
  { value: 'ຕະຫຼາດລາວ', label: 'ຕະຫຼາດລາວ' },
  { value: 'ສີວິໄລ', label: 'ສີວິໄລ (ສະຫຼະ ີ ຍາວ)' },
  { value: 'ສິວິໄລ', label: 'ສິວິໄລ (ສະຫຼະ ິ ສັ້ນ · ຂໍ້ມູນບໍ່ມີ Rack)' },
  { value: 'ວັງຊາຍ', label: 'ວັງຊາຍ' },
  { value: 'ເມກ້າມໍ', label: 'ເມກ້າມໍ' },
  { value: 'ໂພນຕ້ອງ', label: 'ໂພນຕ້ອງ' },
  { value: 'ດົງໂດກ', label: 'ດົງໂດກ' },
  { value: 'ສົມຫວັງ', label: 'ສົມຫວັງ' },
  { value: 'ຫົວຂົວ', label: 'ຫົວຂົວ' },
  { value: 'ເທຣນນິ້ງ (Training)', label: 'ເທຣນນິ້ງ (Training)' },
];

const ROLLBACK_STORAGE_KEY = 'joah_wh_bulk_cleanup_rollback_v1';
const ROWS_PER_PAGE = 100;

const normalizeHeader = (h) =>
  String(h || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const normalizeBarcodeCell = (val) => {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return String(Math.round(val));
  }
  const s = String(val).trim();
  // Convert scientific notation string if any (e.g. "4.90048E+12")
  if (/^\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return String(Math.round(n));
  }
  return s;
};

const UNSPECIFIED_RACK_KEY = '__NO_RACK__';

// Normalize Lao combining mark order so reversed typing (e.g. ພ+້+ື vs ພ+ື+້, ບ+່+ໍ vs ບ+ໍ+່) always matches identically
const normalizeLaoText = (val) =>
  String(val || '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ')
    .replace(/([\u0EC8-\u0ECB])([\u0EB1\u0EB4-\u0EB9\u0EBB\u0EBC\u0ECD])/g, '$2$1');

const isUnspecifiedRack = (val) => {
  const s = normalizeLaoText(val)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return (
    s === '' ||
    s === '-' ||
    s === '—' ||
    s === 'n/a' ||
    s === 'na' ||
    s === 'null' ||
    s === 'none' ||
    s === 'unassigned' ||
    s === 'no rack' ||
    s === 'ບໍ່ລະບຸ' ||
    s === 'ບໍ່ລະບຸ rack' ||
    s === 'ບໍ່ມີ rack' ||
    s === 'ບໍ່ມີໂລເຄຊັ້ນ'
  );
};

const normalizeRackCell = (val) => {
  if (isUnspecifiedRack(val)) return UNSPECIFIED_RACK_KEY;
  return normalizeLaoText(val)
    .replace(/\s+/g, '')
    .toUpperCase();
};

const formatRackDisplay = (val) => {
  if (val === UNSPECIFIED_RACK_KEY || isUnspecifiedRack(val)) return 'ບໍ່ລະບຸ Rack';
  return normalizeLaoText(val)
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
};

const parseQtyCell = (val) => {
  if (val === null || val === undefined || val === '') return NaN;
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  const cleaned = String(val).replace(/,/g, '').trim();
  if (cleaned === '') return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
};

const detectColumns = (headers) => {
  let barcodeIdx = -1;
  let rackIdx = -1;
  let qtyIdx = -1;

  headers.forEach((raw, idx) => {
    const h = normalizeHeader(raw);
    if (
      barcodeIdx === -1 &&
      (h.includes('barcode') || h.includes('ບາໂຄ້ດ') || h.includes('ບາໂຄດ') || h.includes('sku'))
    ) {
      barcodeIdx = idx;
    } else if (
      rackIdx === -1 &&
      (h.includes('ຕຳແໜ່ງ') ||
        h.includes('ໂລເຄຊັ້ນ') ||
        h.includes('rack') ||
        h.includes('location') ||
        h.includes('shelf') ||
        h.includes('ລັອກ'))
    ) {
      rackIdx = idx;
    } else if (
      qtyIdx === -1 &&
      (h.includes('ຈຳນວນ') || h.includes('qty') || h.includes('quantity') || h.includes('count'))
    ) {
      qtyIdx = idx;
    }
  });

  if (barcodeIdx === -1 && headers.length > 0) barcodeIdx = 0;
  if (rackIdx === -1 && headers.length > 1) rackIdx = 1;
  if (qtyIdx === -1 && headers.length > 2) qtyIdx = 2;

  return { barcodeIdx, rackIdx, qtyIdx };
};

export default function WarehouseBulkCleanupModal({ isOpen, onClose, currentUser }) {
  // Step 1: Setup & Excel state
  const [selectedBranch, setSelectedBranch] = useState('');
  const [fileName, setFileName] = useState('');
  const [workbookRef, setWorkbookRef] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [sheetHeaders, setSheetHeaders] = useState([]);
  const [sheetRawRows, setSheetRawRows] = useState([]);
  const [colMap, setColMap] = useState({ barcodeIdx: 0, rackIdx: 1, qtyIdx: 2 });

  // Step 2: Dry-Run Plan state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState('');
  const [planItems, setPlanItems] = useState([]); // Array of evaluated rows
  const [planMeta, setPlanMeta] = useState(null); // { branch, totalExcelRows, uniqueKeys, mergedDuplicateCount, dbBranchTotal }
  const [filterTab, setFilterTab] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [confirmChecked, setConfirmChecked] = useState(false);

  // Step 3: Execution & Rollback state
  const [isExecuting, setIsExecuting] = useState(false);
  const [execProgress, setExecProgress] = useState({ done: 0, total: 0, label: '' });
  const [execResult, setExecResult] = useState(null); // { deletedCount, updatedCount, failedCount, executedAt, branch }
  const [rollbackSnapshot, setRollbackSnapshot] = useState(null);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error' | 'info', text: string }

  const fileInputRef = useRef(null);

  const adminActor = useMemo(() => {
    if (currentUser && typeof currentUser === 'object') {
      return currentUser.id
        ? `${currentUser.name || 'Admin'} (${currentUser.id})`
        : currentUser.name || 'Admin';
    }
    return localStorage.getItem('joah_employee_name') || 'Admin';
  }, [currentUser]);

  // Load any saved rollback snapshot from localStorage when modal opens
  useEffect(() => {
    if (!isOpen) return;
    try {
      const saved = localStorage.getItem(ROLLBACK_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.deletedRows?.length > 0 || parsed.updatedRows?.length > 0)) {
          setRollbackSnapshot(parsed);
        }
      }
    } catch {
      // Ignore corrupt storage
    }

    const handleEsc = (e) => {
      if (e.key === 'Escape' && !isExecuting && !isRollingBack && !isAnalyzing) {
        onClose();
      }
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, isExecuting, isRollingBack, isAnalyzing, onClose]);

  const showNotice = (type, text) => {
    setFeedback({ type, text });
  };

  const loadSheetData = (wb, name) => {
    const ws = wb.Sheets[name];
    if (!ws) return;
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
    if (!matrix || matrix.length === 0) {
      setSheetHeaders([]);
      setSheetRawRows([]);
      return;
    }

    // Find first non-empty header row
    let headerRowIdx = 0;
    for (let i = 0; i < Math.min(matrix.length, 10); i++) {
      const nonEmpty = (matrix[i] || []).filter((c) => String(c || '').trim() !== '').length;
      if (nonEmpty >= 2) {
        headerRowIdx = i;
        break;
      }
    }

    const headers = (matrix[headerRowIdx] || []).map((c, idx) =>
      String(c || '').replace(/\s+/g, ' ').trim() || `Column ${idx + 1}`
    );
    const dataRows = matrix.slice(headerRowIdx + 1);

    setSheetHeaders(headers);
    setSheetRawRows(dataRows);
    setColMap(detectColumns(headers));
    setPlanItems([]);
    setPlanMeta(null);
    setExecResult(null);
    setConfirmChecked(false);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const wb = XLSX.read(arrayBuf, { type: 'array' });
      const names = wb.SheetNames || [];
      if (names.length === 0) {
        showNotice('error', 'ບໍ່ພົບ Sheet ຂໍ້ມູນໃນໄຟລ໌ Excel ນີ້');
        return;
      }
      setFileName(file.name);
      setWorkbookRef(wb);
      setSheetNames(names);
      const firstSheet = names[0];
      setSelectedSheet(firstSheet);
      loadSheetData(wb, firstSheet);
    } catch (err) {
      console.error('[WarehouseBulkCleanup] Parse Excel error:', err);
      showNotice('error', `ອ່ານໄຟລ໌ Excel ບໍ່ສຳເລັດ: ${err.message}`);
    }
  };

  // Dry-Run Analysis against live Supabase location_inventory
  const handleAnalyze = async () => {
    if (!selectedBranch) {
      showNotice('error', 'ກະລຸນາເລືອກສາຂາກ່ອນເລີ່ມກວດສອບ');
      return;
    }
    if (!sheetRawRows || sheetRawRows.length === 0) {
      showNotice('error', 'ກະລຸນາອັບໂຫຼດໄຟລ໌ Excel ທີ່ມີຂໍ້ມູນກ່ອນ');
      return;
    }

    setIsAnalyzing(true);
    setFeedback(null);
    setExecResult(null);
    setConfirmChecked(false);
    setFilterTab('ALL');
    setSearchTerm('');
    setCurrentPage(1);

    try {
      // 1. Parse & merge duplicate (barcode + rack) rows inside Excel
      const mergedMap = new Map();
      const invalidPlanEntries = [];
      let validExcelRows = 0;
      let invalidRows = 0;
      let mergedDuplicateCount = 0;

      sheetRawRows.forEach((r, rowIdx) => {
        const barcode = normalizeBarcodeCell(r[colMap.barcodeIdx]);
        const rawRack = r[colMap.rackIdx];
        const rackKey = normalizeRackCell(rawRack);
        const rackDisplay = formatRackDisplay(rawRack);
        const qty = parseQtyCell(r[colMap.qtyIdx]);

        if (!barcode && String(rawRack || '').trim() === '') return; // Completely empty line
        if (!barcode || Number.isNaN(qty) || qty < 0) {
          invalidRows += 1;
          if (barcode) {
            invalidPlanEntries.push({
              planKey: `inv-${rowIdx}`,
              action: 'INVALID_QTY',
              barcode,
              rack: rackDisplay,
              itemName: '-',
              dbId: null,
              dbQty: null,
              excelQty: String(r[colMap.qtyIdx] ?? ''),
              newQty: null,
              deductQty: 0,
              excelRowCount: 1,
              dbSnapshot: null,
              reasonText: 'ຄ່າຈຳນວນໃນ Excel ວ່າງ ຫຼື ບໍ່ແມ່ນຕົວເລກ (ຂ້າມ)',
            });
          }
          return;
        }

        validExcelRows += 1;
        const key = `${barcode}|${rackKey}`;
        if (mergedMap.has(key)) {
          const existing = mergedMap.get(key);
          existing.excelQty += qty;
          existing.excelRowCount += 1;
          mergedDuplicateCount += 1;
        } else {
          mergedMap.set(key, {
            barcode,
            rack: rackDisplay,
            rackKey,
            excelQty: qty,
            excelRowCount: 1,
          });
        }
      });

      if (mergedMap.size === 0) {
        showNotice('error', 'ບໍ່ພົບແຖວຂໍ້ມູນທີ່ຖືກຕ້ອງໃນ Excel (ກະລຸນາກວດຄໍລຳ ບາໂຄດ / ໂລເຄຊັ້ນ / ຈຳນວນ)');
        setIsAnalyzing(false);
        return;
      }

      // 2. Fetch ALL rows for selectedBranch from location_inventory (paginated 1000/page)
      setAnalyzeStatus(`ກຳລັງໂຫຼດຂໍ້ມູນສາງຫຼັງຮ້ານ ສາຂາ ${selectedBranch}...`);
      const allBranchRows = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const from = page * pageSize;
        const to = from + pageSize - 1;
        const { data, error } = await supabase
          .from('location_inventory')
          .select(
            'id, barcode_no, item_name, rack_location, category_1_actual, category_2_actual, qty, validation_status, remarks, uploaded_by, change_reason, branch_id'
          )
          .eq('branch_id', selectedBranch)
          .order('id', { ascending: true })
          .range(from, to);

        if (error) throw error;
        const batch = data || [];
        allBranchRows.push(...batch);
        setAnalyzeStatus(`ໂຫຼດຂໍ້ມູນສາຂາ ${selectedBranch} ແລ້ວ ${allBranchRows.length.toLocaleString()} ແຖວ...`);

        if (batch.length < pageSize) {
          hasMore = false;
        } else {
          page += 1;
        }
      }

      // 3. Index DB rows strictly by (barcode_no + rackKey) for this branch (including unspecified/NULL racks)
      const dbIndex = new Map();
      allBranchRows.forEach((dbRow) => {
        const bc = String(dbRow.barcode_no || '').trim();
        if (!bc) return;
        const rk = normalizeRackCell(dbRow.rack_location);
        const key = `${bc}|${rk}`;
        if (!dbIndex.has(key)) dbIndex.set(key, []);
        dbIndex.get(key).push(dbRow);
      });

      // 4. Build exact execution plan per Business Rules
      const plan = [];
      let seq = 1;

      mergedMap.forEach((excelEntry, key) => {
        const matchedDbRows = dbIndex.get(key) || [];

        if (matchedDbRows.length === 0) {
          plan.push({
            planKey: `nf-${seq++}`,
            action: 'NOT_FOUND',
            barcode: excelEntry.barcode,
            rack: excelEntry.rack,
            itemName: '-',
            dbId: null,
            dbQty: null,
            excelQty: excelEntry.excelQty,
            newQty: null,
            deductQty: 0,
            excelRowCount: excelEntry.excelRowCount,
            dbSnapshot: null,
            reasonText: 'ບໍ່ພົບບາໂຄດນີ້ໃນໂລເຄຊັ້ນນີ້ຂອງສາຂາ',
          });
          return;
        }

        // Handle 1 or more DB rows for this exact (branch_id + barcode_no + rack_location)
        if (excelEntry.excelQty === 0) {
          matchedDbRows.forEach((dbRow) => {
            const dbQty = Number(dbRow.qty || 0);
            if (dbQty === 0) {
              plan.push({
                planKey: `del0-${dbRow.id}`,
                action: 'DELETE',
                subType: 'ZERO_MATCH',
                barcode: excelEntry.barcode,
                rack: dbRow.rack_location || excelEntry.rack,
                itemName: dbRow.item_name || '-',
                dbId: dbRow.id,
                dbQty: 0,
                excelQty: 0,
                newQty: null,
                deductQty: 0,
                excelRowCount: excelEntry.excelRowCount,
                dbSnapshot: dbRow,
                reasonText: 'DB = 0 ຕົງກັບ Excel = 0 (ລຶບແຖວອອກ)',
              });
            } else {
              plan.push({
                planKey: `skip0-${dbRow.id}`,
                action: 'SKIP_ZERO',
                barcode: excelEntry.barcode,
                rack: dbRow.rack_location || excelEntry.rack,
                itemName: dbRow.item_name || '-',
                dbId: dbRow.id,
                dbQty,
                excelQty: 0,
                newQty: dbQty,
                deductQty: 0,
                excelRowCount: excelEntry.excelRowCount,
                dbSnapshot: dbRow,
                reasonText: `Excel = 0 ແຕ່ DB ຍັງມີ ${dbQty} (ຂ້າມບໍ່ແຕະ)`,
              });
            }
          });
          return;
        }

        // excelEntry.excelQty > 0
        const totalDbQty = matchedDbRows.reduce((sum, r) => sum + Number(r.qty || 0), 0);

        if (totalDbQty === excelEntry.excelQty) {
          matchedDbRows.forEach((dbRow) => {
            const dbQty = Number(dbRow.qty || 0);
            plan.push({
              planKey: `deleq-${dbRow.id}`,
              action: 'DELETE',
              subType: 'EXACT_MATCH',
              barcode: excelEntry.barcode,
              rack: dbRow.rack_location || excelEntry.rack,
              itemName: dbRow.item_name || '-',
              dbId: dbRow.id,
              dbQty,
              excelQty: excelEntry.excelQty,
              newQty: null,
              deductQty: dbQty,
              excelRowCount: excelEntry.excelRowCount,
              dbSnapshot: dbRow,
              reasonText: 'ຈຳນວນຕົງກັນພໍດີ (ລຶບແຖວອອກ)',
            });
          });
        } else if (totalDbQty < excelEntry.excelQty) {
          matchedDbRows.forEach((dbRow) => {
            const dbQty = Number(dbRow.qty || 0);
            plan.push({
              planKey: `delex-${dbRow.id}`,
              action: 'DELETE_EXCEED',
              subType: 'EXCEL_EXCEEDS_DB',
              barcode: excelEntry.barcode,
              rack: dbRow.rack_location || excelEntry.rack,
              itemName: dbRow.item_name || '-',
              dbId: dbRow.id,
              dbQty,
              excelQty: excelEntry.excelQty,
              newQty: null,
              deductQty: dbQty,
              excelRowCount: excelEntry.excelRowCount,
              dbSnapshot: dbRow,
              reasonText: `Excel (${excelEntry.excelQty}) > DB (${totalDbQty}) · ຖືວ່າຕັດໝົດແລ້ວ (ລຶບແຖວອອກ)`,
            });
          });
        } else {
          // totalDbQty > excelEntry.excelQty -> deduct remaining across matched row(s)
          let remainingToDeduct = excelEntry.excelQty;
          matchedDbRows.forEach((dbRow) => {
            const dbQty = Number(dbRow.qty || 0);
            if (remainingToDeduct <= 0) {
              plan.push({
                planKey: `keep-${dbRow.id}`,
                action: 'SKIP_ZERO',
                barcode: excelEntry.barcode,
                rack: dbRow.rack_location || excelEntry.rack,
                itemName: dbRow.item_name || '-',
                dbId: dbRow.id,
                dbQty,
                excelQty: excelEntry.excelQty,
                newQty: dbQty,
                deductQty: 0,
                excelRowCount: excelEntry.excelRowCount,
                dbSnapshot: dbRow,
                reasonText: 'ຫັກຈາກແຖວຊ້ຳກ່ອນໜ້າຄົບແລ້ວ',
              });
              return;
            }

            if (dbQty <= remainingToDeduct) {
              remainingToDeduct -= dbQty;
              plan.push({
                planKey: `delpart-${dbRow.id}`,
                action: 'DELETE',
                subType: 'DEPLETED_DUPLICATE_ROW',
                barcode: excelEntry.barcode,
                rack: dbRow.rack_location || excelEntry.rack,
                itemName: dbRow.item_name || '-',
                dbId: dbRow.id,
                dbQty,
                excelQty: excelEntry.excelQty,
                newQty: null,
                deductQty: dbQty,
                excelRowCount: excelEntry.excelRowCount,
                dbSnapshot: dbRow,
                reasonText: 'ຕັດຈຳນວນແຖວນີ້ໝົດແລ້ວ (ລຶບແຖວອອກ)',
              });
            } else {
              const newQty = Number((dbQty - remainingToDeduct).toFixed(4));
              const deductAmt = remainingToDeduct;
              remainingToDeduct = 0;
              plan.push({
                planKey: `upd-${dbRow.id}`,
                action: 'UPDATE',
                barcode: excelEntry.barcode,
                rack: dbRow.rack_location || excelEntry.rack,
                itemName: dbRow.item_name || '-',
                dbId: dbRow.id,
                dbQty,
                excelQty: excelEntry.excelQty,
                newQty,
                deductQty: deductAmt,
                excelRowCount: excelEntry.excelRowCount,
                dbSnapshot: dbRow,
                reasonText: `ຫັກອອກ ${deductAmt} ຊິ້ນ (ເກັບບາໂຄດໄວ້, ເຫຼືອ ${newQty})`,
              });
            }
          });
        }
      });

      if (invalidPlanEntries.length > 0) {
        plan.push(...invalidPlanEntries);
      }

      setPlanItems(plan);
      setPlanMeta({
        branch: selectedBranch,
        validExcelRows,
        invalidRows,
        uniqueKeys: mergedMap.size,
        mergedDuplicateCount,
        dbBranchTotal: allBranchRows.length,
      });
    } catch (err) {
      console.error('[WarehouseBulkCleanup] Analyze error:', err);
      showNotice('error', `ກວດສອບຖານຂໍ້ມູນຜິດພາດ: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStatus('');
    }
  };

  // Summary Stats
  const stats = useMemo(() => {
    let deleteExact = 0;
    let deleteZero = 0;
    let deleteExceed = 0;
    let updateCount = 0;
    let skipZeroCount = 0;
    let notFoundCount = 0;
    let totalPiecesDeducted = 0;

    planItems.forEach((item) => {
      if (item.action === 'DELETE') {
        if (item.subType === 'ZERO_MATCH') deleteZero += 1;
        else deleteExact += 1;
        totalPiecesDeducted += Number(item.deductQty || 0);
      } else if (item.action === 'DELETE_EXCEED') {
        deleteExceed += 1;
        totalPiecesDeducted += Number(item.deductQty || 0);
      } else if (item.action === 'UPDATE') {
        updateCount += 1;
        totalPiecesDeducted += Number(item.deductQty || 0);
      } else if (item.action === 'SKIP_ZERO') {
        skipZeroCount += 1;
      } else if (item.action === 'NOT_FOUND' || item.action === 'INVALID_QTY') {
        notFoundCount += 1;
      }
    });

    const totalDelete = deleteExact + deleteZero + deleteExceed;
    return {
      totalDelete,
      deleteExact,
      deleteZero,
      deleteExceed,
      updateCount,
      skipZeroCount,
      notFoundCount,
      totalSkip: skipZeroCount + notFoundCount,
      actionableTotal: totalDelete + updateCount,
      totalPiecesDeducted,
    };
  }, [planItems]);

  // Filtered Preview Rows
  const filteredPlan = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return planItems.filter((item) => {
      if (filterTab === 'DELETE' && item.action !== 'DELETE' && item.action !== 'DELETE_EXCEED') {
        return false;
      }
      if (filterTab === 'DELETE_EXCEED' && item.action !== 'DELETE_EXCEED') {
        return false;
      }
      if (filterTab === 'UPDATE' && item.action !== 'UPDATE') {
        return false;
      }
      if (
        filterTab === 'SKIP' &&
        item.action !== 'SKIP_ZERO' &&
        item.action !== 'NOT_FOUND' &&
        item.action !== 'INVALID_QTY'
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.barcode} ${item.rack} ${item.itemName} ${item.reasonText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [planItems, filterTab, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredPlan.length / ROWS_PER_PAGE));
  const pagedPlan = useMemo(() => {
    const start = (currentPage - 1) * ROWS_PER_PAGE;
    return filteredPlan.slice(start, start + ROWS_PER_PAGE);
  }, [filteredPlan, currentPage]);

  // Export Backup Snapshot, Current Preview Table, or Full Plan Report (.xlsx)
  const handleExportExcel = async (mode = 'backup') => {
    const targetList =
      mode === 'backup'
        ? planItems.filter(
            (i) => i.action === 'DELETE' || i.action === 'DELETE_EXCEED' || i.action === 'UPDATE'
          )
        : mode === 'preview'
          ? filteredPlan
          : planItems;

    if (targetList.length === 0) {
      showNotice('error', 'ບໍ່ມີລາຍການສຳລັບສົ່ງອອກ Excel');
      return;
    }

    try {
      const wb = new ExcelJS.Workbook();
      const sheetName =
        mode === 'backup'
          ? 'Backup_Before_Cleanup'
          : mode === 'preview'
            ? 'Preview_Table'
            : 'Cleanup_Report';
      const ws = wb.addWorksheet(sheetName, {
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      });
      const now = new Date();
      const dateTag = now.toISOString().slice(0, 10);
      const timeStr = now.toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      ws.mergeCells('A1:J1');
      const title = ws.getCell('A1');
      title.value =
        mode === 'backup'
          ? `🛡️ BACKUP SNAPSHOT ກ່ອນລຶບ/ຫັກສະຕ໋ອກຫຼັງສາງ — ສາຂາ ${planMeta?.branch || selectedBranch} (${targetList.length} ແຖວ)`
          : mode === 'preview'
            ? `📋 ຕາຕະລາງ PREVIEW ກ່ອນຢືນຢັນລຶບ — ສາຂາ ${planMeta?.branch || selectedBranch} (${targetList.length} ລາຍການ · ${timeStr})`
            : `📊 ລາຍງານຜົນການຕັດສະຕ໋ອກຫຼັງສາງ — ສາຂາ ${planMeta?.branch || selectedBranch} (${targetList.length} ລາຍການ)`;
      title.font = { name: 'Phetsarath OT', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      title.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 30;

      const headers = [
        '#',
        'DB ID',
        'ບາໂຄດ (Barcode)',
        'ຊື່ສິນຄ້າ',
        'ໂລເຄຊັ້ນ',
        'ໝວດໝູ່ 1',
        'DB ເດີມ',
        'Excel',
        'ຜົນລັບໃໝ່',
        'ການດຳເນີນການ (Action)',
      ];
      const hRow = ws.getRow(2);
      hRow.height = 25;
      headers.forEach((h, i) => {
        const c = hRow.getCell(i + 1);
        c.value = h;
        c.font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
      });

      targetList.forEach((item, idx) => {
        const row = ws.getRow(idx + 3);
        row.height = 22;

        const isDel = item.action === 'DELETE' || item.action === 'DELETE_EXCEED';
        const isUpd = item.action === 'UPDATE';

        row.getCell(1).value = idx + 1;
        row.getCell(2).value = item.dbId ?? '-';
        row.getCell(3).value = String(item.barcode || '');
        row.getCell(3).numFmt = '@';
        row.getCell(4).value = item.itemName || '-';
        row.getCell(5).value = item.rack || '-';
        row.getCell(6).value = item.dbSnapshot?.category_1_actual || '-';
        row.getCell(7).value = item.dbQty ?? '-';
        row.getCell(8).value = item.excelQty;
        row.getCell(9).value = isDel ? 'ລຶບຖິ້ມ' : item.newQty ?? (item.dbQty ?? '-');
        row.getCell(10).value = item.reasonText;

        const rowBg = isDel ? 'FFFFF1F2' : isUpd ? 'FFFFFBEB' : 'FFF8FAFC';
        const actionColor = isDel ? 'FFBE123C' : isUpd ? 'FFB45309' : 'FF64748B';

        for (let c = 1; c <= 10; c++) {
          const cell = row.getCell(c);
          cell.font = { name: 'Phetsarath OT', size: 10, color: { argb: 'FF0F172A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
        }

        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(9).font = { name: 'Phetsarath OT', size: 10, bold: true, color: { argb: actionColor } };
        row.getCell(10).font = { name: 'Phetsarath OT', size: 10, bold: isDel || isUpd, color: { argb: actionColor } };
      });

      [7, 11, 18, 34, 15, 16, 12, 12, 14, 42].forEach((w, i) => {
        ws.getColumn(i + 1).width = w;
      });

      const buffer = await wb.xlsx.writeBuffer();
      const safeBranch = String(planMeta?.branch || selectedBranch).replace(/[\\/:*?"<>|]/g, '_');
      const prefix =
        mode === 'backup'
          ? 'BACKUP_Before_Cleanup'
          : mode === 'preview'
            ? `PREVIEW_${filterTab}`
            : 'Cleanup_Report';
      saveAs(
        new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${prefix}_${safeBranch}_${dateTag}.xlsx`
      );
    } catch (err) {
      console.error('[Export Backup Error]', err);
      showNotice('error', `ສົ່ງອອກ Excel ບໍ່ສຳເລັດ: ${err.message}`);
    }
  };

  // Execute Bulk Delete & Deduction
  const handleExecute = async () => {
    if (!confirmChecked || isExecuting || stats.actionableTotal === 0) return;

    const branch = planMeta?.branch || selectedBranch;
    const toDelete = planItems.filter(
      (i) => (i.action === 'DELETE' || i.action === 'DELETE_EXCEED') && i.dbId != null
    );
    const toUpdate = planItems.filter((i) => i.action === 'UPDATE' && i.dbId != null);

    setIsExecuting(true);
    setFeedback(null);
    const totalOps = toDelete.length + toUpdate.length;
    setExecProgress({ done: 0, total: totalOps, label: 'ກຳລັງບັນທຶກ Snapshot ສຳລັບ Rollback...' });

    const actuallyDeletedRows = [];
    const actuallyUpdatedRows = [];
    const historyPayloads = [];
    let failedCount = 0;
    let doneOps = 0;

    try {
      // 1. Execute DELETEs in safe chunks of 100 (double-scoped by id + branch_id)
      const DEL_CHUNK = 100;
      for (let i = 0; i < toDelete.length; i += DEL_CHUNK) {
        const chunk = toDelete.slice(i, i + DEL_CHUNK);
        const ids = chunk.map((c) => c.dbId);

        setExecProgress({
          done: doneOps,
          total: totalOps,
          label: `ກຳລັງລຶບແຖວຂໍ້ມູນ (${Math.min(i + DEL_CHUNK, toDelete.length)}/${toDelete.length})...`,
        });

        const { error: delErr } = await supabase
          .from('location_inventory')
          .delete()
          .in('id', ids)
          .eq('branch_id', branch);

        if (delErr) {
          console.error('[Bulk Delete Chunk Error]', delErr);
          failedCount += chunk.length;
        } else {
          chunk.forEach((item) => {
            if (item.dbSnapshot) {
              actuallyDeletedRows.push(item.dbSnapshot);
            }
            historyPayloads.push({
              barcode: item.barcode,
              item_name: item.itemName,
              old_qty: Number(item.dbQty || 0),
              new_qty: 0,
              old_rack: item.rack,
              new_rack: 'DELETED',
              old_category_1: item.dbSnapshot?.category_1_actual || null,
              new_category_1: item.dbSnapshot?.category_1_actual || null,
              old_category_2: item.dbSnapshot?.category_2_actual || null,
              new_category_2: item.dbSnapshot?.category_2_actual || null,
              change_reason: `Bulk Excel Cleanup (${fileName}): ${item.reasonText}`,
              details: `Bulk Excel Cleanup (${fileName}): ${item.reasonText}`,
              updated_by: adminActor,
              updated_at: new Date().toISOString(),
              branch_id: branch,
            });
          });
        }
        doneOps += chunk.length;
      }

      // 2. Execute UPDATEs in concurrent batches of 15 (double-scoped by id + branch_id)
      const UPD_CONCURRENCY = 15;
      for (let i = 0; i < toUpdate.length; i += UPD_CONCURRENCY) {
        const chunk = toUpdate.slice(i, i + UPD_CONCURRENCY);
        setExecProgress({
          done: doneOps,
          total: totalOps,
          label: `ກຳລັງຫັກຈຳນວນສິນຄ້າ (${Math.min(i + UPD_CONCURRENCY, toUpdate.length)}/${toUpdate.length})...`,
        });

        const results = await Promise.all(
          chunk.map(async (item) => {
            const { error: updErr } = await supabase
              .from('location_inventory')
              .update({
                qty: item.newQty,
                uploaded_by: adminActor,
                change_reason: `Bulk Excel Deduction (-${item.deductQty})`,
              })
              .eq('id', item.dbId)
              .eq('branch_id', branch);

            return { item, updErr };
          })
        );

        results.forEach(({ item, updErr }) => {
          if (updErr) {
            console.error('[Bulk Update Row Error]', item.dbId, updErr);
            failedCount += 1;
          } else {
            actuallyUpdatedRows.push({
              id: item.dbId,
              branch_id: branch,
              barcode_no: item.barcode,
              item_name: item.itemName,
              rack_location: item.rack,
              oldQty: Number(item.dbQty || 0),
              newQty: item.newQty,
              oldUploadedBy: item.dbSnapshot?.uploaded_by || 'Unknown',
              oldChangeReason: item.dbSnapshot?.change_reason || null,
            });
            historyPayloads.push({
              barcode: item.barcode,
              item_name: item.itemName,
              old_qty: Number(item.dbQty || 0),
              new_qty: item.newQty,
              old_rack: item.rack,
              new_rack: item.rack,
              old_category_1: item.dbSnapshot?.category_1_actual || null,
              new_category_1: item.dbSnapshot?.category_1_actual || null,
              old_category_2: item.dbSnapshot?.category_2_actual || null,
              new_category_2: item.dbSnapshot?.category_2_actual || null,
              change_reason: `Bulk Excel Cleanup (${fileName}): ຫັກອອກ ${item.deductQty} ຊິ້ນ`,
              details: `Bulk Excel Cleanup (${fileName}): ຫັກອອກ ${item.deductQty} ຊິ້ນ`,
              updated_by: adminActor,
              updated_at: new Date().toISOString(),
              branch_id: branch,
            });
          }
        });

        doneOps += chunk.length;
      }

      // 3. Batch insert Audit Log into inventory_history
      if (historyPayloads.length > 0) {
        setExecProgress({
          done: totalOps,
          total: totalOps,
          label: `ກຳລັງບັນທຶກປະຫວັດ (${historyPayloads.length} ລາຍການ)...`,
        });
        const HIST_CHUNK = 100;
        for (let i = 0; i < historyPayloads.length; i += HIST_CHUNK) {
          const batch = historyPayloads.slice(i, i + HIST_CHUNK);
          const { error: histErr } = await supabase.from('inventory_history').insert(batch);
          if (histErr) {
            console.warn('[Bulk Cleanup History Warning]', histErr.message);
          }
        }
      }

      // 4. Save Rollback Snapshot to state + localStorage
      const snapshot = {
        createdAt: new Date().toISOString(),
        branch,
        fileName,
        executedBy: adminActor,
        deletedRows: actuallyDeletedRows,
        updatedRows: actuallyUpdatedRows,
      };
      setRollbackSnapshot(snapshot);
      try {
        localStorage.setItem(ROLLBACK_STORAGE_KEY, JSON.stringify(snapshot));
      } catch (storageErr) {
        console.warn('Could not persist rollback snapshot to localStorage (quota):', storageErr);
      }

      setExecResult({
        branch,
        deletedCount: actuallyDeletedRows.length,
        updatedCount: actuallyUpdatedRows.length,
        failedCount,
        executedAt: snapshot.createdAt,
      });
      setConfirmChecked(false);

      if (failedCount === 0) {
        showNotice(
          'success',
          `✓ ດຳເນີນການສຳເລັດ! ລຶບອອກ ${actuallyDeletedRows.length} ແຖວ ແລະ ຫັກຈຳນວນ ${actuallyUpdatedRows.length} ແຖວ (ສາມາດກົດ Rollback ກູ້ຄືນໄດ້)`
        );
      } else {
        showNotice(
          'error',
          `ດຳເນີນການສຳເລັດບາງສ່ວນ: ລຶບ ${actuallyDeletedRows.length} · ຫັກຈຳນວນ ${actuallyUpdatedRows.length} · ຜິດພາດ ${failedCount}`
        );
      }
    } catch (err) {
      console.error('[WarehouseBulkCleanup] Execute error:', err);
      showNotice('error', `ເກີດຂໍ້ຜິດພາດລະຫວ່າງດຳເນີນການ: ${err.message}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // 1-Click Rollback from Snapshot
  const handleRollback = async () => {
    if (!rollbackSnapshot || isRollingBack || isExecuting) return;

    const delRows = rollbackSnapshot.deletedRows || [];
    const updRows = rollbackSnapshot.updatedRows || [];
    const branch = rollbackSnapshot.branch;

    if (
      !window.confirm(
        `ຢືນຢັນ Rollback ກູ້ຄືນຂໍ້ມູນສາຂາ "${branch}"?\n• ນຳກັບແຖວທີ່ຖືກລຶບຄືນ: ${delRows.length} ແຖວ\n• ຄືນຄ່າຈຳນວນແຖວທີ່ຖືກຫັກ: ${updRows.length} ແຖວ`
      )
    ) {
      return;
    }

    setIsRollingBack(true);
    setFeedback(null);
    let restoredDeletes = 0;
    let restoredUpdates = 0;
    let failedRestores = 0;

    try {
      // 1. Re-insert deleted rows in batches of 100
      const INS_CHUNK = 100;
      for (let i = 0; i < delRows.length; i += INS_CHUNK) {
        const chunk = delRows.slice(i, i + INS_CHUNK).map((row) => ({
          barcode_no: row.barcode_no,
          item_name: row.item_name,
          rack_location: row.rack_location,
          category_1_actual: row.category_1_actual,
          category_2_actual: row.category_2_actual,
          qty: Number(row.qty || 0),
          validation_status: row.validation_status || 'ປົກກະຕິ',
          remarks: row.remarks || '',
          uploaded_by: row.uploaded_by || adminActor,
          change_reason: `Rollback Bulk Cleanup (${rollbackSnapshot.fileName || ''})`,
          branch_id: row.branch_id || branch,
        }));

        const { error: insErr } = await supabase.from('location_inventory').insert(chunk);
        if (insErr) {
          console.error('[Rollback Insert Error]', insErr);
          failedRestores += chunk.length;
        } else {
          restoredDeletes += chunk.length;
        }
      }

      // 2. Revert updated rows back to original qty
      const UPD_CONCURRENCY = 15;
      for (let i = 0; i < updRows.length; i += UPD_CONCURRENCY) {
        const chunk = updRows.slice(i, i + UPD_CONCURRENCY);
        const results = await Promise.all(
          chunk.map(async (u) => {
            const { error: updErr } = await supabase
              .from('location_inventory')
              .update({
                qty: u.oldQty,
                uploaded_by: u.oldUploadedBy || adminActor,
                change_reason: `Rollback Bulk Cleanup`,
              })
              .eq('id', u.id)
              .eq('branch_id', branch);
            return updErr;
          })
        );
        results.forEach((err) => {
          if (err) failedRestores += 1;
          else restoredUpdates += 1;
        });
      }

      // 3. Log rollback summary in inventory_history
      const rbHistory = [
        ...delRows.map((r) => ({
          barcode: r.barcode_no,
          item_name: r.item_name,
          old_qty: 0,
          new_qty: Number(r.qty || 0),
          old_rack: 'DELETED',
          new_rack: r.rack_location,
          change_reason: `↩️ Rollback Bulk Excel Cleanup (${rollbackSnapshot.fileName || ''})`,
          details: `↩️ Rollback Bulk Excel Cleanup`,
          updated_by: adminActor,
          updated_at: new Date().toISOString(),
          branch_id: branch,
        })),
        ...updRows.map((u) => ({
          barcode: u.barcode_no,
          item_name: u.item_name,
          old_qty: Number(u.newQty || 0),
          new_qty: Number(u.oldQty || 0),
          old_rack: u.rack_location,
          new_rack: u.rack_location,
          change_reason: `↩️ Rollback Bulk Excel Cleanup (${rollbackSnapshot.fileName || ''})`,
          details: `↩️ Rollback Bulk Excel Cleanup`,
          updated_by: adminActor,
          updated_at: new Date().toISOString(),
          branch_id: branch,
        })),
      ];

      for (let i = 0; i < rbHistory.length; i += 100) {
        await supabase.from('inventory_history').insert(rbHistory.slice(i, i + 100));
      }

      if (failedRestores === 0) {
        setRollbackSnapshot(null);
        localStorage.removeItem(ROLLBACK_STORAGE_KEY);
        setExecResult(null);
        showNotice(
          'success',
          `↩️ Rollback ກູ້ຄືນສຳເລັດ 100%! ຄືນແຖວທີ່ລຶບ ${restoredDeletes} ແຖວ ແລະ ຄືນຈຳນວນ ${restoredUpdates} ແຖວ`
        );
      } else {
        showNotice(
          'error',
          `Rollback ສຳເລັດບາງສ່ວນ: ຄືນແຖວລຶບ ${restoredDeletes} · ຄືນຈຳນວນ ${restoredUpdates} · ຜິດພາດ ${failedRestores}`
        );
      }
    } catch (err) {
      console.error('[Rollback Exception]', err);
      showNotice('error', `Rollback ຜິດພາດ: ${err.message}`);
    } finally {
      setIsRollingBack(false);
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-2 sm:p-5 bg-black/60 font-lao">
      <div
        className="absolute inset-0"
        onClick={!isExecuting && !isRollingBack && !isAnalyzing ? onClose : undefined}
      />

      <div className="relative z-10 w-full max-w-6xl h-[93vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Accent */}
        <div className="h-1.5 w-full bg-amber-600 flex-shrink-0" />

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-600 text-white shadow-sm shrink-0">
              <Scissors size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  ຕັດສະຕ໋ອກ &amp; ລຶບໂລເຄຊັ້ນຫຼັງສາງຈາກ Excel
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  location_inventory
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ຈັບຄູ່ຕົງຕົວສະເພາະ (ສາຂາ + ບາໂຄດ + ໂລເຄຊັ້ນ) · ຖ້າ DB ≤ Excel ຈະລຶບແຖວອອກ / ຖ້າ DB &gt; Excel ຈະຫັກສະເພາະຈຳນວນ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isExecuting || isRollingBack || isAnalyzing}
            className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Main Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/60 dark:bg-slate-950/40 custom-scrollbar">
          {/* Feedback Notice */}
          {feedback && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : feedback.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    : 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200'
              }`}
            >
              <span>{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
                <X size={14} />
              </button>
            </div>
          )}

          {/* Available Rollback Snapshot Banner */}
          {rollbackSnapshot && (
            <div className="p-3.5 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <RotateCcw size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-indigo-900 dark:text-indigo-200">
                    ມີຂໍ້ມູນ Snapshot ສຳລັບ Rollback ຫຼ້າສຸດ — ສາຂາ {rollbackSnapshot.branch}
                  </p>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                    ລຶບໄປ {rollbackSnapshot.deletedRows?.length || 0} ແຖວ · ຫັກຈຳນວນ{' '}
                    {rollbackSnapshot.updatedRows?.length || 0} ແຖວ · ເວລາ{' '}
                    {new Date(rollbackSnapshot.createdAt).toLocaleString('en-GB')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRollback}
                  disabled={isRollingBack || isExecuting}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isRollingBack ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                  <span>{isRollingBack ? 'ກຳລັງກູ້ຄືນ...' : 'Rollback ກູ້ຄືນຂໍ້ມູນ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm('ລ້າງຂໍ້ມູນ Rollback Snapshot ນີ້ອອກ? (ຫຼັງລ້າງຈະບໍ່ສາມາດກົດ Rollback ຮອບນີ້ໄດ້)')) {
                      setRollbackSnapshot(null);
                      localStorage.removeItem(ROLLBACK_STORAGE_KEY);
                    }
                  }}
                  disabled={isRollingBack || isExecuting}
                  className="px-2.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 cursor-pointer"
                >
                  ປິດ
                </button>
              </div>
            </div>
          )}

          {/* Step 1: Branch + File Upload + Column Mapping */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Branch Select */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Building2 size={14} className="text-amber-600" />
                  <span>1. ເລືອກສາຂາທີ່ຕ້ອງການປັບປຸງ (ບັງຄັບ) *</span>
                </label>
                <select
                  value={selectedBranch}
                  onChange={(e) => {
                    setSelectedBranch(e.target.value);
                    setPlanItems([]);
                    setPlanMeta(null);
                    setExecResult(null);
                    setConfirmChecked(false);
                  }}
                  disabled={isExecuting || isAnalyzing}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-800 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="">-- ກະລຸນາເລືອກສາຂາ --</option>
                  {BRANCHES.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ລະບົບຈະແຕະສະເພາະຂໍ້ມູນຂອງສາຂານີ້ ແລະ ໂລເຄຊັ້ນທີ່ລະບຸໃນ Excel ເທົ່ານັ້ນ
                </p>
              </div>

              {/* File Upload */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <FileSpreadsheet size={14} className="text-emerald-600" />
                  <span>2. ອັບໂຫຼດໄຟລ໌ Excel (.xlsx / .xls / .csv) *</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isExecuting || isAnalyzing}
                  className="w-full h-10 px-3.5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-500 dark:hover:border-amber-500 bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload size={15} className="text-amber-600" />
                  <span className="truncate">
                    {fileName ? `📄 ${fileName} (ຄລິກເພື່ອປ່ຽນໄຟລ໌)` : 'ເລືອກໄຟລ໌ Excel ຈາກເຄື່ອງ...'}
                  </span>
                </button>
              </div>
            </div>

            {/* Sheet & Column Mapper */}
            {sheetNames.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                      ເລືອກ Sheet ({sheetNames.length})
                    </label>
                    <select
                      value={selectedSheet}
                      onChange={(e) => {
                        setSelectedSheet(e.target.value);
                        if (workbookRef) loadSheetData(workbookRef, e.target.value);
                      }}
                      disabled={isExecuting || isAnalyzing}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
                    >
                      {sheetNames.map((sn) => (
                        <option key={sn} value={sn}>
                          {sn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                      ຄໍລຳ ບາໂຄດ (Barcode)
                    </label>
                    <select
                      value={colMap.barcodeIdx}
                      onChange={(e) => setColMap((prev) => ({ ...prev, barcodeIdx: Number(e.target.value) }))}
                      disabled={isExecuting || isAnalyzing}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
                    >
                      {sheetHeaders.map((h, i) => (
                        <option key={i} value={i}>
                          [{String.fromCharCode(65 + (i % 26))}] {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                      ຄໍລຳ ໂລເຄຊັ້ນຫຼັງສາງ (Rack)
                    </label>
                    <select
                      value={colMap.rackIdx}
                      onChange={(e) => setColMap((prev) => ({ ...prev, rackIdx: Number(e.target.value) }))}
                      disabled={isExecuting || isAnalyzing}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
                    >
                      {sheetHeaders.map((h, i) => (
                        <option key={i} value={i}>
                          [{String.fromCharCode(65 + (i % 26))}] {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1">
                      ຄໍລຳ ຈຳນວນ (Qty)
                    </label>
                    <select
                      value={colMap.qtyIdx}
                      onChange={(e) => setColMap((prev) => ({ ...prev, qtyIdx: Number(e.target.value) }))}
                      disabled={isExecuting || isAnalyzing}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
                    >
                      {sheetHeaders.map((h, i) => (
                        <option key={i} value={i}>
                          [{String.fromCharCode(65 + (i % 26))}] {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    ອ່ານແຖວໃນ Sheet ໄດ້ທັງໝົດ <strong>{sheetRawRows.length.toLocaleString()}</strong> ແຖວ
                  </span>

                  <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={!selectedBranch || isAnalyzing || isExecuting}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isAnalyzing ? <Loader2 size={15} className="animate-spin" /> : <Database size={15} />}
                    <span>
                      {isAnalyzing
                        ? analyzeStatus || 'ກຳລັງວິເຄາະ...'
                        : 'ກວດສອບ & ຈຳລອງຜົນກັບ Database (Dry-Run)'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Dry-Run Preview Results */}
          {planMeta && (
            <div className="space-y-4">
              {/* KPI Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      ຈະລຶບແຖວອອກ (DELETE)
                    </span>
                    <Trash2 size={15} className="text-rose-600 dark:text-rose-400" />
                  </div>
                  <div className="text-2xl font-black text-rose-700 dark:text-rose-300 mt-1 tabular-nums">
                    {stats.totalDelete.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-rose-600/90 dark:text-rose-400 mt-0.5">
                    ຕົງກັນ: {stats.deleteExact} · 0=0: {stats.deleteZero} · Excel&gt;DB: {stats.deleteExceed}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                      ຈະຫັກຈຳນວນ (UPDATE)
                    </span>
                    <Scissors size={15} className="text-amber-600 dark:text-amber-400" />
                  </div>
                  <div className="text-2xl font-black text-amber-800 dark:text-amber-300 mt-1 tabular-nums">
                    {stats.updateCount.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-amber-700/90 dark:text-amber-400 mt-0.5">
                    ເກັບບາໂຄດໄວ້ · ລວມຕັດອອກ {stats.totalPiecesDeducted.toLocaleString()} ຊິ້ນ
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      ຂ້າມ / ບໍ່ພົບ (SKIP)
                    </span>
                    <AlertTriangle size={15} className="text-slate-400" />
                  </div>
                  <div className="text-2xl font-black text-slate-700 dark:text-slate-200 mt-1 tabular-nums">
                    {stats.totalSkip.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Excel=0 (DB&gt;0): {stats.skipZeroCount} · ບໍ່ພົບ: {stats.notFoundCount}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      ຂໍ້ມູນສາຂາ {planMeta.branch}
                    </span>
                    <Database size={15} className="text-slate-400" />
                  </div>
                  <div className="text-2xl font-black text-slate-800 dark:text-white mt-1 tabular-nums">
                    {planMeta.uniqueKeys.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    ລວມແຖວຊ້ຳໃນ Excel: {planMeta.mergedDuplicateCount} · DB ສາຂາ: {planMeta.dbBranchTotal.toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Execution Progress Bar */}
              {isExecuting && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
                    <span className="flex items-center gap-2">
                      <Loader2 size={15} className="animate-spin" />
                      {execProgress.label}
                    </span>
                    <span className="font-mono">
                      {execProgress.total > 0
                        ? Math.round((execProgress.done / execProgress.total) * 100)
                        : 0}
                      %
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-amber-200 dark:bg-amber-900/60 overflow-hidden">
                    <div
                      className="h-full bg-amber-600 transition-all duration-200"
                      style={{
                        width: `${
                          execProgress.total > 0
                            ? Math.min(100, Math.round((execProgress.done / execProgress.total) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Execution Completed Banner */}
              {execResult && (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 size={20} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="text-xs">
                      <p className="font-bold text-emerald-900 dark:text-emerald-200">
                        ດຳເນີນການສຳເລັດແລ້ວ — ສາຂາ {execResult.branch}
                      </p>
                      <p className="text-emerald-700 dark:text-emerald-300 mt-0.5">
                        ລຶບແຖວອອກ: <strong>{execResult.deletedCount}</strong> · ຫັກຈຳນວນ:{' '}
                        <strong>{execResult.updatedCount}</strong>
                        {execResult.failedCount > 0 ? ` · ຜິດພາດ: ${execResult.failedCount}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportExcel('report')}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download size={13} /> ດາວໂຫຼດລາຍງານ (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={handleAnalyze}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw size={13} /> ກວດສອບຄືນໃໝ່
                    </button>
                  </div>
                </div>
              )}

              {/* Filter Tabs + Search + Table */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
                <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
                    {[
                      { id: 'ALL', label: 'ທັງໝົດ', count: planItems.length },
                      { id: 'DELETE', label: 'ລຶບແຖວ (DELETE)', count: stats.totalDelete },
                      { id: 'UPDATE', label: 'ຫັກຈຳນວນ (UPDATE)', count: stats.updateCount },
                      { id: 'DELETE_EXCEED', label: 'Excel > DB', count: stats.deleteExceed },
                      { id: 'SKIP', label: 'ຂ້າມ / ບໍ່ພົບ', count: stats.totalSkip },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setFilterTab(t.id);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                          filterTab === t.id
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-black/10 dark:bg-white/15">
                          {t.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                    <div className="relative flex-1 lg:w-60">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => {
                          setSearchTerm(e.target.value);
                          setCurrentPage(1);
                        }}
                        placeholder="ຄົ້ນຫາ ບາໂຄດ, ໂລເຄຊັ້ນ, ຊື່ສິນຄ້າ..."
                        className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-slate-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleExportExcel('preview')}
                      disabled={filteredPlan.length === 0 || isExecuting}
                      className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      title="ດາວໂຫຼດຕາຕະລາງ Preview ນີ້ເປັນໄຟລ໌ Excel ກ່ອນກົດຢືນຢັນລຶບ"
                    >
                      <Download size={14} />
                      <span>Export Preview ({filteredPlan.length.toLocaleString()})</span>
                    </button>
                  </div>
                </div>

                {/* Data Table */}
                <div className="overflow-x-auto max-h-[340px] custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2.5 font-bold">#</th>
                        <th className="px-3 py-2.5 font-bold">ບາໂຄດ</th>
                        <th className="px-3 py-2.5 font-bold">ຊື່ສິນຄ້າ</th>
                        <th className="px-3 py-2.5 font-bold">ໂລເຄຊັ້ນ</th>
                        <th className="px-3 py-2.5 font-bold text-center">DB ເດີມ</th>
                        <th className="px-3 py-2.5 font-bold text-center">Excel</th>
                        <th className="px-3 py-2.5 font-bold text-center">ຜົນລັບໃໝ່</th>
                        <th className="px-3 py-2.5 font-bold">ການດຳເນີນການ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {pagedPlan.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-slate-400 font-bold">
                            ບໍ່ພົບລາຍການໃນຕົວກອງນີ້
                          </td>
                        </tr>
                      ) : (
                        pagedPlan.map((item, idx) => (
                          <tr
                            key={item.planKey}
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <td className="px-3 py-2 text-slate-400 font-mono">
                              {(currentPage - 1) * ROWS_PER_PAGE + idx + 1}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-slate-800 dark:text-slate-100">
                              {item.barcode}
                              {item.excelRowCount > 1 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold">
                                  ລວມ {item.excelRowCount} ແຖວ
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-700 dark:text-slate-200 max-w-[220px] truncate">
                              {item.itemName}
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-slate-700 dark:text-slate-200">
                              {item.rack}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-slate-700 dark:text-slate-200">
                              {item.dbQty === null ? '-' : item.dbQty}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-sky-700 dark:text-sky-300">
                              {item.excelQty}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-black">
                              {item.action === 'DELETE' || item.action === 'DELETE_EXCEED' ? (
                                <span className="text-rose-600 dark:text-rose-400">ລຶບຖິ້ມ</span>
                              ) : item.action === 'UPDATE' ? (
                                <span className="text-amber-600 dark:text-amber-400">{item.newQty}</span>
                              ) : (
                                <span className="text-slate-400">{item.dbQty === null ? '-' : item.dbQty}</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {item.action === 'DELETE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                                  <Trash2 size={11} /> {item.reasonText}
                                </span>
                              )}
                              {item.action === 'DELETE_EXCEED' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-bold">
                                  <AlertTriangle size={11} /> {item.reasonText}
                                </span>
                              )}
                              {item.action === 'UPDATE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                  <Scissors size={11} /> {item.reasonText}
                                </span>
                              )}
                              {(item.action === 'SKIP_ZERO' || item.action === 'NOT_FOUND' || item.action === 'INVALID_QTY') && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-semibold">
                                  {item.reasonText}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      ສະແດງ {filteredPlan.length.toLocaleString()} ລາຍການ · ໜ້າ {currentPage}/{totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Safety Confirmation Footer */}
        {planMeta && !execResult && (
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row lg:items-center justify-between gap-3 flex-shrink-0">
            <label className="flex items-start gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                disabled={isExecuting || stats.actionableTotal === 0}
                className="mt-0.5 h-4 w-4 rounded border-slate-400 text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
              />
              <span>
                ຢືນຢັນດຳເນີນການກັບສາຂາ <strong className="text-rose-600 dark:text-rose-400">{planMeta.branch}</strong>:
                ລຶບ <strong>{stats.totalDelete}</strong> ແຖວ ແລະ ຫັກຈຳນວນ <strong>{stats.updateCount}</strong> ແຖວ
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleExportExcel('backup')}
                disabled={isExecuting || stats.actionableTotal === 0}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download size={14} />
                <span>Export Backup ກ່ອນລຶບ (.xlsx)</span>
              </button>

              <button
                type="button"
                onClick={handleExecute}
                disabled={!confirmChecked || isExecuting || stats.actionableTotal === 0}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isExecuting ? <Loader2 size={14} className="animate-spin" /> : <ShieldAlert size={14} />}
                <span>
                  {isExecuting
                    ? 'ກຳລັງດຳເນີນການ...'
                    : `ຢືນຢັນລຶບ & ຫັກສະຕ໋ອກ (${stats.actionableTotal} ແຖວ)`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
