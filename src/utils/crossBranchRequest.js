export const CROSS_BRANCH_DEFAULT_TARGET = 'ສີວິໄລ';
export const CROSS_BRANCH_TALADLAO_TARGET = 'ຕະຫຼາດລາວ';
export const REQUEST_TYPE_SAME = 'same_branch';
export const REQUEST_TYPE_CROSS = 'cross_branch';

/**
 * Resolve the supplier warehouse branch for cross-branch requisitions based on requester branch:
 * - ດົງໂດກ (JmartDD / JMDD / Dongdok) requests from ຕະຫຼາດລາວ (TLL)
 * - Other Phonthong-style branches (ໂພນຕ້ອງ, ສົມຫວັງ, etc.) request from ສີວິໄລ (SVL)
 */
export const getCrossBranchTargetBranch = (sourceBranch) => {
  const s = String(sourceBranch ?? '').trim().toLowerCase();
  if (
    s === 'ດົງໂດກ' ||
    s.includes('ດົງໂດກ') ||
    s === 'jmartdd' ||
    s.includes('jmartdd') ||
    s === 'jmdd' ||
    s === 'dongdok'
  ) {
    return CROSS_BRANCH_TALADLAO_TARGET;
  }
  return CROSS_BRANCH_DEFAULT_TARGET;
};

/**
 * Short display code for a cross-branch supplier branch (e.g. SVL, TLL).
 */
export const getCrossBranchShortCode = (targetBranch) => {
  const s = String(targetBranch ?? '').trim().toLowerCase();
  if (s === 'ຕະຫຼາດລາວ' || s.includes('ຕະຫຼາດລາວ') || s.includes('talad') || s === 'tll') {
    return 'TLL';
  }
  if (s === 'ສີວິໄລ' || s.includes('ສີວິໄລ') || s.includes('sivilay') || s === 'svl') {
    return 'SVL';
  }
  return String(targetBranch || 'SVL');
};

/**
 * Determine whether a store_requests row represents a cross-branch requisition.
 */
export const isCrossBranchRequest = (req) => {
  if (!req) return false;
  if (req.request_type === REQUEST_TYPE_CROSS) return true;
  return Boolean(req.target_branch_id && req.target_branch_id !== req.branch_id);
};

/**
 * Return the branch ID whose warehouse (location_inventory) fulfills this request.
 * For cross-branch requests, target_branch_id is the supplier branch (e.g. 'ສີວິໄລ').
 * For same-branch requests, branch_id is both requester and supplier warehouse.
 */
export const getWarehouseBranchForRequest = (req) => {
  if (!req) return null;
  return req.target_branch_id || req.branch_id || null;
};

/**
 * Format actor display name consistently with existing store_requests records.
 */
export const formatUserActor = (currentUser, fallback = 'Staff') => {
  if (!currentUser) return fallback;
  return currentUser.id
    ? `${currentUser.name || fallback} (${currentUser.id})`
    : (currentUser.name || fallback);
};

/**
 * Generate a unique batch_id for cross-branch requisitions.
 */
export const generateCrossBranchBatchId = () => {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand4 = Math.floor(1000 + Math.random() * 9000);
  return `REQ-XBR-${yy}${mm}${dd}-${rand4}`;
};

/**
 * Detect Supabase/PostgREST schema error caused before running add_cross_branch_to_store_requests.sql.
 */
