import { supabase } from './supabaseClient';
const PSN_BRANCHES = ['ໂພນສີນວນ'];
const isPSN = (branch) => branch === 'ໂພນສີນວນ';

// ໂພນສີນວນ is the single Global Master Data catalog for all branches (both warehouse & store).
// Stock tables (location_inventory, store_inventory, history, odoo_stocks, dc) remain strictly per-branch.
export const normalizeMasterBranch = () => 'ໂພນສີນວນ';

const applyBranchFilter = (query, branch) => query.eq('branch_id', branch);

/**
 * 1. Sync Sheet "DATA" -> master_data (ข้อมูลอ้างอิง)
 */
export const syncMasterDataToSupabase = async (masterDataArray, branchId) => {
    try {
        if (!branchId) throw new Error('branch_id is required for sync');

        // Always normalize to ສີວິໄລ (the global master branch)
        const branch = normalizeMasterBranch(branchId);
        console.log(`Syncing master_data → branch: ${branch} (requested: ${branchId}), ${masterDataArray.length} records`);

        // คัดกรองเอาเฉพาะ Barcode ไม่ซ้ำ
        const uniqueMap = new Map();
        masterDataArray.forEach(row => {
            const getVal = (keys) => {
                for (const k of keys) {
                    const v = row[k];
                    if (v === 0 || v === '0') return '0';
                    if (v && String(v).trim() !== '') return String(v).trim();
                }
                return '';
            };

            const barcode = String(row['Barcode No.'] || row.barcode || row.barcode_no || row.Barcode || row.BARCODE || '').trim();
            if (barcode) {
                const itemNameValue = getVal(['Product Name(LA)', 'Item Name', 'product_name_la', 'item_name', 'Product Name', 'ລາຍການ', 'ITEM NAME', 'product_name']);
                uniqueMap.set(barcode, {
                    barcode: barcode,
                    product_name_la: itemNameValue,
                    item_name: itemNameValue,
                    category_1: getVal(['category_1', 'category1', 'CATEGORIES 1', 'Category 1', 'Category-1', 'category_1_actual']),
                    category_2: getVal(['category_2', 'category2', 'CATEGORIES 2', 'Category 2', 'Category-2', 'category_2_actual']),
                    qty: Number(row.qty ?? row.Qty ?? row.QTY ?? row.Quantity ?? row.quantity ?? 0),
                    branch_id: branch
                });
            }
        });

        const finalData = Array.from(uniqueMap.values());

        // ✅ UPSERT instead of DELETE+INSERT
        // This prevents wiping the global master when uploading from any branch.
        // If barcode exists → update it. If not → insert new.
        const chunkSize = 1000;
        for (let i = 0; i < finalData.length; i += chunkSize) {
            const { error: upsertError } = await supabase
                .from('master_data')
                .upsert(finalData.slice(i, i + chunkSize), { onConflict: 'barcode,branch_id' });
            if (upsertError) throw upsertError;
        }

        return { success: true, synced: finalData.length };
    } catch (error) {
        console.error('Master Sync Error:', error);
        return { success: false, error: error.message };
    }
};


export const fetchMasterFromSupabase = async (branchId) => {
    try {
        // PSN A และ B ดึง master_data จาก A เสมอ
        const branch = normalizeMasterBranch(branchId || 'ສີວິໄລ');
        let allData = [];
        let curPage = 0;
        const pageSize = 1000; // ⚠️ Supabase default API limit is 1000. Using >1000 causes it to skip rows!
        let hasMore = true;
        const t0 = performance.now();

        while (hasMore) {
            const { data, error } = await supabase
                .from('master_data')
                // Only columns used by app
                .select('barcode, branch_id, category_1, category_2, product_name_la, item_name, qty, updated_at, updated_by')
                .eq('branch_id', branch)
                .order('barcode', { ascending: true })
                .range(curPage * pageSize, (curPage + 1) * pageSize - 1);

            if (error) throw error;

            if (data && data.length > 0) {
                allData = [...allData, ...data];
                curPage++;
            } else {
                hasMore = false;
            }

            if (curPage > 100) break;
        }

        console.log(`⏱️ fetchMaster [${branch}]: ${allData.length} rows in ${(performance.now()-t0).toFixed(0)}ms (${curPage} pages)`);
        return allData;
    } catch (error) {
        console.error('Fetch Master Error:', error);
        return null;
    }
};

/**
 * 2. Sync ผลการตรวจสอบ -> location_inventory (ข้อมูลหน้างานจริง)
 */
