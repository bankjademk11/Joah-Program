import React, { useState, useRef, useEffect, useMemo, useCallback, memo } from 'react';
import { createPortal } from 'react-dom';
import {
  UploadCloud, FileSpreadsheet, X, AlertCircle, CheckCircle2,
  Calendar, Building2, Hash, FileText, Lock, RefreshCw, Columns, Table2, ShieldAlert, Loader2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { allBranches } from '../data/mockReceiveData';

const MAX_VALID_RO_QTY = 9999; // ຫ້າມເກີນ 4 ຫຼັກ — ຖ້າເກີນ 9,999 ແປວ່າອາດເລືອກຊ່ອງ Barcode ຜິດມາໃສ່ຊ່ອງຈຳນວນ
const MAX_PREVIEW_COLUMNS = 60; // ປ້ອງກັນໄຟລ໌ Excel ທີ່ມີຄໍລຳວ່າງຫຼາຍພັນຊ່ອງ (ເຊັ່ນ XFD) ຈົນ Browser ຄ້າງ

const PreviewTablePanel = memo(function PreviewTablePanel({
  previewRows,
  newTotalQty,
  hasInvalidQtyOver4Digits,
  suspiciousCount,
  isReimport,
  isParsingFile,
  colMap,
  visibleLimit,
  onShowMore,
}) {
  return (
    <div className="lg:col-span-7 p-5 sm:p-6 bg-slate-50 flex flex-col lg:overflow-hidden min-h-[320px]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 shrink-0">
        <span className="text-xs sm:text-sm font-black text-slate-800 flex items-center gap-2">
          <FileText size={16} className="text-indigo-600" />
          <span>
            ຕົວຢ່າງຂໍ້ມູນທີ່ອ່ານໄດ້ ({previewRows.length.toLocaleString()} ລາຍການ · ລວມ {newTotalQty.toLocaleString()} ຊິ້ນ)
          </span>
        </span>
        {previewRows.length > 0 && (
          hasInvalidQtyOver4Digits ? (
            <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 font-black text-[11px] border border-rose-200">
              ⛔ RO Qty ເກີນ 4 ຫຼັກ ({suspiciousCount} ແຖວ)
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 font-black text-[11px]">
              ✓ ພ້ອມ {isReimport ? 'Re-import' : 'Import'}
            </span>
          )
        )}
      </div>

      {isParsingFile ? (
        <div className="flex-1 rounded-2xl border border-slate-200 bg-white flex flex-col items-center justify-center p-8 text-center text-slate-500 gap-2">
          <Loader2 size={28} className="animate-spin text-indigo-600" />
          <p className="text-sm font-black text-slate-700">ກຳລັງອ່ານໄຟລ໌ Excel...</p>
          <p className="text-xs text-slate-400">ກະລຸນາລໍຖ້າຄາວໜຶ່ງ</p>
        </div>
      ) : previewRows.length > 0 ? (
        <div
          className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm"
          style={{ contain: 'content' }}
        >
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-[10px] text-slate-600 uppercase font-black sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="p-2.5 w-12 text-center">#</th>
                <th className="p-2.5">Location ({colIndexToLetter(colMap.location)})</th>
                <th className="p-2.5">Barcode ({colIndexToLetter(colMap.barcode)})</th>
                <th className="p-2.5">Product ({colIndexToLetter(colMap.productName)})</th>
                <th className={`p-2.5 text-right ${hasInvalidQtyOver4Digits ? 'bg-rose-100 text-rose-700' : ''}`}>
                  RO Qty ({colIndexToLetter(colMap.roQty)})
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
              {previewRows.slice(0, visibleLimit).map((r, i) => {
                const isRowBadQty = Boolean(r.isSuspiciousQty);
                return (
                  <tr key={r.id || i} className={isRowBadQty ? 'bg-rose-50' : 'hover:bg-slate-50'}>
                    <td className="p-2.5 text-center text-[11px] text-slate-400 font-mono">{i + 1}</td>
                    <td className="p-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{r.location || '-'}</td>
                    <td className="p-2.5 font-mono text-xs font-bold text-indigo-700 whitespace-nowrap">{r.barcode}</td>
                    <td className="p-2.5 max-w-[320px] truncate">{r.productName}</td>
                    <td className={`p-2.5 text-right font-black font-mono whitespace-nowrap ${isRowBadQty ? 'text-rose-600 bg-rose-100/70' : 'text-slate-900'}`}>
                      {r.roQty.toLocaleString()}
                      {isRowBadQty && <span className="ml-1.5 text-[10px] font-sans">⚠ &gt;4 ຫຼັກ</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {previewRows.length > visibleLimit && (
            <div className="p-3 text-center text-[11px] text-slate-500 font-bold bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-3">
              <span>
                ...ແລະ ອີກ {(previewRows.length - visibleLimit).toLocaleString()} ລາຍການ (ລະບົບຈະ Import ທັງໝົດ {previewRows.length.toLocaleString()} ລາຍການ)
              </span>
              {visibleLimit < 200 && (
                <button
                  type="button"
                  onClick={onShowMore}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-indigo-600 font-black cursor-pointer"
                >
                  ສະແດງເພີ່ມ (+50)
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 rounded-2xl border-2 border-dashed border-slate-200 bg-white flex flex-col items-center justify-center p-8 text-center text-slate-400">
          <FileSpreadsheet size={40} className="mb-2 text-slate-300" />
          <p className="text-sm font-black text-slate-500">ຍັງບໍ່ມີຂໍ້ມູນ Preview</p>
          <p className="text-xs text-slate-400 mt-1">
            ກະລຸນາອັບໂຫຼດໄຟລ໌ Excel ທາງດ້ານຊ້າຍ ເພື່ອກວດສອບລຳດັບຄໍລຳ ແລະ ຂໍ້ມູນກ່ອນ Import
          </p>
        </div>
      )}
    </div>
  );
});

function colIndexToLetter(index) {
  if (index === null || index === undefined || index < 0) return '—';
  let n = index;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function toInputDateYMD(rawDate) {
  if (!rawDate) return new Date().toISOString().split('T')[0];
  const s = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length === 3) {
      const [d, m, y] = parts;
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }
  return new Date().toISOString().split('T')[0];
}

function detectHeaderAndMapping(rawJson) {
  if (!Array.isArray(rawJson) || rawJson.length === 0) {
    return { headerRowIndex: 0, mapping: { location: -1, barcode: -1, productName: -1, roQty: -1 } };
  }

  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(rawJson.length, 10); i++) {
    const rowStr = (rawJson[i] || []).join(' ').toLowerCase();
    if (rowStr.includes('barcode') || rowStr.includes('product') || rowStr.includes('picking') || rowStr.includes('qty')) {
      headerRowIndex = i;
      break;
    }
  }

  const headers = (rawJson[headerRowIndex] || []).map((h) => String(h ?? '').trim().toLowerCase());
  const colCount = headers.length;

  let locIdx = headers.findIndex((h) => h.includes('location'));
  let barcodeIdx = headers.findIndex((h) => h === 'barcode (product)' || h === 'actual barcode' || h === 'barcode');
  if (barcodeIdx === -1) barcodeIdx = headers.findIndex((h) => h.includes('barcode'));
  if (barcodeIdx === -1 && colCount > 1) barcodeIdx = 1;

  let productIdx = headers.findIndex((h) => h.includes('product') && !h.includes('barcode'));
  if (productIdx === -1) productIdx = headers.findIndex((h) => h.includes('name') || h.includes('description') || h.includes('ຊື່'));
  if (productIdx === -1 && colCount > 3) productIdx = 3;

  let qtyIdx = headers.findIndex((h) => h.includes('picking') || h.includes('qty') || h.includes('ຈຳນວນ') || h.includes('order'));
  if (qtyIdx === -1) qtyIdx = colCount > 4 ? 4 : colCount - 1;

  return {
    headerRowIndex,
    mapping: {
      location: locIdx,
      barcode: barcodeIdx,
      productName: productIdx,
      roQty: qtyIdx,
    },
  };
}

export default function ImportROModal({
  isOpen,
  onClose,
  onImportSuccess,
  mode = 'import', // 'import' | 'reimport'
  targetRo = null,
  onReimportSuccess,
}) {
  const isReimport = mode === 'reimport' && Boolean(targetRo);

  const [selectedBranch, setSelectedBranch] = useState('PSN');
  const [roDate, setRoDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [roReference, setRoReference] = useState('');
  const [file, setFile] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawSheetRows, setRawSheetRows] = useState([]);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [colMap, setColMap] = useState({ location: -1, barcode: -1, productName: -1, roQty: -1 });
  const [errorMsg, setErrorMsg] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [visiblePreviewLimit, setVisiblePreviewLimit] = useState(50);

  const fileInputRef = useRef(null);
  const workbookRef = useRef(null);

  // Sync / reset modal fields when opened or when switching mode / targetRo
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setFile(null);
    setSheetNames([]);
    setSelectedSheet('');
    setRawSheetRows([]);
    setHeaderRowIndex(0);
    setColMap({ location: -1, barcode: -1, productName: -1, roQty: -1 });
    workbookRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (isReimport && targetRo) {
      setSelectedBranch(targetRo.storeCode || 'PSN');
      setRoDate(toInputDateYMD(targetRo.deliveryDate));
      setRoReference(targetRo.fullReference || targetRo.roNumber || '');
    } else {
      setSelectedBranch('PSN');
      setRoDate(new Date().toISOString().split('T')[0]);
      setRoReference('');
    }
  }, [isOpen, isReimport, targetRo]);

  // Build normalized header options from the chosen headerRowIndex (trimmed & capped so blank XFD columns never freeze the browser)
  const rawHeaders = useMemo(() => {
    if (!rawSheetRows.length) return [];
    const headerRow = rawSheetRows[headerRowIndex] || [];
    const sampleRows = rawSheetRows.slice(headerRowIndex, headerRowIndex + 25);

    let lastNonEmptyCol = -1;
    for (let rIdx = 0; rIdx < sampleRows.length; rIdx++) {
      const row = sampleRows[rIdx];
      if (!Array.isArray(row)) continue;
      const limit = Math.min(row.length, MAX_PREVIEW_COLUMNS);
      for (let c = limit - 1; c > lastNonEmptyCol; c--) {
        const v = row[c];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          lastNonEmptyCol = c;
          break;
        }
      }
    }

    const colCount = Math.min(MAX_PREVIEW_COLUMNS, Math.max(0, lastNonEmptyCol + 1));
    return Array.from({ length: colCount }, (_, idx) => {
      const rawVal = headerRow[idx];
      const label = rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
        ? String(rawVal).trim()
        : `(Empty Col ${colIndexToLetter(idx)})`;
      return {
        index: idx,
        letter: colIndexToLetter(idx),
        label,
      };
    });
  }, [rawSheetRows, headerRowIndex]);

  // Parse preview rows dynamically whenever sheet, headerRowIndex, or column mapping changes
  const previewRows = useMemo(() => {
    if (!rawSheetRows.length || colMap.barcode < 0 || colMap.roQty < 0) return [];

    const parsedItems = [];
    for (let i = headerRowIndex + 1; i < rawSheetRows.length; i++) {
      const row = rawSheetRows[i];
      if (!row || row.length === 0) continue;

      const barcode = String(row[colMap.barcode] !== undefined ? row[colMap.barcode] : '').trim();
      const productName = colMap.productName >= 0
        ? String(row[colMap.productName] !== undefined ? row[colMap.productName] : '').trim()
        : '';
      const rawQty = row[colMap.roQty];
      const rawQtyStr = String(rawQty ?? '').replace(/,/g, '').trim();
      const qty = parseInt(rawQtyStr, 10);

      if (!barcode && !productName) continue;
      if (isNaN(qty) || qty <= 0) continue;

      const isSuspiciousQty = qty > MAX_VALID_RO_QTY || (/^\d+$/.test(rawQtyStr) && rawQtyStr.length > 4);

      parsedItems.push({
        id: `item-${i}`,
        excelRowNo: i + 1,
        location: colMap.location >= 0 && row[colMap.location] ? String(row[colMap.location]).trim() : '',
        barcode: barcode || 'NO_BARCODE',
        productName: productName || 'Unknown Product',
        roQty: qty,
        isSuspiciousQty,
        unit: 'Unit',
      });
    }
    return parsedItems;
  }, [rawSheetRows, headerRowIndex, colMap]);

  // Guard: detect RO Qty exceeding 4 digits (> 9,999 or >4-digit numeric string) — strong indicator that Barcode column was mapped to RO Qty
  const suspiciousQtyRows = useMemo(
    () => previewRows.filter((r) => r.isSuspiciousQty),
    [previewRows]
  );
  const hasInvalidQtyOver4Digits = suspiciousQtyRows.length > 0;

  const newTotalQty = useMemo(
    () => previewRows.reduce((s, it) => s + it.roQty, 0),
    [previewRows]
  );

  const handleShowMorePreview = useCallback(() => {
    setVisiblePreviewLimit((n) => Math.min(200, n + 50));
  }, []);

  if (!isOpen) return null;

  const currentBranchObj = allBranches.find((b) => b.tag === selectedBranch) || {
    tag: selectedBranch,
    name: targetRo?.storeName || selectedBranch,
  };

  const loadSheetFromWorkbook = (workbook, sheetName) => {
    const worksheet = workbook.Sheets[sheetName];
    const rawJson = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', blankrows: false });
    if (!rawJson || rawJson.length < 2) {
      setErrorMsg(`Sheet "${sheetName}" ບໍ່ມີຂໍ້ມູນ ຫຼື ຮູບແບບບໍ່ຖືກຕ້ອງ`);
      setRawSheetRows([]);
      return;
    }
    setErrorMsg('');
    setSelectedSheet(sheetName);
    setVisiblePreviewLimit(50);
    setRawSheetRows(rawJson);
    const detected = detectHeaderAndMapping(rawJson);
    setHeaderRowIndex(detected.headerRowIndex);
    setColMap(detected.mapping);
  };

  const handleFileChange = (e) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setErrorMsg('');
    setFile(selectedFile);
    setIsParsingFile(true);

    const reader = new FileReader();
    reader.onload = (evt) => {
      // Yield 1 frame so the parsing spinner renders before heavy XLSX decoding
      setTimeout(() => {
        try {
          const data = new Uint8Array(evt.target.result);
          if (!data || data.length === 0) {
            setErrorMsg('ໄຟລ໌ Excel ວ່າງ ຫຼື ອ່ານບໍ່ໄດ້');
            return;
          }
          const workbook = XLSX.read(data, {
            type: 'array',
            cellStyles: false,
            cellHTML: false,
            cellFormula: false,
            cellNF: false,
            bookDeps: false,
            bookProps: false,
          });
          workbookRef.current = workbook;
          const names = workbook.SheetNames || [];
          setSheetNames(names);
          if (names.length === 0) {
            setErrorMsg('ໄຟລ໌ Excel ບໍ່ມີ Sheet');
            return;
          }
          loadSheetFromWorkbook(workbook, names[0]);
        } catch (err) {
          console.error(err);
          setErrorMsg('ເກີດຂໍ້ຜິດພາດໃນການອ່ານໄຟລ໌ Excel: ' + err.message);
          setRawSheetRows([]);
        } finally {
          setIsParsingFile(false);
        }
      }, 16);
    };
    reader.onerror = () => {
      setErrorMsg('ບໍ່ສາມາດອ່ານໄຟລ໌ໄດ້');
      setIsParsingFile(false);
    };
    reader.readAsArrayBuffer(selectedFile);
  };

  const handleSheetChange = (nextSheet) => {
    if (!workbookRef.current) return;
    loadSheetFromWorkbook(workbookRef.current, nextSheet);
  };

  const handleHeaderRowChange = (nextRowIdx) => {
    setHeaderRowIndex(nextRowIdx);
    const headers = (rawSheetRows[nextRowIdx] || []).map((h) => String(h ?? '').trim().toLowerCase());
    const colCount = headers.length;
    if (colCount > 0) {
      let locIdx = headers.findIndex((h) => h.includes('location'));
      let barcodeIdx = headers.findIndex((h) => h === 'barcode (product)' || h === 'actual barcode' || h === 'barcode');
      if (barcodeIdx === -1) barcodeIdx = headers.findIndex((h) => h.includes('barcode'));
      if (barcodeIdx === -1 && colCount > 1) barcodeIdx = 1;
      let productIdx = headers.findIndex((h) => h.includes('product') && !h.includes('barcode'));
      if (productIdx === -1) productIdx = headers.findIndex((h) => h.includes('name') || h.includes('description') || h.includes('ຊື່'));
      if (productIdx === -1 && colCount > 3) productIdx = 3;
      let qtyIdx = headers.findIndex((h) => h.includes('picking') || h.includes('qty') || h.includes('ຈຳນວນ') || h.includes('order'));
      if (qtyIdx === -1) qtyIdx = colCount > 4 ? 4 : colCount - 1;
      setColMap({ location: locIdx, barcode: barcodeIdx, productName: productIdx, roQty: qtyIdx });
    }
  };

  const buildColumnDescriptor = (idx) => {
    if (idx === null || idx === undefined || idx < 0) {
      return { index: -1, letter: '—', label: '(Not Mapped)' };
    }
    const found = rawHeaders.find((h) => h.index === idx);
    return {
      index: idx,
      letter: colIndexToLetter(idx),
      label: found?.label || `(Col ${colIndexToLetter(idx)})`,
    };
  };

  const buildImportMeta = () => ({
    fileName: file?.name || 'unknown.xlsx',
    sheetName: selectedSheet || sheetNames[0] || 'Sheet1',
    headerRowIndex,
    rawHeaders,
    columnMapping: {
      location: buildColumnDescriptor(colMap.location),
      barcode: buildColumnDescriptor(colMap.barcode),
      productName: buildColumnDescriptor(colMap.productName),
      roQty: buildColumnDescriptor(colMap.roQty),
    },
    sampleRows: previewRows.slice(0, 5).map((r) => ({
      location: r.location || '',
      barcode: r.barcode,
      productName: r.productName,
      roQty: r.roQty,
    })),
  });

  const handleSave = async () => {
    if (!isReimport && !roReference.trim()) {
      setErrorMsg('ກະລຸນາປ້ອນເລກທີ RO / SO Reference');
      return;
    }
    if (previewRows.length === 0) {
      setErrorMsg('ບໍ່ພົບລາຍການສິນຄ້າທີ່ຖືກຕ້ອງ (ກະລຸນາກວດສອບ Sheet, Header Row ແລະ ການເລືອກຄໍລຳ)');
      return;
    }
    if (hasInvalidQtyOver4Digits) {
      setErrorMsg(
        `ບໍ່ສາມາດ Import ໄດ້: ພົບຕົວເລກໃນຊ່ອງ RO Qty ເກີນ 4 ຫຼັກ (> 9,999) ຈຳນວນ ${suspiciousQtyRows.length} ແຖວ — ອາດຈະເລືອກຊ່ອງ Barcode ຜິດມາໃສ່ຊ່ອງຈຳນວນ!`
      );
      return;
    }

    setIsProcessing(true);
    setErrorMsg('');

    try {
      const importMeta = buildImportMeta();

      if (isReimport && targetRo) {
        await onReimportSuccess?.(targetRo, previewRows, importMeta);
        onClose();
        return;
      }

      let formattedDate = roDate;
      if (roDate.includes('-')) {
        const [y, m, d] = roDate.split('-');
        formattedDate = `${d}/${m}/${y}`;
      }

      const refClean = roReference.trim();
      let soNumber = refClean;
      let roNumber = refClean;
      if (refClean.includes('-')) {
        const parts = refClean.split('-');
        soNumber = parts[0].trim();
        roNumber = parts.slice(1).join('-').trim() || parts[0].trim();
      }

      const newRoId = `ro-import-${Date.now()}`;
      const totalRoQty = previewRows.reduce((sum, it) => sum + it.roQty, 0);

      const itemsWithRoId = previewRows.map((it, idx) => ({
        ...it,
        id: `${newRoId}-item-${idx + 1}`,
      }));

      const newRO = {
        id: newRoId,
        fullReference: refClean,
        soNumber,
        roNumber,
        rawStore: currentBranchObj.name,
        storeCode: selectedBranch,
        storeName: currentBranchObj.name,
        branchTag: selectedBranch,
        deliveryDate: formattedDate,
        totalItems: itemsWithRoId.length,
        totalRoQty,
        items: itemsWithRoId,
        isCustomImported: true,
        createdAt: new Date().toISOString(),
      };

      await onImportSuccess?.(newRO, importMeta);
      onClose();
    } catch (err) {
      setErrorMsg('Error: ' + (err.message || 'Unknown error'));
    } finally {
      setIsProcessing(false);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/80 flex items-center justify-center p-0 sm:p-3"
      style={{ contain: 'strict' }}
    >
      <div className="bg-white sm:rounded-2xl shadow-2xl w-full h-full overflow-hidden border border-slate-200 flex flex-col">
        {/* MODAL HEADER */}
        <div
          className={`px-6 py-4 text-white flex items-center justify-between shrink-0 ${
            isReimport
              ? 'bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600'
              : 'bg-gradient-to-r from-indigo-700 via-indigo-600 to-blue-600'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center border border-white/20 shrink-0">
              {isReimport ? <RefreshCw size={20} className="text-white" /> : <FileSpreadsheet size={22} className="text-white" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-black truncate">
                {isReimport ? 'Re-import ຂໍ້ມູນ RO (ແກ້ໄຂສະເພາະລາຍການສິນຄ້າ)' : 'Import Delivery RO Excel'}
              </h3>
              <p className="text-white/85 text-xs mt-0.5 truncate">
                {isReimport
                  ? 'ຊື່ບິນ, ສາຂາ, ວັນທີ ແລະ ຂໍ້ມູນນັບສະຕ໋ອກເດີມຈະຖືກລັອກໄວ້ບໍ່ປ່ຽນແປງ'
                  : 'Import DC RO To Store (Picking List) + ບັນທຶກປະຫວັດລຳດັບຄໍລຳອັດຕະໂນມັດ'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isProcessing}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer text-white disabled:opacity-40 shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* FULL-SCREEN 2-COLUMN BODY */}
        <div className="flex-1 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12 text-slate-800">
          {/* LEFT PANEL: RO Form + Upload + Sheet & Column Mapping */}
          <div className="lg:col-span-5 p-5 sm:p-6 lg:overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-200 space-y-4 bg-white">
            {errorMsg && (
              <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl text-xs font-bold flex items-start gap-2">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* >4 DIGITS RO QTY GUARD ALERT */}
            {hasInvalidQtyOver4Digits && (
              <div className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 text-rose-800 text-xs space-y-1.5 shadow-sm">
                <div className="font-black flex items-center gap-2 text-rose-700 text-sm">
                  <ShieldAlert size={18} className="shrink-0 text-rose-600" />
                  <span>ແຈ້ງເຕືອນ: ຊ່ອງ RO Qty ມີຕົວເລກເກີນ 4 ຫຼັກ (&gt; 9,999)!</span>
                </div>
                <p className="text-xs leading-relaxed">
                  ພົບ <strong className="font-mono text-rose-700">{suspiciousQtyRows.length} ແຖວ</strong> ທີ່ມີຄ່າເກີນ 4 ຫຼັກ (ເຊັ່ນ: <strong className="font-mono">{suspiciousQtyRows[0]?.roQty}</strong> ຢູ່ແຖວ Excel #{suspiciousQtyRows[0]?.excelRowNo}) — <strong>ອາດຈະເລືອກຊ່ອງຜິດ (ເຊັ່ນ: ເລືອກຊ່ອງ Barcode ມາໃສ່ຊ່ອງຈຳນວນ)</strong>. ກະລຸນາປ່ຽນຄໍລຳ <strong>RO Qty</strong> ໃຫ້ຖືກຕ້ອງກ່ອນ Import!
                </p>
              </div>
            )}

            {/* RE-IMPORT LOCKED HEADER NOTICE */}
            {isReimport && targetRo && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-1">
                <div className="font-black flex items-center gap-1.5 text-amber-800">
                  <Lock size={14} className="shrink-0" />
                  <span>ໂໝດແກ້ໄຂຂໍ້ມູນ (Re-import Items Only) — ຫ້າມແກ້ຫົວຂໍ້ບິນ</span>
                </div>
                <p className="text-[11px] text-amber-800/90 leading-relaxed">
                  ລະບົບຈະອັບເດດສະເພາະລາຍການສິນຄ້າໃນບິນນີ້ເທົ່ານັ້ນ <strong>ຊື່ບິນ (RO/SO Reference), ສາຂາ, ວັນທີ, ສະຖານະ ແລະ ຂໍ້ມູນນັບສະຕ໋ອກຂອງສາຂາຈະບໍ່ຖືກແກ້ໄຂ</strong>
                </p>
              </div>
            )}

            {/* FORM FIELDS GRID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* 1. Branch Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                  <Building2 size={14} className={isReimport ? 'text-amber-600' : 'text-indigo-600'} />
                  <span>Destination Store:</span>
                  {isReimport ? (
                    <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 font-bold">
                      <Lock size={10} /> Locked
                    </span>
                  ) : (
                    <span className="text-rose-500">*</span>
                  )}
                </label>
                <select
                  value={selectedBranch}
                  disabled={isReimport}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-bold text-xs outline-none transition ${
                    isReimport
                      ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                      : 'border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 cursor-pointer'
                  }`}
                >
                  {!allBranches.some((b) => b.tag === selectedBranch) && selectedBranch && (
                    <option value={selectedBranch}>{targetRo?.storeName || selectedBranch}</option>
                  )}
                  {allBranches.map((b) => (
                    <option key={b.tag} value={b.tag}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 2. Date Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                  <Calendar size={14} className={isReimport ? 'text-amber-600' : 'text-indigo-600'} />
                  <span>Delivery Date:</span>
                  {isReimport ? (
                    <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 font-bold">
                      <Lock size={10} /> Locked
                    </span>
                  ) : (
                    <span className="text-rose-500">*</span>
                  )}
                </label>
                <input
                  type="date"
                  value={roDate}
                  disabled={isReimport}
                  onChange={(e) => setRoDate(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-bold text-xs outline-none transition ${
                    isReimport
                      ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                      : 'border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100'
                  }`}
                />
              </div>
            </div>

            {/* 3. RO / SO Reference Input */}
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <Hash size={14} className={isReimport ? 'text-amber-600' : 'text-indigo-600'} />
                <span>RO / SO Reference Number:</span>
                {isReimport ? (
                  <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 font-bold">
                    <Lock size={10} /> Locked (ຊື່ເດີມ)
                  </span>
                ) : (
                  <span className="text-rose-500">*</span>
                )}
              </label>
              <input
                type="text"
                placeholder="e.g. SO17-111020001260904393 or 0772RO1710100012609"
                value={roReference}
                disabled={isReimport}
                onChange={(e) => setRoReference(e.target.value)}
                className={`w-full px-4 py-2.5 rounded-xl border font-mono text-xs font-bold outline-none transition ${
                  isReimport
                    ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                    : 'border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100'
                }`}
              />
            </div>

            {/* 4. Excel File Upload */}
            <div className="space-y-1.5">
              <label className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                <FileSpreadsheet size={14} className={isReimport ? 'text-amber-600' : 'text-indigo-600'} />
                <span>{isReimport ? 'Upload Repaired Excel File (.xlsx / .xls):' : 'Upload Excel File (.xlsx / .xls):'}</span>
                <span className="text-rose-500">*</span>
              </label>

              <div
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-4 text-center cursor-pointer transition-all ${
                  file
                    ? isReimport
                      ? 'border-amber-400 bg-amber-50/40'
                      : 'border-indigo-400 bg-indigo-50/30'
                    : 'border-slate-200 hover:border-indigo-400 hover:bg-slate-50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <UploadCloud size={26} className={`mx-auto mb-1 ${file ? (isReimport ? 'text-amber-600' : 'text-indigo-600') : 'text-slate-400'}`} />
                {file ? (
                  <div>
                    <p className={`text-xs font-black flex items-center justify-center gap-1.5 ${isReimport ? 'text-amber-700' : 'text-indigo-700'}`}>
                      <CheckCircle2 size={14} /> {file.name}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Size: {(file.size / 1024).toFixed(1)} KB · Click to change file
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-bold text-slate-600">Click to select file or drag and drop here</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Supported columns: Location | Barcode | Actual Barcode | Product | Picking for Store
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* 5. SHEET & COLUMN MAPPING SELECTOR */}
            {rawSheetRows.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-black text-slate-700">
                    <Columns size={14} className="text-indigo-600" />
                    <span>ກວດສອບ / ເລືອກລຳດັບຄໍລຳກ່ອນ Import (ບັນທຶກເກັບໃນ History)</span>
                  </div>
                  <span className="text-[10px] font-bold text-slate-400">
                    {rawHeaders.length} columns
                  </span>
                </div>

                {/* Sheet & Header Row selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <Table2 size={12} /> Sheet Name:
                    </label>
                    <select
                      value={selectedSheet}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {sheetNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-500">Header Row (ແຖວຫົວຕາຕະລາງ):</label>
                    <select
                      value={headerRowIndex}
                      onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold outline-none focus:border-indigo-500 cursor-pointer"
                    >
                      {rawSheetRows.slice(0, Math.min(rawSheetRows.length, 10)).map((r, idx) => (
                        <option key={idx} value={idx}>
                          Row #{idx + 1} — {(r || []).filter(Boolean).slice(0, 3).join(' | ').slice(0, 42) || '(empty)'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 4 Field Column Mapping Dropdowns */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {[
                    { key: 'barcode', label: 'Barcode *', required: true },
                    { key: 'roQty', label: 'RO Qty (Picking / ຈຳນວນ) *', required: true },
                    { key: 'productName', label: 'Product Name', required: false },
                    { key: 'location', label: 'Location (Optional)', required: false },
                  ].map((field) => {
                    const isQtyInvalid = field.key === 'roQty' && hasInvalidQtyOver4Digits;
                    return (
                      <div key={field.key} className="space-y-1">
                        <label className={`text-[11px] font-black flex items-center justify-between ${isQtyInvalid ? 'text-rose-600' : 'text-slate-700'}`}>
                          <span>{field.label}</span>
                          {isQtyInvalid && <span className="text-[10px] text-rose-600 font-black">⚠ ເກີນ 4 ຫຼັກ!</span>}
                        </label>
                        <select
                          value={colMap[field.key]}
                          onChange={(e) =>
                            setColMap((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                          }
                          className={`w-full px-3 py-2 rounded-xl border text-xs font-bold outline-none cursor-pointer ${
                            isQtyInvalid || (field.required && colMap[field.key] < 0)
                              ? 'border-rose-400 bg-rose-50 text-rose-700 ring-2 ring-rose-100'
                              : 'border-slate-200 bg-white text-slate-700 focus:border-indigo-500'
                          }`}
                        >
                          <option value={-1}>— ບໍ່ເລືອກ (None) —</option>
                          {rawHeaders.map((h) => (
                            <option key={h.index} value={h.index}>
                              Col {h.letter} — {h.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* RE-IMPORT BEFORE VS AFTER COMPARISON */}
            {isReimport && targetRo && previewRows.length > 0 && (
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-900 text-white text-xs">
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
                  <div className="text-[10px] font-bold text-slate-400 uppercase">ຂໍ້ມູນເດີມ (Before)</div>
                  <div className="text-base font-black font-mono text-rose-300 mt-0.5">
                    {targetRo.totalItems || targetRo.items?.length || 0} SKUs · {(targetRo.totalRoQty || 0).toLocaleString()} pcs
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30">
                  <div className="text-[10px] font-bold text-emerald-300 uppercase">ຂໍ້ມູນໃໝ່ (After Re-import)</div>
                  <div className="text-base font-black font-mono text-emerald-300 mt-0.5">
                    {previewRows.length} SKUs · {newTotalQty.toLocaleString()} pcs
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANEL: Full-Height Memoized Live Preview Table */}
          <PreviewTablePanel
            previewRows={previewRows}
            newTotalQty={newTotalQty}
            hasInvalidQtyOver4Digits={hasInvalidQtyOver4Digits}
            suspiciousCount={suspiciousQtyRows.length}
            isReimport={isReimport}
            isParsingFile={isParsingFile}
            colMap={colMap}
            visibleLimit={visiblePreviewLimit}
            onShowMore={handleShowMorePreview}
          />
        </div>

        {/* MODAL FOOTER */}
        <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs font-bold text-slate-500">
            {hasInvalidQtyOver4Digits ? (
              <span className="text-rose-600 font-black">
                ⛔ ຖືກລັອກໄວ້: ຊ່ອງ RO Qty ມີຄ່າເກີນ 4 ຫຼັກ ({suspiciousQtyRows.length} ແຖວ) — ກະລຸນາເລືອກຄໍລຳ RO Qty ໃໝ່
              </span>
            ) : previewRows.length > 0 ? (
              <span>
                ພ້ອມບັນທຶກ <strong className="font-mono text-slate-800">{previewRows.length.toLocaleString()}</strong> ລາຍການ · ລວມ{' '}
                <strong className="font-mono text-slate-800">{newTotalQty.toLocaleString()}</strong> ຊິ້ນ
              </span>
            ) : (
              <span>ເລືອກໄຟລ໌ Excel ເພື່ອເລີ່ມຕົ້ນ</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              disabled={isProcessing}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={
                isProcessing ||
                previewRows.length === 0 ||
                hasInvalidQtyOver4Digits ||
                (!isReimport && !roReference.trim())
              }
              className={`px-6 py-2.5 rounded-xl text-white text-xs font-black shadow-md disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-2 cursor-pointer active:scale-95 ${
                isReimport
                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 shadow-amber-200'
                  : 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 shadow-indigo-200'
              }`}
            >
              {isReimport ? <RefreshCw size={15} className={isProcessing ? 'animate-spin' : ''} /> : <UploadCloud size={16} />}
              <span>
                {isProcessing
                  ? 'Saving...'
                  : isReimport
                    ? `Confirm Re-import (${previewRows.length} items)`
                    : `Import this RO (${previewRows.length} items)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
