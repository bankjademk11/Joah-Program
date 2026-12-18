import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  RefreshCw,
  MapPin,
  Building2,
  User,
  AlertTriangle,
  Loader2,
  CheckSquare,
  Square,
  FileWarning,
  ShieldCheck,
  Calendar,
  ArrowUpDown,
  FilterX,
} from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { logStoreInventoryHistory } from '../../utils/supabaseSync';

const STATUS_TABS = [
  { id: 'pending', label: 'ລໍຖ້າອະນຸມັດ' },
  { id: 'approved', label: 'ອະນຸມັດແລ້ວ' },
  { id: 'rejected', label: 'ປະຕິເສດ' },
  { id: 'all', label: 'ທັງໝົດ' },
];

const DATE_PRESETS = [
  { id: 'all', label: 'ທຸກວັນທີ' },
  { id: 'today', label: 'ມື້ນີ້' },
  { id: 'yesterday', label: 'ມື້ວານ' },
  { id: '7d', label: '7 ມື້ຜ່ານມາ' },
  { id: '30d', label: '30 ມື້ຜ່ານມາ' },
];

const toLocalDateInput = (dateObj) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatDateTime = (iso) => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

export default function DeleteRequestApprovalModal({
  isOpen,
  onClose,
  currentUser,
  onApprovedAny,
}) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [tableMissingError, setTableMissingError] = useState(false);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom'
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateField, setDateField] = useState('created_at'); // 'created_at' | 'reviewed_at'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest) | 'asc' (oldest)
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [processingIds, setProcessingIds] = useState(new Set());
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);

  // Inline Reject Prompt State
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectNote, setRejectNote] = useState('');

  // Status banner feedback inside modal
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'error', text: string }

  const adminActor = useMemo(() => {
    if (currentUser && typeof currentUser === 'object') {
      return currentUser.id
        ? `${currentUser.name || 'Admin'} (${currentUser.id})`
        : currentUser.name || 'Admin';
    }
    return localStorage.getItem('joah_employee_name') || 'Admin';
  }, [currentUser]);

  const showBanner = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const applyDatePreset = (presetId) => {
    setDatePreset(presetId);
    const now = new Date();
    if (presetId === 'all') {
      setDateFrom('');
      setDateTo('');
      return;
    }
    if (presetId === 'today') {
      const todayStr = toLocalDateInput(now);
      setDateFrom(todayStr);
      setDateTo(todayStr);
      return;
    }
    if (presetId === 'yesterday') {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      const yestStr = toLocalDateInput(yest);
      setDateFrom(yestStr);
      setDateTo(yestStr);
      return;
    }
    if (presetId === '7d') {
      const from = new Date(now);
      from.setDate(from.getDate() - 6);
      setDateFrom(toLocalDateInput(from));
      setDateTo(toLocalDateInput(now));
      return;
    }
    if (presetId === '30d') {
      const from = new Date(now);
      from.setDate(from.getDate() - 29);
      setDateFrom(toLocalDateInput(from));
      setDateTo(toLocalDateInput(now));
    }
  };

  const fetchRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setTableMissingError(false);
    try {
      let query = supabase
        .from('location_delete_requests')
        .select('*');

      if (dateFrom) {
        const startLocal = new Date(`${dateFrom}T00:00:00`);
        if (!Number.isNaN(startLocal.getTime())) {
          query = query.gte(dateField, startLocal.toISOString());
        }
      }
      if (dateTo) {
        const endLocal = new Date(`${dateTo}T23:59:59.999`);
        if (!Number.isNaN(endLocal.getTime())) {
          query = query.lte(dateField, endLocal.toISOString());
        }
      }

      const { data, error } = await query
        .order('created_at', { ascending: sortOrder === 'asc' })
        .limit(1000);

      if (error) {
        if (
          error.code === '42P01' ||
          String(error.message || '').toLowerCase().includes('does not exist') ||
          String(error.message || '').toLowerCase().includes('could not find the table')
        ) {
          setTableMissingError(true);
          setRequests([]);
          return;
        }
        throw error;
      }

      setRequests(data || []);
    } catch (err) {
      console.error('[DeleteRequestApprovalModal] Fetch error:', err);
      showBanner('error', `ໂຫຼດຂໍ້ມູນບໍ່ສຳເລັດ: ${err.message}`);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [dateFrom, dateTo, dateField, sortOrder]);

  useEffect(() => {
    if (!isOpen) return;
    fetchRequests(false);
    setSelectedIds(new Set());
    setRejectingId(null);
    setRejectNote('');

    const channel = supabase
      .channel('loc_delete_requests_modal_rt')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'location_delete_requests' },
        () => {
          fetchRequests(true);
        }
      )
      .subscribe();

    const handleEsc = (e) => {
      if (e.key === 'Escape' && !isBulkProcessing) onClose();
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEsc);

    return () => {
      supabase.removeChannel(channel);
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, fetchRequests, isBulkProcessing, onClose]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    requests.forEach((r) => {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
      else if (r.status === 'rejected') rejected += 1;
    });
    return { pending, approved, rejected, all: requests.length };
  }, [requests]);

  const branches = useMemo(() => {
    const set = new Set();
    requests.forEach((r) => {
      if (r.branch_id) set.add(r.branch_id);
    });
    return Array.from(set).sort();
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (branchFilter !== 'ALL' && r.branch_id !== branchFilter) return false;
      if (q) {
        const hay = [
          r.barcode_no,
          r.item_name,
          r.location_code,
          r.branch_id,
          r.reason,
          r.note,
          r.requested_by,
          r.reviewed_by,
          r.review_note,
          formatDateTime(r.created_at),
          formatDateTime(r.reviewed_at),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const ta = new Date(a[dateField] || a.created_at || 0).getTime();
      const tb = new Date(b[dateField] || b.created_at || 0).getTime();
      return sortOrder === 'asc' ? ta - tb : tb - ta;
    });
  }, [requests, statusFilter, branchFilter, searchQuery, dateField, sortOrder]);

  const hasActiveFilters = Boolean(dateFrom || dateTo || branchFilter !== 'ALL' || searchQuery.trim());

  const clearAllFilters = () => {
    setDatePreset('all');
    setDateFrom('');
    setDateTo('');
    setDateField('created_at');
    setBranchFilter('ALL');
    setSearchQuery('');
  };

  const selectablePending = useMemo(
    () => filteredRequests.filter((r) => r.status === 'pending'),
    [filteredRequests]
  );

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectablePending.length === 0) return;
    const allSelected = selectablePending.every((r) => selectedIds.has(r.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectablePending.map((r) => r.id)));
    }
  };

  // Core single-item approve & delete from store_inventory
  const executeApproveSingle = async (req) => {
    const targetTable = req.source_table || 'store_inventory';

    // 1. Delete exact row by primary key id and retrieve deleted snapshot
    const { data: deletedRows, error: delErr } = await supabase
      .from(targetTable)
      .delete()
      .eq('id', req.target_row_id)
      .select('id, store_qty, shelf_location, item_name, barcode_no');

    if (delErr) throw delErr;

    const deletedRow = Array.isArray(deletedRows) && deletedRows.length > 0 ? deletedRows[0] : null;
    const oldQty = deletedRow ? Number(deletedRow.store_qty || 0) : Number(req.qty_at_request || 0);

    // 2. Write audit log to store_inventory_history
    if (targetTable === 'store_inventory') {
      await logStoreInventoryHistory({
        actionType: 'deleted',
        barcode: req.barcode_no,
        itemName: deletedRow?.item_name || req.item_name || '',
        oldQty,
        newQty: 0,
        oldLocation: deletedRow?.shelf_location || req.location_code,
        newLocation: 'DELETED',
        reason: `ອະນຸມັດລຶບໂລເຄຊັ້ນ (${req.reason}) · ແຈ້ງໂດຍ ${req.requested_by}`,
        branchId: req.branch_id,
        updatedBy: adminActor,
      });
    }

    // 3. Mark request as approved
    const reviewedAt = new Date().toISOString();
    const { error: updErr } = await supabase
      .from('location_delete_requests')
      .update({
        status: 'approved',
        reviewed_by: adminActor,
        review_note: deletedRow ? 'ລຶບອອກຈາກລະບົບແລ້ວ' : 'ແຖວຂໍ້ມູນຖືກລຶບໄປກ່ອນໜ້ານີ້ແລ້ວ',
        reviewed_at: reviewedAt,
      })
      .eq('id', req.id);

    if (updErr) throw updErr;

    return { reviewedAt, existed: Boolean(deletedRow) };
  };

  const handleApproveOne = async (req) => {
    if (processingIds.has(req.id) || isBulkProcessing) return;
    setProcessingIds((prev) => new Set(prev).add(req.id));
    try {
      await executeApproveSingle(req);
      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: 'approved',
                reviewed_by: adminActor,
                reviewed_at: new Date().toISOString(),
              }
            : item
        )
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
      showBanner('success', `✓ ອະນຸມັດ ແລະ ລຶບໂລເຄຊັ້ນ ${req.location_code} (${req.barcode_no}) ສຳເລັດ`);
      if (onApprovedAny) onApprovedAny();
    } catch (err) {
      console.error('[Approve Error]', err);
      showBanner('error', `ອະນຸມັດບໍ່ສຳເລັດ: ${err.message}`);
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
    }
  };

  const handleBulkApprove = async () => {
    const targets = requests.filter((r) => r.status === 'pending' && selectedIds.has(r.id));
    if (targets.length === 0 || isBulkProcessing) return;

    if (
      !window.confirm(
        `ຢືນຢັນອະນຸມັດ ແລະ ລຶບໂລເຄຊັ້ນທັງໝົດ ${targets.length} ລາຍການທີ່ເລືອກອອກຈາກ Store Inventory ແທ້ບໍ່?`
      )
    ) {
      return;
    }

    setIsBulkProcessing(true);
    let okCount = 0;
    let failCount = 0;

    for (const req of targets) {
      try {
        await executeApproveSingle(req);
        okCount += 1;
      } catch (err) {
        console.error('[Bulk Approve Item Error]', req.id, err);
        failCount += 1;
      }
    }

    await fetchRequests(true);
    setSelectedIds(new Set());
    setIsBulkProcessing(false);

    if (okCount > 0 && onApprovedAny) {
      onApprovedAny();
    }

    if (failCount === 0) {
      showBanner('success', `✓ ອະນຸມັດ ແລະ ລຶບສຳເລັດທັງໝົດ ${okCount} ລາຍການ`);
    } else {
      showBanner('error', `ສຳເລັດ ${okCount} ລາຍການ, ຜິດພາດ ${failCount} ລາຍການ`);
    }
  };

  const handleConfirmReject = async (req) => {
    if (processingIds.has(req.id) || isBulkProcessing) return;
    setProcessingIds((prev) => new Set(prev).add(req.id));
    try {
      const reviewedAt = new Date().toISOString();
      const noteValue = rejectNote.trim() || 'ປະຕິເສດຄຳຂໍລຶບໂດຍ Admin';
      const { error } = await supabase
        .from('location_delete_requests')
        .update({
          status: 'rejected',
          reviewed_by: adminActor,
          review_note: noteValue,
          reviewed_at: reviewedAt,
        })
        .eq('id', req.id);

      if (error) throw error;

      setRequests((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: 'rejected',
                reviewed_by: adminActor,
                review_note: noteValue,
                reviewed_at: reviewedAt,
              }
            : item
        )
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
      setRejectingId(null);
      setRejectNote('');
      showBanner('success', `ປະຕິເສດຄຳຂໍໂລເຄຊັ້ນ ${req.location_code} ແລ້ວ (ຂໍ້ມູນຍັງຄົງຢູ່ປົກກະຕິ)`);
    } catch (err) {
      console.error('[Reject Error]', err);
      showBanner('error', `ປະຕິເສດບໍ່ສຳເລັດ: ${err.message}`);
    } finally {
      setProcessingIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
    }
  };

  if (!isOpen) return null;

  const allPendingSelected =
    selectablePending.length > 0 && selectablePending.every((r) => selectedIds.has(r.id));

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-2 sm:p-5 bg-black/60 font-lao">
      <div
        className="absolute inset-0"
        onClick={!isBulkProcessing ? onClose : undefined}
      />

      <div className="relative z-10 w-full max-w-5xl h-[92vh] sm:h-[88vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Accent */}
        <div className="h-1.5 w-full bg-rose-600 flex-shrink-0" />

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-rose-600 text-white shadow-sm shrink-0">
              <ShieldCheck size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  ອະນຸມັດຄຳຂໍແຈ້ງລຶບໂລເຄຊັ້ນ
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  Store Inventory
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ກວດສອບຄຳຂໍແຈ້ງລຶບຈາກໜ້າຮ້ານ · ກົດ Approve ເພື່ອລຶບໂລເຄຊັ້ນອອກຈາກຖານຂໍ້ມູນອັດຕະໂນມັດ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fetchRequests(false)}
              disabled={loading || isBulkProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>ໂຫຼດໃໝ່</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isBulkProcessing}
              className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Summary Strip + Filters */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 flex-shrink-0">
          {/* Feedback Toast Banner */}
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="opacity-70 hover:opacity-100"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Tabs + Search + Branch */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Status Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {STATUS_TABS.map((tab) => {
                const count = counts[tab.id] || 0;
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setSelectedIds(new Set());
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                        tab.id === 'pending' && count > 0
                          ? 'bg-rose-600 text-white'
                          : active
                            ? 'bg-white/20 dark:bg-slate-900/15'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Branch Filter & Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-slate-400"
              >
                <option value="ALL">ທຸກສາຂາ ({requests.length})</option>
                {branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ຄົ້ນຫາ ບາໂຄດ, ໂລເຄຊັ້ນ, ຜູ້ແຈ້ງ, ວັນທີ..."
                  className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-slate-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    title="ລ້າງຄຳຄົ້ນຫາ"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Date & Time Range Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Quick Date Presets */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-0.5">
                <Calendar size={13} /> ຊ່ວງເວລາ:
              </span>
              {DATE_PRESETS.map((preset) => {
                const isActive = datePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyDatePreset(preset.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Custom Date Range + Date Field + Sort */}
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={dateField}
                onChange={(e) => setDateField(e.target.value)}
                className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
                title="ເລືອກກອງຕາມວັນທີແຈ້ງ ຫຼື ວັນທີກວດສອບ"
              >
                <option value="created_at">ວັນທີແຈ້ງ</option>
                <option value="reviewed_at">ວັນທີອະນຸມັດ/ປະຕິເສດ</option>
              </select>

              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDatePreset(e.target.value || dateTo ? 'custom' : 'all');
                }}
                className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-rose-400"
                title="ຈາກວັນທີ"
              />
              <span className="text-[11px] text-slate-400 font-bold">–</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDatePreset(dateFrom || e.target.value ? 'custom' : 'all');
                }}
                className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-rose-400"
                title="ເຖິງວັນທີ"
              />

              <button
                type="button"
                onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                title="ສະຫຼັບລຽງລຳດັບເວລາ"
              >
                <ArrowUpDown size={12} />
                <span>{sortOrder === 'desc' ? 'ໃໝ່ສຸດກ່ອນ' : 'ເກົ່າສຸດກ່ອນ'}</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="h-8 px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800 text-[11px] font-bold text-rose-600 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <FilterX size={12} />
                  <span>ລ້າງຕົວກອງ</span>
                </button>
              )}
            </div>
          </div>

          {/* Bulk Selection Toolbar (Only when pending rows visible) */}
          {selectablePending.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {allPendingSelected ? (
                  <CheckSquare size={15} className="text-emerald-600" />
                ) : (
                  <Square size={15} className="text-slate-400" />
                )}
                <span>
                  ເລືອກທັງໝົດທີ່ລໍຖ້າ ({selectablePending.length} ລາຍການ)
                </span>
              </button>

              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleBulkApprove}
                  disabled={isBulkProcessing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isBulkProcessing ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  <span>
                    Approve &amp; ລຶບທີ່ເລືອກ ({selectedIds.size})
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Request List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/60 dark:bg-slate-950/40 custom-scrollbar">
          {tableMissingError ? (
            <div className="p-6 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-center space-y-2 max-w-lg mx-auto my-8">
              <FileWarning size={32} className="mx-auto text-amber-600 dark:text-amber-400" />
              <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                ຍັງບໍ່ໄດ້ສ້າງຕາຕະລາງ location_delete_requests ໃນ Supabase
              </h3>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                ກະລຸນາຣັນໄຟລ໌ SQL <code className="font-mono font-bold">supabase/create_location_delete_requests.sql</code> ໃນ Supabase SQL Editor ກ່ອນ ແລ້ວກົດໂຫຼດໃໝ່
              </p>
            </div>
          ) : loading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 size={28} className="animate-spin text-rose-500" />
              <span className="text-xs font-bold">ກຳລັງໂຫຼດລາຍການຄຳຂໍແຈ້ງລຶບ...</span>
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center gap-2.5 text-slate-400">
              <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
                <CheckCircle2 size={26} className="text-emerald-500" />
              </div>
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                {statusFilter === 'pending'
                  ? 'ບໍ່ມີຄຳຂໍແຈ້ງລຶບທີ່ລໍຖ້າອະນຸມັດ'
                  : 'ບໍ່ພົບລາຍການຕາມເງື່ອນໄຂທີ່ຄົ້ນຫາ'}
              </p>
              <p className="text-xs text-slate-400">
                ເມື່ອພະນັກງານໜ້າຮ້ານກົດແຈ້ງລຶບໂລເຄຊັ້ນ ລາຍການຈະປາກົດຢູ່ໜ້ານີ້ທັນທີ
              </p>
            </div>
          ) : (
            filteredRequests.map((req) => {
              const isPending = req.status === 'pending';
              const isBusy = processingIds.has(req.id) || isBulkProcessing;
              const isSelected = selectedIds.has(req.id);
              const isRejecting = rejectingId === req.id;

              return (
                <div
                  key={req.id}
                  className={`rounded-xl border bg-white dark:bg-slate-900 p-4 transition-colors shadow-sm ${
                    isPending
                      ? isSelected
                        ? 'border-emerald-400 dark:border-emerald-600 ring-1 ring-emerald-400/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      : 'border-slate-200/80 dark:border-slate-800/80 opacity-90'
                  }`}
                >
                  <div className="flex flex-col md:flex-row md:items-start justify-between gap-3.5">
                    {/* Left Info */}
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      {isPending && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(req.id)}
                          disabled={isBusy}
                          className="mt-1 text-slate-400 hover:text-emerald-600 shrink-0 cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare size={18} className="text-emerald-600" />
                          ) : (
                            <Square size={18} />
                          )}
                        </button>
                      )}

                      <div className="flex-1 min-w-0 space-y-2">
                        {/* Top Badges */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-600 text-white text-xs font-black font-mono">
                            <MapPin size={12} />
                            {req.location_code}
                          </span>

                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold border border-slate-200 dark:border-slate-700">
                            <Building2 size={11} className="text-slate-400" />
                            {req.branch_id}
                          </span>

                          {req.status === 'pending' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold border border-amber-200 dark:border-amber-800">
                              <Clock size={11} /> ລໍຖ້າອະນຸມັດ
                            </span>
                          )}
                          {req.status === 'approved' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold border border-emerald-200 dark:border-emerald-800">
                              <CheckCircle2 size={11} /> ອະນຸມັດ &amp; ລຶບແລ້ວ
                            </span>
                          )}
                          {req.status === 'rejected' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11px] font-bold">
                              <XCircle size={11} /> ປະຕິເສດແລ້ວ
                            </span>
                          )}

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              Number(req.qty_at_request || 0) > 0
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {Number(req.qty_at_request || 0) > 0 && <AlertTriangle size={11} />}
                            QTY ຕອນແຈ້ງ: {Number(req.qty_at_request || 0)}
                          </span>
                        </div>

                        {/* Barcode & Product Name */}
                        <div>
                          <span className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                            {req.barcode_no}
                          </span>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                            {req.item_name || '-'}
                          </h4>
                        </div>

                        {/* Reason & Optional Note */}
                        <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 text-xs space-y-1">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">ເຫດຜົນ: </span>
                            <span className="font-bold text-slate-800 dark:text-slate-100">{req.reason}</span>
                          </div>
                          {req.note && (
                            <div className="text-slate-600 dark:text-slate-300">
                              <span className="text-slate-400">ໝາຍເຫດ: </span>
                              {req.note}
                            </div>
                          )}
                        </div>

                        {/* Requester & Reviewer Metadata */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <User size={12} />
                            ແຈ້ງໂດຍ: <strong className="text-slate-700 dark:text-slate-200">{req.requested_by}</strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} />
                            {formatDateTime(req.created_at)}
                          </span>
                          {req.reviewed_by && (
                            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                              · ກວດໂດຍ: <strong>{req.reviewed_by}</strong> ({formatDateTime(req.reviewed_at)})
                              {req.review_note ? ` — ${req.review_note}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right Action Buttons (Pending only) */}
                    {isPending && (
                      <div className="flex md:flex-col items-stretch gap-2 shrink-0 md:w-40">
                        <button
                          type="button"
                          onClick={() => handleApproveOne(req)}
                          disabled={isBusy}
                          className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {processingIds.has(req.id) ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                          <span>Approve &amp; ລຶບ</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (isRejecting) {
                              setRejectingId(null);
                              setRejectNote('');
                            } else {
                              setRejectingId(req.id);
                              setRejectNote('');
                            }
                          }}
                          disabled={isBusy}
                          className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-rose-300 dark:hover:border-rose-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <XCircle size={14} />
                          <span>ປະຕິເສດ</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Inline Reject Reason Confirmation Box */}
                  {isPending && isRejecting && (
                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="text"
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="ລະບຸເຫດຜົນການປະຕິເສດ (ຖ້າມີ)..."
                        autoFocus
                        className="flex-1 h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-rose-300 dark:border-rose-700 text-xs text-slate-800 dark:text-white outline-none focus:border-rose-500"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(null);
                            setRejectNote('');
                          }}
                          className="h-9 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          ຍົກເລີກ
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmReject(req)}
                          disabled={isBusy}
                          className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {processingIds.has(req.id) ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <XCircle size={13} />
                          )}
                          <span>ຢືນຢັນປະຕິເສດ</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
