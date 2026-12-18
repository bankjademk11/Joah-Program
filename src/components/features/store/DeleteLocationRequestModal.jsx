import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Trash2,
  MapPin,
  AlertTriangle,
  Loader2,
  Send,
  User,
  CheckCircle2,
  Building2,
  Calendar,
} from 'lucide-react';
import { supabase } from '../../../utils/supabaseClient';

const DELETE_REASONS = [
  'ໂລເຄຊັ້ນຜິດ / ສະແກນຜິດຊັ້ນ',
  'ສິນຄ້າບໍ່ຢູ່ຊັ້ນນີ້ແລ້ວ (ຍ້າຍອອກແລ້ວ)',
  'ໂລເຄຊັ້ນຊ້ຳຊ້ອນໃນລະບົບ',
  'ສິນຄ້າຍົກເລີກການວາງຂາຍໃນຊັ້ນນີ້',
  'ອື່ນໆ',
];

export default function DeleteLocationRequestModal({
  isOpen,
  onClose,
  target, // { rowId, branchId, barcode, itemName, locationCode, qty }
  requesterName,
  onSubmitted,
  onError,
}) {
  const [selectedReason, setSelectedReason] = useState(DELETE_REASONS[0]);
  const [otherReason, setOtherReason] = useState('');
  const [extraNote, setExtraNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [openedAt, setOpenedAt] = useState(() => new Date());

  useEffect(() => {
    if (isOpen) {
      setSelectedReason(DELETE_REASONS[0]);
      setOtherReason('');
      setExtraNote('');
      setIsSubmitting(false);
      setOpenedAt(new Date());
    }
  }, [isOpen, target?.rowId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !target) return null;

  const finalReason =
    selectedReason === 'ອື່ນໆ'
      ? otherReason.trim()
      : selectedReason;

  const canSubmit = !isSubmitting && Boolean(finalReason);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;

    if (!target.rowId) {
      if (onError) onError('ບໍ່ພົບ ID ຂອງແຖວຂໍ້ມູນໃນ Cloud Database');
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Prevent duplicate pending request on the same store_inventory row
      const targetRowIdStr = String(target.rowId).trim();
      const { data: existing, error: checkErr } = await supabase
        .from('location_delete_requests')
        .select('id')
        .eq('source_table', 'store_inventory')
        .eq('target_row_id', targetRowIdStr)
        .eq('status', 'pending')
        .limit(1);

      if (checkErr) throw checkErr;

      if (existing && existing.length > 0) {
        if (onSubmitted) {
          onSubmitted({ target_row_id: targetRowIdStr, alreadyExists: true });
        }
        onClose();
        return;
      }

      // 2. Insert new delete request (explicitly saving report timestamp)
      const payload = {
        source_table: 'store_inventory',
        target_row_id: targetRowIdStr,
        branch_id: target.branchId || 'ໂພນສີນວນ',
        barcode_no: String(target.barcode || '').trim(),
        item_name: target.itemName || '',
        location_code: String(target.locationCode || '').trim(),
        qty_at_request: Number(target.qty || 0),
        reason: finalReason,
        note: extraNote.trim() || null,
        status: 'pending',
        requested_by: requesterName || 'Store Staff',
        created_at: new Date().toISOString(),
      };

      const { data: inserted, error: insertErr } = await supabase
        .from('location_delete_requests')
        .insert([payload])
        .select()
        .single();

      if (insertErr) throw insertErr;

      if (onSubmitted) {
        onSubmitted(inserted);
      }
      onClose();
    } catch (err) {
      console.error('[DeleteLocationRequestModal] Submit error:', err);
      const msg = err?.message || 'ເກີດຂໍ້ຜິດພາດໃນການສົ່ງຄຳຂໍແຈ້ງລຶບ';
      if (onError) onError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4 bg-black/55 font-lao">
      <div
        className="absolute inset-0"
        onClick={!isSubmitting ? onClose : undefined}
      />

      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-[460px] max-h-[88vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Rose Accent */}
        <div className="h-1.5 w-full bg-rose-600 flex-shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-rose-600 text-white shadow-sm shrink-0">
              <Trash2 size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight">
                ແຈ້ງຂໍລຶບໂລເຄຊັ້ນສິນຄ້າ
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ສົ່ງຄຳຂໍໃຫ້ Admin ກວດສອບ ແລະ ອະນຸມັດລຶບ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
          {/* Target Location Summary Card */}
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/40 dark:bg-slate-800/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-black font-mono tracking-wide">
                <MapPin size={13} />
                <span>{target.locationCode}</span>
              </div>
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <Building2 size={11} className="text-slate-400" />
                <span>{target.branchId}</span>
              </div>
            </div>

            <div className="space-y-1 pt-1 border-t border-rose-200/70 dark:border-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">ບາໂຄດ:</span>
                <span className="text-xs font-mono font-bold text-slate-800 dark:text-slate-100">
                  {target.barcode}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-800 dark:text-white leading-snug">
                {target.itemName || '-'}
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">ຈຳນວນໃນໂລເຄຊັ້ນນີ້:</span>
                <span
                  className={`text-xs font-black px-2 py-0.5 rounded-md ${
                    Number(target.qty || 0) > 0
                      ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {Number(target.qty || 0)} ຊິ້ນ
                </span>
              </div>
            </div>

            {Number(target.qty || 0) > 0 && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[11px] font-semibold">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  ໂລເຄຊັ້ນນີ້ຍັງມີຈຳນວນຄ້າງຢູ່ {Number(target.qty)} ຊິ້ນ — ກະລຸນາກວດສອບໃຫ້ແນ່ໃຈວ່າບໍ່ມີສິນຄ້າຢູ່ຊັ້ນນີ້ແທ້
                </span>
              </div>
            )}
          </div>

          {/* Reason Picker */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
              <span>ເຫດຜົນທີ່ຂໍລຶບໂລເຄຊັ້ນນີ້</span>
              <span className="text-[10px] font-bold text-rose-500">ຈຳເປັນ *</span>
            </label>
            <div className="space-y-1.5">
              {DELETE_REASONS.map((reason) => {
                const isSelected = selectedReason === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReason(reason)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200'
                        : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{reason}</span>
                    <CheckCircle2
                      size={15}
                      className={isSelected ? 'text-rose-600 dark:text-rose-400 shrink-0' : 'text-slate-300 dark:text-slate-600 shrink-0'}
                    />
                  </button>
                );
              })}
            </div>

            {selectedReason === 'ອື່ນໆ' && (
              <input
                type="text"
                value={otherReason}
                onChange={(e) => setOtherReason(e.target.value)}
                placeholder="ກະລຸນາລະບຸເຫດຜົນການຂໍລຶບ..."
                autoFocus
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-700 text-xs text-slate-800 dark:text-white outline-none focus:border-rose-500"
              />
            )}
          </div>

          {/* Optional Extra Note */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
              ໝາຍເຫດເພີ່ມເຕີມ (ຖ້າມີ)
            </label>
            <textarea
              rows={2}
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="ເຊັ່ນ: ສະແກນຫຼົງເປັນໂລເຄຊັ້ນຫຼັງສາງ, ຍ້າຍໄປຊັ້ນ PFC01-1 ແລ້ວ..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-slate-400 dark:focus:border-slate-500 resize-none"
            />
          </div>

          {/* Requester & Timestamp Readout */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-1.5 min-w-0">
              <User size={14} className="text-slate-400 shrink-0" />
              <span className="text-slate-500 dark:text-slate-400">ຜູ້ແຈ້ງ:</span>
              <span className="font-bold truncate">{requesterName || 'Store Staff'}</span>
            </div>
            <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
              <Calendar size={12} className="text-slate-400" />
              <span>
                {openedAt.toLocaleString('en-GB', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 grid grid-cols-2 gap-2.5 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            ຍົກເລີກ
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-sm"
          >
            {isSubmitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            <span>{isSubmitting ? 'ກຳລັງສົ່ງ...' : 'ສົ່ງຄຳຂໍແຈ້ງລຶບ'}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
