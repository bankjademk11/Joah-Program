import { supabase } from '../../../utils/supabaseClient';

const PAGE_SIZE = 1000;
const CONCURRENCY = 6;

function normalizeDateYMD(rawDate) {
  if (!rawDate) return '';
  const clean = String(rawDate).trim();
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return clean;
}

/**
 * Fetch all pages of a Supabase query in parallel batches after page 0 returns exact count.
 */
async function fetchAllPagesParallel(buildQuery) {
  const { data: firstPage, count, error: firstErr } = await buildQuery({ withCount: true })
    .range(0, PAGE_SIZE - 1);

  if (firstErr) throw firstErr;
  if (!firstPage || firstPage.length === 0) return [];

  const total = typeof count === 'number' ? count : firstPage.length;
  if (firstPage.length < PAGE_SIZE || total <= PAGE_SIZE) {
    return firstPage;
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const allRows = [...firstPage];

  for (let startPage = 1; startPage < totalPages; startPage += CONCURRENCY) {
    const endPage = Math.min(startPage + CONCURRENCY, totalPages);
    const batchPromises = [];
    for (let p = startPage; p < endPage; p++) {
      const from = p * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      batchPromises.push(buildQuery({ withCount: false }).range(from, to));
    }
    const results = await Promise.all(batchPromises);
    for (const res of results) {
      if (res.error) throw res.error;
      if (res.data?.length) allRows.push(...res.data);
    }
  }

  return allRows;
}

/**
 * Fetch all receive orders with their items from Supabase
 */
export async function fetchAllReceiveOrders() {
  try {
    const { data: orders, error: ordersErr } = await supabase
      .from('receive_orders')
      .select('*')
      .order('created_at', { ascending: false });

    if (ordersErr) {
      if (ordersErr.code === '42P01' || ordersErr.message?.includes('does not exist') || ordersErr.code === 'PGRST205' || ordersErr.code === 'PGRST301') {
        const notFoundErr = new Error('TABLES_NOT_FOUND');
        notFoundErr.original = ordersErr;
        throw notFoundErr;
      }
      throw ordersErr;
    }
    if (!orders || orders.length === 0) return [];

    const orderIds = orders.map(o => o.id);
    const branches = Array.from(new Set(orders.map(o => o.store_code).filter(Boolean)));
    const dates = Array.from(new Set(orders.map(o => normalizeDateYMD(o.delivery_date)).filter(Boolean)));

    // Fetch receive_order_items AND stock_count_lak8 in parallel using concurrent page batches
    const itemsPromise = fetchAllPagesParallel(({ withCount }) =>
      supabase
        .from('receive_order_items')
        .select(
          'id, receive_order_id, location, barcode, product_name, ro_qty, received_qty, remark, unit',
          withCount ? { count: 'exact' } : undefined
        )
        .in('receive_order_id', orderIds)
        .order('id', { ascending: true })
    );

    const stockCountsPromise =
      branches.length > 0 && dates.length > 0
        ? fetchAllPagesParallel(({ withCount }) =>
            supabase
              .from('stock_count_lak8')
              .select(
                'id, barcode, qty, branch, count_date, ro_reference',
                withCount ? { count: 'exact' } : undefined
              )
              .in('branch', branches)
              .in('count_date', dates)
              .order('id', { ascending: true })
          ).catch((e) => {
            console.warn('Failed to fetch live counts for receive_orders list:', e);
            return [];
          })
        : Promise.resolve([]);

    const [items, allStockCounts] = await Promise.all([itemsPromise, stockCountsPromise]);

    // Group items by receive_order_id
    const itemsByOrder = {};
    for (const it of items) {
      if (!itemsByOrder[it.receive_order_id]) {
        itemsByOrder[it.receive_order_id] = [];
      }
      itemsByOrder[it.receive_order_id].push({
        id: it.id,
        receiveOrderId: it.receive_order_id,
        location: it.location || '',
        barcode: it.barcode,
        productName: it.product_name,
        roQty: Number(it.ro_qty) || 0,
        received: it.received_qty !== null ? Number(it.received_qty) : null,
        remark: it.remark || '',
        unit: it.unit || 'Unit'
      });
    }

    // O(M) single-pass indexing of stock counts into Hash Maps
    const countsByBranchDateRo = new Map();
    const countsByBranchDateAll = new Map();

    for (const sc of allStockCounts) {
      const scBranch = (sc.branch || '').trim().toLowerCase();
      const scDate = sc.count_date || '';
      const scRoRef = (sc.ro_reference || '').trim().toLowerCase();
      const qty = Number(sc.qty) || 0;

      const roKey = `${scBranch}||${scDate}||${scRoRef}`;
      let roMap = countsByBranchDateRo.get(roKey);
      if (!roMap) {
        roMap = new Map();
        countsByBranchDateRo.set(roKey, roMap);
      }
      roMap.set(sc.barcode, (roMap.get(sc.barcode) || 0) + qty);

      const allKey = `${scBranch}||${scDate}`;
      let allMap = countsByBranchDateAll.get(allKey);
      if (!allMap) {
        allMap = new Map();
        countsByBranchDateAll.set(allKey, allMap);
      }
      allMap.set(sc.barcode, (allMap.get(sc.barcode) || 0) + qty);
    }

    // O(N) mapping of orders
    return orders.map(o => {
      const roRef = (o.full_reference || o.ro_number || '').trim().toLowerCase();
      const branchLower = (o.store_code || '').trim().toLowerCase();
      const formattedOrderDate = normalizeDateYMD(o.delivery_date);

      const countedMap = roRef
        ? countsByBranchDateRo.get(`${branchLower}||${formattedOrderDate}||${roRef}`)
        : countsByBranchDateAll.get(`${branchLower}||${formattedOrderDate}`);

      const orderItems = (itemsByOrder[o.id] || []).map(it => {
        const liveReceived = countedMap?.has(it.barcode)
          ? countedMap.get(it.barcode)
          : it.received;
        return {
          ...it,
          received: liveReceived
        };
      });

      return {
        id: o.id,
        fullReference: o.full_reference || o.ro_number,
        soNumber: o.so_number || '',
        roNumber: o.ro_number,
        rawStore: o.store_name,
        storeCode: o.store_code,
        storeName: o.store_name,
        branchTag: o.branch_tag,
        deliveryDate: o.delivery_date,
        totalItems: o.total_items,
        totalRoQty: o.total_ro_qty,
        status: o.status,
        createdAt: o.created_at,
        items: orderItems
      };
    });
  } catch (err) {
    console.error('Error fetching receive orders from Supabase:', err);
    throw err;
  }
}

/**
 * Insert a new receive order and its line items into Supabase
 */
export async function insertReceiveOrder(orderData, itemsData) {
  try {
    // 1. Insert into receive_orders
    const { data: insertedOrder, error: orderErr } = await supabase
      .from('receive_orders')
      .insert({
        ro_number: orderData.roNumber,
        so_number: orderData.soNumber,
        full_reference: orderData.fullReference,
        branch_tag: orderData.branchTag,
        store_code: orderData.storeCode,
        store_name: orderData.storeName,
        delivery_date: orderData.deliveryDate,
        total_items: orderData.totalItems,
        total_ro_qty: orderData.totalRoQty,
        status: orderData.status || 'WAITING'
      })
      .select()
      .single();

    if (orderErr) throw orderErr;

    // 2. Prepare and insert line items in chunks
    const itemsToInsert = itemsData.map(item => ({
      receive_order_id: insertedOrder.id,
      location: item.location || '',
      barcode: item.barcode,
      actual_barcode: item.actualBarcode || item.barcode,
      product_name: item.productName,
      ro_qty: item.roQty,
      received_qty: item.received !== undefined ? item.received : null,
      remark: item.remark || '',
      unit: item.unit || 'Unit'
    }));

    const chunkSize = 200;
    const insertPromises = [];
    for (let i = 0; i < itemsToInsert.length; i += chunkSize) {
      const chunk = itemsToInsert.slice(i, i + chunkSize);
      insertPromises.push(
        supabase
          .from('receive_order_items')
          .insert(chunk)
          .select('id, receive_order_id, location, barcode, product_name, ro_qty, received_qty, remark, unit')
      );
    }

    const chunkResults = await Promise.all(insertPromises);
    const insertedItems = [];
    for (const { data: chunkRows, error: chunkErr } of chunkResults) {
      if (chunkErr) throw chunkErr;
      if (chunkRows?.length) {
        for (const it of chunkRows) {
          insertedItems.push({
            id: it.id,
            receiveOrderId: it.receive_order_id,
            location: it.location || '',
            barcode: it.barcode,
            productName: it.product_name,
            roQty: Number(it.ro_qty) || 0,
            received: it.received_qty !== null ? Number(it.received_qty) : null,
            remark: it.remark || '',
            unit: it.unit || 'Unit'
          });
        }
      }
    }

    return { ...insertedOrder, insertedItems };
  } catch (err) {
    console.error('Error inserting receive order to Supabase:', err);
    throw err;
  }
}

/**
 * Update received quantity or remark for an individual item
 */
export async function updateReceiveOrderItem(itemId, updates) {
  try {
    const payload = {};
    if (updates.received !== undefined) payload.received_qty = updates.received;
    if (updates.remark !== undefined) payload.remark = updates.remark;
    payload.updated_at = new Date().toISOString();

    const { data, error } = await supabase
      .from('receive_order_items')
      .update(payload)
      .eq('id', itemId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (err) {
    console.error('Error updating receive order item:', err);
    throw err;
  }
}

/**
 * Update overall RO order status
 */
export async function updateReceiveOrderStatus(orderId, status) {
  try {
    const { data, error } = await supabase
      .from('receive_orders')
      .update({
        status,
        updated_at: new Date().toISOString()
      })
      .eq('id', orderId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (err) {
    console.error('Error updating receive order status:', err);
    throw err;
  }
}

/**
 * Delete a specific receive order and its items
 */
export async function deleteReceiveOrder(orderId) {
  try {
    const { error } = await supabase
      .from('receive_orders')
      .delete()
      .eq('id', orderId);
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Error deleting receive order:', err);
    throw err;
  }
}

/**
 * Clear all receive orders and items from database
 */
export async function clearAllReceiveOrders() {
  try {
    const { error } = await supabase
      .from('receive_orders')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Error clearing all receive orders:', err);
    throw err;
  }
}

function parseImportHistoryFromNotes(notesValue) {
  if (!notesValue) return { wrapper: {}, list: [] };
  if (typeof notesValue === 'object') {
    const list = Array.isArray(notesValue.import_history) ? notesValue.import_history : [];
    return { wrapper: notesValue, list };
  }
  const str = String(notesValue).trim();
  if (!str) return { wrapper: {}, list: [] };
  try {
    const parsed = JSON.parse(str);
    if (parsed && typeof parsed === 'object') {
      const list = Array.isArray(parsed.import_history) ? parsed.import_history : [];
      return { wrapper: parsed, list };
    }
  } catch {
    // Preserve any legacy plain-text note under user_note
    return { wrapper: { user_note: str }, list: [] };
  }
  return { wrapper: {}, list: [] };
}

/**
 * Safely replace ONLY the line items (receive_order_items) of an existing RO bill.
 * NEVER modifies ro_number, so_number, full_reference, store_code, delivery_date, status, or stock_count_lak8.
 * Preserves previously saved received_qty and remark per barcode when the barcode still exists.
 */
export async function reimportReceiveOrderItems(orderId, newItemsData) {
  if (!orderId) throw new Error('Missing receive order ID');
  if (!Array.isArray(newItemsData) || newItemsData.length === 0) {
    throw new Error('New Excel data has no valid items');
  }

  // 1. Backup existing items of this RO before modifying (for rollback safety + preserving received_qty/remark)
  const { data: existingItems, error: fetchErr } = await supabase
    .from('receive_order_items')
    .select('id, receive_order_id, location, barcode, actual_barcode, product_name, ro_qty, received_qty, remark, unit')
    .eq('receive_order_id', orderId);

  if (fetchErr) throw fetchErr;

  const existingByBarcode = new Map();
  for (const row of existingItems || []) {
    const bc = String(row.barcode || '').trim();
    if (bc && !existingByBarcode.has(bc)) {
      existingByBarcode.set(bc, row);
    }
  }

  const prevTotalItems = (existingItems || []).length;
  const prevTotalRoQty = (existingItems || []).reduce((sum, it) => sum + (Number(it.ro_qty) || 0), 0);

  const itemsToInsert = newItemsData.map((item) => {
    const bc = String(item.barcode || '').trim();
    const prev = existingByBarcode.get(bc);
    return {
      receive_order_id: orderId,
      location: item.location || '',
      barcode: bc || 'NO_BARCODE',
      actual_barcode: item.actualBarcode || bc || 'NO_BARCODE',
      product_name: item.productName || 'Unknown Product',
      ro_qty: Number(item.roQty) || 0,
      received_qty: prev && prev.received_qty !== null && prev.received_qty !== undefined ? prev.received_qty : null,
      remark: prev?.remark || item.remark || '',
      unit: item.unit || prev?.unit || 'Unit',
    };
  });

  // 2. Delete old items ONLY for this receive_order_id
  const { error: delErr } = await supabase
    .from('receive_order_items')
    .delete()
    .eq('receive_order_id', orderId);

  if (delErr) throw delErr;

  // 3. Insert repaired items in chunks; if any chunk fails, restore the backed-up old items immediately
  const insertedItems = [];
  const chunkSize = 200;
  try {
    for (let i = 0; i < itemsToInsert.length; i += chunkSize) {
      const chunk = itemsToInsert.slice(i, i + chunkSize);
      const { data: chunkData, error: insErr } = await supabase
        .from('receive_order_items')
        .insert(chunk)
        .select('id, receive_order_id, location, barcode, product_name, ro_qty, received_qty, remark, unit');
      if (insErr) throw insErr;
      if (chunkData) insertedItems.push(...chunkData);
    }
  } catch (insertError) {
    console.error('Re-import insert failed, attempting automatic restore of previous items:', insertError);
    try {
      await supabase.from('receive_order_items').delete().eq('receive_order_id', orderId);
      if (existingItems && existingItems.length > 0) {
        const restoreRows = existingItems.map(({ id, ...rest }) => rest);
        for (let i = 0; i < restoreRows.length; i += chunkSize) {
          await supabase.from('receive_order_items').insert(restoreRows.slice(i, i + chunkSize));
        }
      }
    } catch (restoreErr) {
      console.error('CRITICAL: Restore after failed re-import also failed:', restoreErr);
    }
    throw insertError;
  }

  // 4. Update ONLY total_items, total_ro_qty, updated_at on receive_orders (NEVER touch title/header/status)
  const newTotalItems = insertedItems.length;
  const newTotalRoQty = insertedItems.reduce((sum, it) => sum + (Number(it.ro_qty) || 0), 0);

  const { error: updErr } = await supabase
    .from('receive_orders')
    .update({
      total_items: newTotalItems,
      total_ro_qty: newTotalRoQty,
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId);

  if (updErr) throw updErr;

  return {
    orderId,
    prevTotalItems,
    prevTotalRoQty,
    totalItems: newTotalItems,
    totalRoQty: newTotalRoQty,
    items: insertedItems.map((it) => ({
      id: it.id,
      location: it.location || '',
      barcode: it.barcode,
      productName: it.product_name,
      roQty: it.ro_qty,
      received: it.received_qty,
      remark: it.remark || '',
      unit: it.unit || 'Unit',
    })),
  };
}

/**
 * Record an IMPORT or REIMPORT audit entry directly inside the existing receive_orders.notes column
 * (JSON-encoded) — ZERO extra tables, ZERO SQL migration needed, synced across all devices!
 */
export async function logReceiveOrderImportHistory(entry) {
  const orderId = entry.receiveOrderId;
  const record = {
    id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    receive_order_id: orderId || null,
    action_type: entry.actionType || 'IMPORT',
    ro_number: entry.roNumber || null,
    full_reference: entry.fullReference || null,
    store_code: entry.storeCode || null,
    delivery_date: entry.deliveryDate || null,
    file_name: entry.fileName || null,
    sheet_name: entry.sheetName || null,
    header_row_index: Number.isInteger(entry.headerRowIndex) ? entry.headerRowIndex : 0,
    raw_headers: Array.isArray(entry.rawHeaders) ? entry.rawHeaders : [],
    column_mapping: entry.columnMapping || {},
    sample_rows: Array.isArray(entry.sampleRows) ? entry.sampleRows.slice(0, 5) : [],
    total_items: Number(entry.totalItems) || 0,
    total_ro_qty: Number(entry.totalRoQty) || 0,
    prev_total_items: entry.prevTotalItems ?? null,
    prev_total_ro_qty: entry.prevTotalRoQty ?? null,
    imported_by: entry.importedBy || 'Staff',
    created_at: new Date().toISOString(),
  };

  if (!orderId) return { data: record, missingTable: false };

  try {
    const { data: orderRow, error: readErr } = await supabase
      .from('receive_orders')
      .select('id, notes')
      .eq('id', orderId)
      .maybeSingle();

    if (readErr) throw readErr;

    const { wrapper, list } = parseImportHistoryFromNotes(orderRow?.notes);
    const nextHistory = [record, ...list].slice(0, 30);
    const nextNotes = JSON.stringify({
      ...wrapper,
      import_history: nextHistory,
    });

    const { error: updErr } = await supabase
      .from('receive_orders')
      .update({ notes: nextNotes })
      .eq('id', orderId);

    if (updErr) throw updErr;
    return { data: record, missingTable: false };
  } catch (err) {
    console.error('Failed to save import history into receive_orders.notes:', err);
    return { data: record, missingTable: false, error: err };
  }
}

/**
 * Fetch IMPORT / REIMPORT audit history directly from existing receive_orders.notes column.
 */
export async function fetchReceiveOrderImportHistory({ receiveOrderId = null, limit = 150 } = {}) {
  try {
    let query = supabase
      .from('receive_orders')
      .select('id, ro_number, full_reference, store_code, delivery_date, notes, updated_at')
      .not('notes', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(200);

    if (receiveOrderId) {
      query = query.eq('id', receiveOrderId);
    }

    const { data, error } = await query;
    if (error) throw error;

    const flattened = [];
    for (const order of data || []) {
      const { list } = parseImportHistoryFromNotes(order.notes);
      for (const item of list) {
        flattened.push({
          ...item,
          receive_order_id: item.receive_order_id || order.id,
          ro_number: item.ro_number || order.ro_number,
          full_reference: item.full_reference || order.full_reference,
          store_code: item.store_code || order.store_code,
          delivery_date: item.delivery_date || order.delivery_date,
        });
      }
    }

    flattened.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    return { rows: flattened.slice(0, limit), missingTable: false };
  } catch (err) {
    console.error('Failed to fetch import history from receive_orders.notes:', err);
    return { rows: [], missingTable: false, error: err };
  }
}