export const syncLocationResultsToSupabase = async (validatedResults, branchId) => {
    try {
        if (!branchId) throw new Error('branch_id is required for location sync');
        const branch = branchId;
        console.log('🚀 Starting Full Sync to location_inventory for branch:', branch, validatedResults.length, 'records');

        // ✅ NOTE: DELETE is intentionally disabled. Old data must be cleared manually via Supabase SQL.
        // await supabase.from('location_inventory').delete().eq('branch_id', branch);

        // 2. Prepare Data for ALL items (include branch_id)
        const dataToInsert = validatedResults.map(res => ({
            barcode_no: res.barcode,
            // Prefer itemName (Lao, from location sheet) over masterItemName (may be English from master_data)
            item_name: res.itemName || res.masterItemName || '',
            rack_location: res.rackLocation,
            category_1_actual: res.category1,
            category_2_actual: res.category2,
            qty: Number(res.qty || 0),
            validation_status: res.status === 'passed' ? 'ຖືກຕ້ອງ' : res.status === 'mismatch' ? 'ບໍ່ກົງກັນ' : (res.status === 'missing' || res.status === 'incomplete' ? 'ບໍ່ຄົບຖ້ວນ' : 'ປົກກະຕິ'),
            remarks: res.reason || '',
            branch_id: branch
        }));

        // 3. Batch Insert (Chunked for performance with 12k+ records)
        const chunkSize = 2000;
        for (let i = 0; i < dataToInsert.length; i += chunkSize) {
            const { error: insertError } = await supabase.from('location_inventory').insert(dataToInsert.slice(i, i + chunkSize));
            if (insertError) throw insertError;
        }

        console.log('✅ Sync Complete: All records saved for branch:', branch);

        return {
            success: true,
            synced: dataToInsert.length,
            skipped: 0
        };
    } catch (error) {
        console.error('Location Sync Error:', error);
        return { success: false, error: error.message };
    }
};

/**
 * 3. ເພີ່ມຂໍ້ມູນໃໝ່ເຂົ້າ location_inventory (Single Insert)
 */
export const addLocationRecord = async (record, branchId) => {
    try {
        if (!branchId) throw new Error('branch_id is required for addLocationRecord');
        const branch = branchId;
        const normalizedBarcode = String(record.barcode_no || '').trim();
        const normalizedRack = String(record.rack_location || '').trim().toUpperCase();

        // 🛡️ Prevent duplicate rows for the exact same (branch_id + barcode_no + rack_location)
        if (normalizedBarcode && normalizedRack) {
            const { data: existingRows, error: dupCheckErr } = await supabase
                .from('location_inventory')
                .select('id, qty, rack_location')
                .eq('branch_id', branch)
                .eq('barcode_no', normalizedBarcode)
                .ilike('rack_location', normalizedRack)
                .limit(1);

            if (!dupCheckErr && existingRows && existingRows.length > 0) {
                return {
                    success: false,
                    isDuplicate: true,
                    existingQty: existingRows[0].qty,
                    error: `ສິນຄ້າ ${normalizedBarcode} ມີຢູ່ໃນໂລເຄຊັ້ນ ${existingRows[0].rack_location} ແລ້ວ (QTY: ${existingRows[0].qty ?? 0}) — ກະລຸນາໃຊ້ປຸ່ມ "ແກ້ໄຂ" ແຖວເດີມແທນການເພີ່ມໃໝ່`
                };
            }
        }

        const { data, error } = await supabase
            .from('location_inventory')
            .insert([{
                barcode_no: normalizedBarcode,
                item_name: record.item_name,
                rack_location: normalizedRack,
                category_1_actual: record.category_1_actual,
                category_2_actual: record.category_2_actual,
                qty: Number(record.qty || 0),
                validation_status: record.validation_status || 'ປົກກະຕິ',
                remarks: record.remarks || '',
                uploaded_by: record.uploaded_by || 'Unknown',
                branch_id: branch
            }])
            .select();

        if (error) throw error;
        return { success: true, data };
    } catch (error) {
        console.error('Add Location Record Error:', error);
        return { success: false, error: error.message };
    }
};

/**
 * 4. ບັນທຶກປະຫວັດການປ່ຽນແປງ (Audit Log)
 * Updated to match actual inventory_history schema
 */
export const logInventoryHistory = async ({
    barcode, itemName, oldQty, newQty, updatedBy, reason,
    oldRack, newRack, oldCat1, newCat1, oldCat2, newCat2, branchId
}) => {
    try {
        const historyRecord = {
            barcode,
            item_name: itemName,
            old_qty: Number(oldQty || 0),
            new_qty: Number(newQty || 0),
            old_rack: oldRack || null,
            new_rack: newRack || null,
            old_category_1: oldCat1 || null,
            new_category_1: newCat1 || null,
            old_category_2: oldCat2 || null,
            new_category_2: newCat2 || null,
            change_reason: reason || '',
            details: reason || '',
            updated_by: updatedBy || 'Unknown',
            updated_at: new Date().toISOString(),
            branch_id: branchId || 'ຕະຫຼາດລາວ'
        };

        const { data, error } = await supabase
            .from('inventory_history')
            .insert([historyRecord])
            .select();

        if (error) throw error;
        return { success: true, data };
    } catch (error) {
        return { success: false, error: error.message };
    }
};

