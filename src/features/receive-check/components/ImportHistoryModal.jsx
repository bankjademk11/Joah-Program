import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  History, X, Search, RefreshCw, FileSpreadsheet, User, Calendar,
  Building2, Columns, ChevronDown, ChevronUp, AlertTriangle, Table2, ArrowRight
} from 'lucide-react';
import { fetchReceiveOrderImportHistory } from '../services/receiveSupabaseService';

export default function ImportHistoryModal({
  isOpen,
  onClose,
  filterRo = null, // optional RO object to filter history to one specific bill
  onOpenReimport,  // optional callback(roId) to jump straight to Re-import from history
}) {
  const [rows, setRows] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllBills, setShowAllBills] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  const activeRoId = filterRo && !showAllBills ? filterRo.id : null;

  const loadHistory = async () => {
    setIsLoading(true);
    try {
      const res = await fetchReceiveOrderImportHistory({
        receiveOrderId: activeRoId,
        limit: 150,
      });
      setRows(res.rows || []);
      setMissingTable(Boolean(res.missingTable));
      if ((res.rows || []).length > 0 && !expandedId) {
        setExpandedId(res.rows[0].id);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setShowAllBills(false);
    setSearchQuery('');
    setExpandedId(null);
  }, [isOpen, filterRo?.id]);

  useEffect(() => {
    if (!isOpen) return;
    loadHistory();
  }, [isOpen, activeRoId]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      return (
        String(r.full_reference || '').toLowerCase().includes(q) ||
        String(r.ro_number || '').toLowerCase().includes(q) ||
        String(r.file_name || '').toLowerCase().includes(q) ||
        String(r.imported_by || '').toLowerCase().includes(q) ||
        String(r.store_code || '').toLowerCase().includes(q) ||
        String(r.sheet_name || '').toLowerCase().includes(q)
      );
    });
  }, [rows, searchQuery]);

  if (!isOpen) return null;

  const formatColBadge = (desc) => {
    if (!desc || desc.index === undefined || desc.index < 0) return '— (ບໍ່ເລືອກ)';
    return `Col ${desc.letter} · ${desc.label}`;
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/80 flex items-center justify-center p-0 sm:p-3"
      style={{ contain: 'strict' }}
    >
      <div className="bg-white sm:rounded-3xl shadow-2xl w-full h-full overflow-hidden border border-slate-200 flex flex-col">
        {/* HEADER */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-900 to-blue-900 px-6 py-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
              <History size={20} className="text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-black truncate">
                RO Excel Import History (ຫຼັກຖານການ Import &amp; ລຳດັບຄໍລຳ)
              </h3>
              <p className="text-white/75 text-xs mt-0.5 truncate">
                {activeRoId
                  ? `ກຳລັງເບິ່ງສະເພາະບິນ: ${filterRo.roNumber || filterRo.fullReference} (${filterRo.storeCode})`
                  : 'ສະແດງປະຫວັດການ Import ແລະ Re-import ທັງໝົດໃນລະບົບ'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer text-white shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* TOOLBAR */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2 flex-1">
            <Search size={14} className="text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="ຄົ້ນຫາຊື່ບິນ, ຊື່ໄຟລ໌ Excel, ຊື່ພະນັກງານ, ສາຂາ..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 text-xs bg-transparent outline-none text-slate-700 font-medium"
            />
          </div>

          <div className="flex items-center gap-2">
            {filterRo && (
              <button
                type="button"
                onClick={() => setShowAllBills((v) => !v)}
                className={`px-3 py-2 rounded-xl text-xs font-black border transition cursor-pointer ${
                  showAllBills
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {showAllBills ? 'ສະແດງສະເພາະບິນນີ້' : 'ເບິ່ງທຸກບິນທັງໝົດ'}
              </button>
            )}
            <button
              type="button"
              onClick={loadHistory}
              disabled={isLoading}
              className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-black flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* BODY */}
        <div className="p-6 overflow-y-auto space-y-3.5 flex-1 bg-slate-50/40">
          {isLoading ? (
            <div className="py-12 text-center text-slate-400 text-xs font-bold flex flex-col items-center gap-2">
              <RefreshCw size={22} className="animate-spin text-indigo-500" />
              <span>ກຳລັງໂຫຼດປະຫວັດການ Import...</span>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-1.5">
              <History size={32} className="mx-auto text-slate-300" />
              <p className="text-sm font-black text-slate-500">ຍັງບໍ່ມີປະຫວັດການ Import</p>
              <p className="text-xs text-slate-400">
                ທຸກຄັ້ງທີ່ມີການກົດ Import ຫຼື Re-import ຈາກນີ້ໄປ ລະບົບຈະບັນທຶກຫຼັກຖານລຳດັບຄໍລຳໄວ້ທີ່ນີ້ທັງໝົດ
              </p>
            </div>
          ) : (
            filteredRows.map((entry) => {
              const isReimport = entry.action_type === 'REIMPORT';
              const isExpanded = expandedId === entry.id;
              const mapping = entry.column_mapping || {};
              const rawHeaders = Array.isArray(entry.raw_headers) ? entry.raw_headers : [];
              const sampleRows = Array.isArray(entry.sample_rows) ? entry.sample_rows : [];

              return (
                <div
                  key={entry.id}
                  className={`rounded-2xl border bg-white shadow-xs overflow-hidden transition ${
                    isReimport ? 'border-amber-200' : 'border-slate-200'
                  }`}
                >
                  {/* Summary Header */}
                  <div
                    onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    className="p-4 cursor-pointer hover:bg-slate-50/80 transition flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            isReimport
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                          }`}
                        >
                          {isReimport ? '🔄 RE-IMPORT (ແກ້ໄຂຂໍ້ມູນ)' : '🆕 IMPORT ໃໝ່'}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px]">
                          <User size={11} className="text-slate-500" />
                          {entry.imported_by || 'Staff'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 font-bold">
                          {entry.created_at ? new Date(entry.created_at).toLocaleString('en-GB') : '-'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isReimport && entry.prev_total_items !== null && entry.prev_total_items !== undefined ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-black font-mono">
                            <span>{entry.prev_total_items} SKUs ({Number(entry.prev_total_ro_qty || 0).toLocaleString()})</span>
                            <ArrowRight size={11} />
                            <span>{entry.total_items} SKUs ({Number(entry.total_ro_qty || 0).toLocaleString()})</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-black font-mono">
                            {entry.total_items} SKUs · {Number(entry.total_ro_qty || 0).toLocaleString()} pcs
                          </span>
                        )}
                        {isExpanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                      </div>
                    </div>

                    {/* RO & File Info */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="font-mono font-black text-indigo-700">
                        {entry.full_reference || entry.ro_number || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                        <Building2 size={12} className="text-slate-400" /> {entry.store_code || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono">
                        <Calendar size={12} className="text-slate-400" /> {entry.delivery_date || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                        <FileSpreadsheet size={12} /> {entry.file_name || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
                        <Table2 size={12} /> Sheet: {entry.sheet_name || '—'} (Header Row #{(entry.header_row_index ?? 0) + 1})
                      </span>
                    </div>

                    {/* Quick 4-Column Mapping Evidence Pills */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                      <div className="px-2.5 py-1.5 rounded-xl bg-indigo-50/70 border border-indigo-100 text-[11px]">
                        <div className="text-[9px] font-black uppercase text-indigo-500">Barcode</div>
                        <div className="font-mono font-bold text-slate-800 truncate">{formatColBadge(mapping.barcode)}</div>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-amber-50/80 border border-amber-200 text-[11px]">
                        <div className="text-[9px] font-black uppercase text-amber-600">RO Qty (ຈຳນວນ)</div>
                        <div className="font-mono font-bold text-slate-800 truncate">{formatColBadge(mapping.roQty)}</div>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                        <div className="text-[9px] font-black uppercase text-slate-500">Product Name</div>
                        <div className="font-mono font-bold text-slate-800 truncate">{formatColBadge(mapping.productName)}</div>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
                        <div className="text-[9px] font-black uppercase text-slate-500">Location</div>
                        <div className="font-mono font-bold text-slate-800 truncate">{formatColBadge(mapping.location)}</div>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Forensic Details: Raw Excel Headers + Sample Parsed Rows */}
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-slate-50/70 space-y-3">
                      {rawHeaders.length > 0 && (
                        <div>
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                            <Columns size={12} /> ຫົວຕາຕະລາງທັງໝົດໃນໄຟລ໌ Excel ທີ່ອັບໂຫຼດ (Row #{(entry.header_row_index ?? 0) + 1}):
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {rawHeaders.map((h) => {
                              const isUsed =
                                mapping.barcode?.index === h.index ||
                                mapping.roQty?.index === h.index ||
                                mapping.productName?.index === h.index ||
                                mapping.location?.index === h.index;
                              return (
                                <span
                                  key={h.index}
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border ${
                                    isUsed
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-500 border-slate-200'
                                  }`}
                                >
                                  Col {h.letter}: {h.label}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {sampleRows.length > 0 && (
                        <div>
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                            ຕົວຢ່າງ 5 ແຖວທຳອິດທີ່ລະບົບອ່ານເຂົ້າຕອນ Import:
                          </div>
                          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                            <table className="w-full text-left text-[11px]">
                              <thead className="bg-slate-100 text-[10px] font-black text-slate-500 uppercase">
                                <tr>
                                  <th className="px-2.5 py-1.5">Location</th>
                                  <th className="px-2.5 py-1.5">Barcode</th>
                                  <th className="px-2.5 py-1.5">Product Name</th>
                                  <th className="px-2.5 py-1.5 text-right">RO Qty</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {sampleRows.map((sr, i) => (
                                  <tr key={i}>
                                    <td className="px-2.5 py-1.5 font-mono text-slate-500">{sr.location || '-'}</td>
                                    <td className="px-2.5 py-1.5 font-mono font-bold text-indigo-700">{sr.barcode}</td>
                                    <td className="px-2.5 py-1.5 text-slate-700 truncate max-w-[240px]">{sr.productName}</td>
                                    <td className="px-2.5 py-1.5 text-right font-mono font-black text-slate-800">{sr.roQty}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {onOpenReimport && entry.receive_order_id && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenReimport(entry.receive_order_id);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black transition cursor-pointer active:scale-95 shadow-xs"
                          >
                            <RefreshCw size={12} />
                            <span>ແກ້ໄຂຂໍ້ມູນບິນນີ້ (Re-import)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* FOOTER */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs font-bold text-slate-500">
            ສະແດງ {filteredRows.length} ລາຍການປະຫວັດ
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