export const isMissingCrossBranchColumnError = (err) => {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const text = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`;
  return /request_type|target_branch_id|request_note|reply_note/i.test(text);
};

export const CROSS_BRANCH_SQL_NOTICE =
  'ກະລຸນາຣັນໄຟລ໌ SQL (add_cross_branch_to_store_requests.sql) ໃນ Supabase SQL Editor ກ່ອນໃຊ້ງານລະບົບຂໍເບີກຂ້າມສາຂາ';

/**
 * Build store_requests insert rows for a cross-branch requisition batch.
 */
export const buildCrossBranchPayloadRows = ({
  items = [],
  sourceBranch,
  targetBranch,
  requesterStr,
  note = '',
  batchId = generateCrossBranchBatchId(),
}) => {
  const resolvedTargetBranch = targetBranch || getCrossBranchTargetBranch(sourceBranch);
  const cleanNote = String(note || '').trim() || null;
  return items.map((item) => ({
    barcode: String(item.barcode || '').trim(),
    product_name: item.itemName || item.product_name || item.barcode,
    qty: Math.max(1, Number(item.requestQty || item.qty || 1)),
    status: 'pending',
    request_by: requesterStr,
    branch_id: sourceBranch,
    target_branch_id: resolvedTargetBranch,
    request_type: REQUEST_TYPE_CROSS,
    request_note: cleanNote,
    batch_id: batchId,
    stock_at_request: Number(item.stockAtRequest ?? item.phonthongTotalQty ?? item.qty ?? 0),
  }));
};

/**
 * Aggregate per-barcode live cross-branch request statuses for StoreResultTable & Modal.
 */
export const buildCrossBranchStatusMap = (rows = []) => {
  const sorted = [...rows].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );

  const map = {};
  for (const row of sorted) {
    const bc = String(row.barcode || '').trim();
    if (!bc) continue;

    if (!map[bc]) {
      map[bc] = {
        latest: row,
        pendingQty: 0,
        hasPending: false,
        acceptedUnconfirmedQty: 0,
        hasAcceptedUnconfirmed: false,
        confirmedCount: 0,
      };
    }

    const entry = map[bc];
    const q = Number(row.qty || 0);
    if (row.status === 'pending') {
      entry.pendingQty += q;
      entry.hasPending = true;
    } else if ((row.status === 'accepted' || row.status === 'approved') && !row.store_confirmed_at) {
      entry.acceptedUnconfirmedQty += q;
      entry.hasAcceptedUnconfirmed = true;
    } else if ((row.status === 'accepted' || row.status === 'approved') && row.store_confirmed_at) {
      entry.confirmedCount += 1;
    }
  }
  return map;
};

/**
 * Group cross-branch store_requests rows by batch_id with summary counts and notes.
 */
export const groupCrossBranchBatches = (rows = []) => {
  const groups = {};
  for (const req of rows) {
    const groupId = req.batch_id || `legacy_${req.id}`;
    if (!groups[groupId]) {
      groups[groupId] = {
        batch_id: groupId,
        created_at: req.created_at,
        updated_at: req.updated_at,
        branch_id: req.branch_id,
        target_branch_id: req.target_branch_id || getCrossBranchTargetBranch(req.branch_id),
        request_by: req.request_by,
        accepted_by: req.accepted_by || null,
        store_confirmed_by: req.store_confirmed_by || null,
        store_confirmed_at: req.store_confirmed_at || null,
        request_note: req.request_note || '',
        reply_note: req.reply_note || '',
        items: [],
      };
    }
    const g = groups[groupId];
    g.items.push(req);
    if (!g.accepted_by && req.accepted_by) g.accepted_by = req.accepted_by;
    if (!g.store_confirmed_by && req.store_confirmed_by) g.store_confirmed_by = req.store_confirmed_by;
    if (!g.request_note && req.request_note) g.request_note = req.request_note;
    if (!g.reply_note && req.reply_note) g.reply_note = req.reply_note;
    if (req.store_confirmed_at && (!g.store_confirmed_at || new Date(req.store_confirmed_at) > new Date(g.store_confirmed_at))) {
      g.store_confirmed_at = req.store_confirmed_at;
    }
    if (req.updated_at && (!g.updated_at || new Date(req.updated_at) > new Date(g.updated_at))) {
      g.updated_at = req.updated_at;
    }
  }

  return Object.values(groups)
    .map((g) => {
      const pendingCount = g.items.filter((i) => i.status === 'pending').length;
      const acceptedCount = g.items.filter((i) => (i.status === 'accepted' || i.status === 'approved') && !i.store_confirmed_at).length;
      const confirmedCount = g.items.filter((i) => i.status !== 'rejected' && Boolean(i.store_confirmed_at)).length;
      const rejectedCount = g.items.filter((i) => i.status === 'rejected').length;
      const totalQty = g.items.reduce((sum, i) => sum + Number(i.qty || 0), 0);

      let lifecycleStatus = 'received';
      if (pendingCount > 0) {
        lifecycleStatus = 'pending';
      } else if (acceptedCount > 0) {
        lifecycleStatus = confirmedCount > 0 ? 'partial_receive' : 'awaiting_receive';
      } else if (rejectedCount === g.items.length) {
        lifecycleStatus = 'rejected';
      } else if (confirmedCount > 0 && rejectedCount > 0) {
        lifecycleStatus = 'mixed_received';
      }

      return {
        ...g,
        pendingCount,
        acceptedCount,
        confirmedCount,
        rejectedCount,
        totalQty,
        lifecycleStatus,
      };
    })
    .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
};

/**
 * Compute per-SKU store_ro_counts updates after submitting a cross-branch requisition:
 * - Always clears physical_count to null (resets counted qty + variance).
 * - Clears order_qty to null if requested qty >= orderQty (or orderQty <= 0).
 * - Reduces order_qty to (orderQty - requestQty) when SVL only partially covers the RO order.
 */
export const partitionRoCountsAfterCrossBranchSubmit = ({
  items = [],
  branchId,
  updatedBy = 'Staff',
  timestamp = new Date().toISOString(),
}) => {
  const fullClearBarcodes = [];
  const partialUpserts = [];

  for (const item of items) {
    const barcode = String(item.barcode || '').trim();
    if (!barcode) continue;

    const requested = Math.max(1, Number(item.requestQty || item.qty || 1));
    const currentOrder = Number(item.orderQty || 0);

    if (currentOrder > requested) {
      partialUpserts.push({
        branch_id: branchId,
        barcode_no: barcode,
        physical_count: null,
        order_qty: currentOrder - requested,
        updated_by: updatedBy,
        last_updated: timestamp,
      });
    } else {
      fullClearBarcodes.push(barcode);
    }
  }

  return {
    fullClearBarcodes,
    partialUpserts,
    fullyClearedCount: fullClearBarcodes.length,
    remainingDcCount: partialUpserts.length,
  };
};

/**
 * Persist smart RO count/order resets in store_ro_counts after a cross-branch request is sent.
 */
export const applyRoCountsResetAfterCrossBranchSubmit = async ({
  supabaseClient,
  items = [],
  branchId,
  updatedBy = 'Staff',
}) => {
  const now = new Date().toISOString();
  const {
    fullClearBarcodes,
    partialUpserts,
    fullyClearedCount,
    remainingDcCount,
  } = partitionRoCountsAfterCrossBranchSubmit({ items, branchId, updatedBy, timestamp: now });

  if (!supabaseClient || !branchId || (fullyClearedCount === 0 && remainingDcCount === 0)) {
    return { fullyClearedCount, remainingDcCount, error: null };
  }

  try {
    for (let i = 0; i < fullClearBarcodes.length; i += 200) {
      const chunk = fullClearBarcodes.slice(i, i + 200);
      const { error } = await supabaseClient
        .from('store_ro_counts')
        .update({
          physical_count: null,
          order_qty: null,
          updated_by: updatedBy,
          last_updated: now,
        })
        .eq('branch_id', branchId)
        .in('barcode_no', chunk);
      if (error) return { fullyClearedCount, remainingDcCount, error };
    }

    for (let i = 0; i < partialUpserts.length; i += 200) {
      const chunk = partialUpserts.slice(i, i + 200);
      const { error } = await supabaseClient
        .from('store_ro_counts')
        .upsert(chunk, { onConflict: 'branch_id, barcode_no' });
      if (error) return { fullyClearedCount, remainingDcCount, error };
    }

    return { fullyClearedCount, remainingDcCount, error: null };
  } catch (err) {
    return { fullyClearedCount, remainingDcCount, error: err };
  }
};