/**
 * 5. Store Inventory History Log
 */
export const logStoreInventoryHistory = async ({
    actionType, barcode, itemName,
    oldQty, newQty, oldLocation, newLocation,
    oldTag, newTag, oldMaxQty, newMaxQty,
    reason, branchId, updatedBy,
    // ✅ Timing fields for HQ Command Center tracking
    billId, processStartedAt, processTimeSeconds,
    batchStartedAt, batchEndedAt, batchTotalSeconds
}) => {
    try {
        const historyRecord = {
            action_type: actionType || 'edited',
            barcode_no: barcode,
            item_name: itemName,
            old_store_qty: Number(oldQty || 0),
            new_store_qty: Number(newQty || 0),
            old_shelf_location: oldLocation || null,
            new_shelf_location: newLocation || null,
            old_product_tag: oldTag || null,
            new_product_tag: newTag || null,
            old_max_qty: oldMaxQty ? Number(oldMaxQty) : null,
            new_max_qty: newMaxQty ? Number(newMaxQty) : null,
            change_reason: reason || '',
            branch_id: branchId || 'All Branches',
            updated_by: updatedBy || 'Unknown',
            updated_at: new Date().toISOString(),
            // ✅ Timing fields
            bill_id: billId || null,
            process_started_at: processStartedAt || null,
            process_time_seconds: processTimeSeconds != null ? Number(processTimeSeconds) : null,
            batch_started_at: batchStartedAt || null,
            batch_ended_at: batchEndedAt || null,
            batch_total_seconds: batchTotalSeconds != null ? Number(batchTotalSeconds) : null,
        };

        const { data, error } = await supabase
            .from('store_inventory_history')
            .insert([historyRecord])
            .select();

        if (error) throw error;
        return { success: true, data };
    } catch (error) {
        console.error('logStoreInventoryHistory error:', error);
        return { success: false, error: error.message };
    }
};

export const fetchLocationFromSupabase = async (branchId, lastSyncTime = null) => {
    try {
        const branch = branchId || 'ຕະຫຼາດລາວ';
        let allData = [];
        let curPage = 0;
        const pageSize = 1000; // ⚠️ Supabase default API limit is 1000. Using >1000 causes it to skip rows!
        let hasMore = true;
        const t0 = performance.now();
        const isDelta = !!lastSyncTime;

        while (hasMore) {
            let query = supabase
                .from('location_inventory')
                // Only fetch columns actually used by the app (reduces payload ~40-50%)
                .select('id, branch_id, barcode_no, item_name, rack_location, category_1_actual, category_2_actual, qty, uploaded_by, updated_at, created_at')
                .order('id', { ascending: true })
                .range(curPage * pageSize, (curPage + 1) * pageSize - 1);

            // Conditional Branch Filter
            if (branch && branch !== 'All Branches') {
                query = query.eq('branch_id', branch);
            }

            // 🚀 DELTA SYNC FILTER
            if (lastSyncTime) {
                query = query.gt('updated_at', lastSyncTime);
            }

            const { data, error } = await query;

            if (error) throw error;

            if (data && data.length > 0) {
                allData = [...allData, ...data];
                curPage++;
            } else {
                hasMore = false;
            }

            if (curPage > 100) break;
        }

        console.log(`⏱️ fetchLocation [${branch}]${isDelta ? ' DELTA' : ''}: ${allData.length} rows in ${(performance.now()-t0).toFixed(0)}ms (${curPage} pages)`);
        return allData;
    } catch (error) {
        console.error('Fetch Location Error:', error);
        return null;
    }
};

/**
 * 5. Sync Odoo Data -> odoo_stocks
 */
export const syncOdooToSupabase = async (odooDataArray, branchId) => {
    try {
        if (!branchId) throw new Error('branch_id is required for odoo sync');
        const branch = branchId;
        console.log('Syncing to odoo_stocks for branch:', branch, odooDataArray.length, 'records');

        // Clear only THIS branch's old Odoo data
        await supabase.from('odoo_stocks').delete().eq('branch_id', branch);

        const uniqueMap = new Map();

        odooDataArray.forEach((row, idx) => {
            if (idx === 0) console.log('Odoo Row 1 Keys:', Object.keys(row));

            let barcode = String(row.barcode || row['Barcode'] || row['Barcode No.'] || row['EAN13'] || row['Code'] || row['Internal Reference'] || '').trim();
            if (!barcode) return;

            let qty = 0;
            const numericKeys = ['qty', 'quantity', 'on hand', 'available', 'free to use', 'count', 'total'];

            if (row.qty !== undefined) qty = row.qty;
            else if (row['Quantity'] !== undefined) qty = row['Quantity'];
            else if (row['Odoo Qty'] !== undefined) qty = row['Odoo Qty'];
            else {
                const keyFound = Object.keys(row).find(k => {
                    const lower = k.toLowerCase();
                    return numericKeys.some(n => lower.includes(n)) && !lower.includes('cost') && !lower.includes('price');
                });
                if (keyFound) qty = row[keyFound];
            }

            if (qty === null || qty === undefined || qty === '') qty = 0;
            qty = Number(qty);
            if (isNaN(qty)) qty = 0;
            const name = row.product_name || row['Product Name'] || row.item_name || row['Name'] || '';

            if (uniqueMap.has(barcode)) {
                const existing = uniqueMap.get(barcode);
                existing.qty_odoo += qty;
            } else {
                uniqueMap.set(barcode, {
                    barcode: barcode,
                    product_name: name,
                    qty_odoo: qty,
                    branch_id: branch
                });
            }
        });

        const dataToInsert = Array.from(uniqueMap.values());

        const chunkSize = 1000;
        for (let i = 0; i < dataToInsert.length; i += chunkSize) {
            const { error } = await supabase.from('odoo_stocks').insert(dataToInsert.slice(i, i + chunkSize));
            if (error) throw error;
        }

        return { success: true, synced: dataToInsert.length };
    } catch (error) {
        console.error('Odoo Sync Error:', error);
        return { success: false, error: error.message };
    }
};

/**
 * 7. Clear Odoo Data
 */
export const clearOdooData = async (branchId) => {
    try {
        if (!branchId) throw new Error('branch_id is required for clearOdoo');
        const branch = branchId;
        const { error } = await supabase.from('odoo_stocks').delete().eq('branch_id', branch);
        if (error) throw error;
        return { success: true };
    } catch (error) {
        console.error('Clear Odoo Error:', error);
        return { success: false, error: error.message };
    }
};

/**
 * 6. Fetch Odoo Data
 */
/**
 * 6. Fetch Odoo Data
 */
export const fetchOdooFromSupabase = async (branchId) => {
    try {
        const branch = branchId || 'ຕະຫຼາດລາວ';
        let allData = [];
        let curPage = 0;
        const pageSize = 2000;
        let hasMore = true;

        while (hasMore) {
            const { data, error } = await supabase
                .from('odoo_stocks')
                .select('*')
                .eq('branch_id', branch)
                .range(curPage * pageSize, (curPage + 1) * pageSize - 1);

            if (error) throw error;

            if (data && data.length > 0) {
                allData = [...allData, ...data];
                curPage++;
            } else {
                hasMore = false;
            }
        }
        return allData;
    } catch (error) {
        console.error('Fetch Odoo Error:', error);
        return [];
    }
};
/**
 * 8. Fetch DC Stock Data
 */
export const fetchDcFromSupabase = async (branchId) => {
    try {
        const branch = branchId || 'ຕະຫຼາດລາວ';
        let allData = [];
        let curPage = 0;
        const pageSize = 2000;
        let hasMore = true;

        while (hasMore) {
            const { data, error } = await supabase
                .from('table_dc_stock')
                .select('*')
                .eq('branch_id', branch)
                .range(curPage * pageSize, (curPage + 1) * pageSize - 1);

            if (error) throw error;

            if (data && data.length > 0) {
                allData = [...allData, ...data];
                curPage++;
            } else {
                hasMore = false;
            }
        }
        return allData;
    } catch (error) {
        console.error('Fetch DC Error:', error);
        return [];
    }
};

/**
 * 9. Fetch Store Inventory Data
 */
export const fetchStoreInventoryFromSupabase = async (branchId) => {
    try {
        const branch = branchId || 'ຕະຫຼາດລາວ';
        let allData = [];
        let curPage = 0;
        const pageSize = 2000;
        let hasMore = true;

        while (hasMore) {
            const { data, error } = await supabase
                .from('store_inventory')
                .select('*')
                .eq('branch_id', branch)
                .range(curPage * pageSize, (curPage + 1) * pageSize - 1);

            if (error) throw error;

            if (data && data.length > 0) {
                allData = [...allData, ...data];
                curPage++;
            } else {
                hasMore = false;
            }
        }
        return allData;
    } catch (error) {
        console.error('Fetch Store Inventory Error:', error);
        return [];
    }
};
