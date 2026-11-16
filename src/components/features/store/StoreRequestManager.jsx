import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, CheckCircle, Clock, Package, User, Check, RefreshCw, FileSpreadsheet, ChevronDown, Undo2, Ban, Truck, MessageSquare, ArrowRight, AlertTriangle, Printer } from 'lucide-react';
import { supabase } from '../../../utils/supabaseClient';
import { useToast } from '../../ui/ToastProvider';
import ExcelJS from 'exceljs';
import { logInventoryHistory, logStoreInventoryHistory } from '../../../utils/supabaseSync';
import {
    CROSS_BRANCH_SQL_NOTICE,
    formatUserActor,
    getWarehouseBranchForRequest,
    isCrossBranchRequest,
    isMissingCrossBranchColumnError,
} from '../../../utils/crossBranchRequest';
import { printA4RequisitionDocument } from '../../../utils/crossBranchPrint';

const StoreRequestManager = ({ onClose, currentUser, initialTab = 'auto' }) => {
    const [requests, setRequests] = useState([]);
    const [groupedRequests, setGroupedRequests] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [activeTab, setActiveTab] = useState(
        initialTab === 'cross' || initialTab === 'same' ? initialTab : 'same'
    );
    const hasAutoSwitchedTabRef = useRef(initialTab !== 'auto');
    const [replyNotes, setReplyNotes] = useState({});
    const [schemaMissingWarning, setSchemaMissingWarning] = useState(false);

    // Group expansion state for History section
    const [expandedGroups, setExpandedGroups] = useState({});

    // Determine if this user can see ALL branches (HQ/Admin) or only their own
    // Matches App.jsx convention: role === 'HQ' means admin/HQ access
    const isHQOrAdmin = currentUser?.role === 'HQ';
    const managedBranch = isHQOrAdmin ? null : currentUser?.branch_id; // null = see all branches

    // Date Filter State (Default to today)
    const today = new Date().toISOString().split('T')[0];
    const [startDate, setStartDate] = useState(today);
    const [endDate, setEndDate] = useState(today);

    // Export Dropdown State
    const [showExportMenu, setShowExportMenu] = useState(false);
    const exportMenuRef = useRef(null);

    const toast = useToast();

    // Close export menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
                setShowExportMenu(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        fetchRequests();

        // Subscribe to real-time changes
        const subscription = supabase
            .channel('store_request_manager')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'store_requests' }, () => {
                fetchRequests();
            })
            .subscribe();

        return () => {
            subscription.unsubscribe();
        };
    }, []); // Only run on mount, manual refetch for date changes

    // 🆕 Helper to Group Requests
    const groupRequests = (data) => {
        const groups = {};

        data.forEach(req => {
            // Use batch_id if available, otherwise fallback to ID (single item group)
            const groupId = req.batch_id || `legacy_${req.id}`;

            if (!groups[groupId]) {
                const isCross = isCrossBranchRequest(req);
                groups[groupId] = {
                    batch_id: groupId,
                    created_at: req.created_at,
                    updated_at: req.updated_at,
                    request_by: req.request_by,
                    accepted_by: req.accepted_by || null,
                    branch_id: req.branch_id,
                    target_branch_id: req.target_branch_id || null,
                    warehouse_branch: getWarehouseBranchForRequest(req),
                    request_type: req.request_type || (isCross ? 'cross_branch' : 'same_branch'),
                    is_cross_branch: isCross,
                    request_note: req.request_note || '',
                    reply_note: req.reply_note || '',
                    status: req.status,
                    items: []
                };
            }
            groups[groupId].items.push(req);
            if (!groups[groupId].request_note && req.request_note) groups[groupId].request_note = req.request_note;
            if (!groups[groupId].reply_note && req.reply_note) groups[groupId].reply_note = req.reply_note;
        });

        // Convert to array and sort by date descending
        return Object.values(groups).sort((a, b) =>
            new Date(b.created_at) - new Date(a.created_at)
        );
    };

    const fetchRequests = async () => {
        setIsLoading(true);
        try {
            const buildBaseQuery = (includeTargetBranch) => {
                let query = supabase
                    .from('store_requests')
                    .select('*')
                    .order('created_at', { ascending: false });

                // 🔐 Non-HQ staff see their own branch's requests + cross-branch requests targeting their branch
                if (managedBranch) {
                    if (includeTargetBranch) {
                        query = query.or(`branch_id.eq.${managedBranch},target_branch_id.eq.${managedBranch}`);
                    } else {
                        query = query.eq('branch_id', managedBranch);
                    }
                }

                // Apply Date Filter if selected
                if (startDate && endDate) {
                    query = query
                        .gte('created_at', `${startDate}T00:00:00`)
                        .lte('created_at', `${endDate}T23:59:59`);
                } else {
                    query = query.limit(200);
                }
                return query;
            };

            let { data, error } = await buildBaseQuery(true);
            if (error && isMissingCrossBranchColumnError(error)) {
                setSchemaMissingWarning(true);
                const fallbackRes = await buildBaseQuery(false);
                data = fallbackRes.data;
                error = fallbackRes.error;
            } else if (!error) {
                setSchemaMissingWarning(false);
            }

            if (error) throw error;

            // Batch fetch inventory data grouped by supplier warehouse branch (target_branch_id || branch_id)
            const barcodesByWarehouse = new Map();
            (data || []).forEach((request) => {
                const whBranch = getWarehouseBranchForRequest(request) || '__ANY__';
                const bc = String(request.barcode || '').trim();
                if (!bc) return;
                if (!barcodesByWarehouse.has(whBranch)) barcodesByWarehouse.set(whBranch, new Set());
                barcodesByWarehouse.get(whBranch).add(bc);
            });

            const inventoryLookup = new Map(); // key: `${whBranch}::${barcode}` -> row[]
            for (const [whBranch, bcSet] of barcodesByWarehouse.entries()) {
                const bcList = Array.from(bcSet);
                for (let i = 0; i < bcList.length; i += 200) {
                    const chunk = bcList.slice(i, i + 200);
                    let invQuery = supabase
                        .from('location_inventory')
                        .select('qty, rack_location, branch_id, barcode_no')
                        .in('barcode_no', chunk);

                    if (whBranch !== '__ANY__') {
                        invQuery = invQuery.eq('branch_id', whBranch);
                    }

                    const { data: invRows } = await invQuery;
                    (invRows || []).forEach((row) => {
                        const key = `${whBranch}::${String(row.barcode_no || '').trim()}`;
                        if (!inventoryLookup.has(key)) inventoryLookup.set(key, []);
                        inventoryLookup.get(key).push(row);
                    });
                }
            }

            const requestsWithInventory = (data || []).map((request) => {
                const whBranch = getWarehouseBranchForRequest(request) || '__ANY__';
                const bc = String(request.barcode || '').trim();
                const inventoryData = inventoryLookup.get(`${whBranch}::${bc}`) || [];
                const totalQty = inventoryData.reduce((sum, row) => sum + (row.qty || 0), 0);
                const activeRacks = inventoryData
                    .filter((row) => (row.qty || 0) > 0)
                    .map((row) => row.rack_location)
                    .filter(Boolean);
                const rackDisplay = activeRacks.length > 0
                    ? activeRacks.join(', ')
                    : (inventoryData?.[0]?.rack_location || 'N/A');

                return {
                    ...request,
                    warehouse_branch: getWarehouseBranchForRequest(request),
                    available_qty: totalQty,
                    rack_location: rackDisplay,
                    rack_details: inventoryData.map((r) => ({ rack: r.rack_location || 'N/A', qty: r.qty || 0 }))
                };
            });

            const nextGrouped = groupRequests(requestsWithInventory);
            setRequests(requestsWithInventory);
            setGroupedRequests(nextGrouped);

            if (!hasAutoSwitchedTabRef.current) {
                hasAutoSwitchedTabRef.current = true;
                const hasPendingCross = nextGrouped.some((g) => g.is_cross_branch && g.items.some((i) => i.status === 'pending'));
                const hasPendingSame = nextGrouped.some((g) => !g.is_cross_branch && g.items.some((i) => i.status === 'pending'));
                if (hasPendingCross && !hasPendingSame) {
                    setActiveTab('cross');
                }
            }
        } catch (err) {
            console.error('Error fetching:', err);
            toast.error('Failed to load requests');
        } finally {
            setIsLoading(false);
        }
    };

    const canFulfillGroupOrItem = (itemOrGroup) => {
        if (!isCrossBranchRequest(itemOrGroup)) return true;
        if (isHQOrAdmin) return true;
        const target = itemOrGroup?.target_branch_id;
        return Boolean(target && currentUser?.branch_id === target);
    };

    const handleAccept = async (item) => {
        const { id, product_name: productName, barcode, qty } = item;
        const warehouseBranch = getWarehouseBranchForRequest(item);
        const isCross = isCrossBranchRequest(item);
        if (!canFulfillGroupOrItem(item)) {
            toast.warning(`ສະເພາະສາຂາ ${item.target_branch_id || warehouseBranch} ຫຼື HQ ເທົ່ານັ້ນທີ່ອະນຸມັດຄຳຂໍນີ້ໄດ້`);
            return;
        }
        if (!window.confirm(`ຢືນຢັນການອະນຸມັດ & ຫັກສາງ (${warehouseBranch || '-'}) ${productName} ຈຳນວນ ${qty}?`)) return;

        try {
            let invQuery = supabase
                .from('location_inventory')
                .select('id, qty, rack_location, item_name')
                .eq('barcode_no', barcode)
                .order('qty', { ascending: false });

            if (warehouseBranch) {
                invQuery = invQuery.eq('branch_id', warehouseBranch);
            }

            const { data: invRows, error: invErr } = await invQuery.limit(1);

            if (invErr) throw invErr;
            if (!invRows || invRows.length === 0) throw new Error(`ບໍ່ພົບຂໍ້ມູນສິນຄ້າໃນສາງ ${warehouseBranch || ''} (ອາດຈະຜິດສາຂາ)`);

            const inv = invRows[0];
            const oldQty = inv.qty || 0;
            const newQty = oldQty - qty;

            const { error: invUpdateErr } = await supabase
                .from('location_inventory')
                .update({ qty: newQty })
                .eq('id', inv.id);

            if (invUpdateErr) throw invUpdateErr;

            const acceptedBy = formatUserActor(currentUser, 'Admin');
            const batchKey = item.batch_id || `legacy_${item.id}`;
            const replyNote = String(replyNotes[batchKey] || '').trim();

            const updatePayload = {
                status: 'accepted',
                accepted_by: acceptedBy,
                updated_at: new Date().toISOString()
            };
            if (isCross && replyNote) {
                updatePayload.reply_note = replyNote;
            }

            const { error } = await supabase
                .from('store_requests')
                .update(updatePayload)
                .eq('id', id);

            if (error) throw error;

            if (isCross) {
                await logInventoryHistory({
                    barcode,
                    itemName: productName || inv.item_name || barcode,
                    oldQty,
                    newQty,
                    oldRack: inv.rack_location || null,
                    newRack: inv.rack_location || null,
                    branchId: warehouseBranch,
                    updatedBy: acceptedBy,
                    reason: `ໂອນຂ້າມສາຂາໄປ ${item.branch_id} (${batchKey})${replyNote ? ` · ${replyNote}` : ''}`,
                });
            }

            toast.success(`✅ ອະນຸມັດ & ຫັກສາງ ${warehouseBranch || ''} ${productName} ແລ້ວ (Rack: ${inv.rack_location || '-'})`);
            fetchRequests();
        } catch (err) {
            toast.error('ເກີດຂໍ້ຜິດພາດ: ' + err.message);
        }
    };

    const handleAcceptBatch = async (batchId, items, groupMeta = null) => {
        const pendingItems = items.filter(item => item.status === 'pending');
        if (pendingItems.length === 0) return;

        const isCross = isCrossBranchRequest(groupMeta || pendingItems[0]);
        const warehouseBranch = getWarehouseBranchForRequest(groupMeta || pendingItems[0]);

        if (!canFulfillGroupOrItem(groupMeta || pendingItems[0])) {
            toast.warning(`ສະເພາະສາຂາ ${warehouseBranch} ຫຼື HQ ເທົ່ານັ້ນທີ່ອະນຸມັດຄຳຂໍນີ້ໄດ້`);
            return;
        }

        const confirmText = isCross
            ? `ຢືນຢັນອະນຸມັດໂອນຂ້າມສາຂາ ${pendingItems.length} ລາຍການ ໄປ "${pendingItems[0]?.branch_id}"? (ຈະຫັກສະຕັອກສາງ ${warehouseBranch} ທັນທີ)`
            : `ຢືນຢັນການຮັບທັງໝົດ ${pendingItems.length} ລາຍການ? (ຈະສັ່ງຫັກສາງຈິງ)`;
        if (!window.confirm(confirmText)) return;

        try {
            setIsLoading(true);

            const batchStartedAt = new Date().toISOString();
            const batchStartMs = Date.now();
            const historyLogs = [];

            for (const item of pendingItems) {
                const skuStartedAt = new Date().toISOString();
                const skuStartMs = Date.now();
                const itemWhBranch = getWarehouseBranchForRequest(item);

                let invQuery = supabase
                    .from('location_inventory')
                    .select('id, qty, item_name, rack_location')
                    .eq('barcode_no', item.barcode)
                    .order('qty', { ascending: false });

                if (itemWhBranch) {
                    invQuery = invQuery.eq('branch_id', itemWhBranch);
                }

                const { data: invRows } = await invQuery.limit(1);

                let oldQty = 0;
                let newQty = 0;
                let rackLoc = null;

                if (invRows && invRows.length > 0) {
                    const inv = invRows[0];
                    oldQty = inv.qty || 0;
                    newQty = oldQty - item.qty;
                    rackLoc = inv.rack_location || null;
                    await supabase
                        .from('location_inventory')
                        .update({ qty: newQty })
                        .eq('id', inv.id);
                }

                const skuElapsedSecs = Math.round((Date.now() - skuStartMs) / 1000);

                historyLogs.push({
                    item,
                    itemWhBranch,
                    oldQty,
                    newQty,
                    rackLoc,
                    skuStartedAt,
                    skuElapsedSecs,
                });
            }

            const batchEndedAt = new Date().toISOString();
            const batchTotalSecs = Math.round((Date.now() - batchStartMs) / 1000);

            const itemIdsToUpdate = pendingItems.map(item => item.id);
            const acceptedBy = formatUserActor(currentUser, 'Admin');
            const replyNote = String(replyNotes[batchId] || '').trim();

            const updatePayload = {
                status: 'accepted',
                accepted_by: acceptedBy,
                updated_at: new Date().toISOString()
            };
            if (isCross && replyNote) {
                updatePayload.reply_note = replyNote;
            }

            const { error } = await supabase
                .from('store_requests')
                .update(updatePayload)
                .in('id', itemIdsToUpdate);

            if (error) throw error;

            if (isCross) {
                // Record warehouse outbound transfer under supplier branch (ສີວິໄລ)
                await Promise.all(historyLogs.map(({ item, itemWhBranch, oldQty, newQty, rackLoc }) =>
                    logInventoryHistory({
                        barcode: item.barcode,
                        itemName: item.product_name || item.item_name || item.barcode,
                        oldQty,
                        newQty,
                        oldRack: rackLoc,
                        newRack: rackLoc,
                        branchId: itemWhBranch,
                        updatedBy: acceptedBy,
                        reason: `ໂອນຂ້າມສາຂາໄປ ${item.branch_id} (${batchId})${replyNote ? ` · ${replyNote}` : ''}`,
                    })
                ));
            } else {
                await Promise.all(historyLogs.map(({ item, oldQty, newQty, skuStartedAt, skuElapsedSecs }) =>
                    logStoreInventoryHistory({
                        actionType: 'received',
                        barcode: item.barcode,
                        itemName: item.product_name || item.item_name || item.barcode,
                        oldQty,
                        newQty,
                        reason: `ຮັບຈາກ Request (${batchId})`,
                        branchId: item.branch_id,
                        updatedBy: acceptedBy,
                        billId: batchId,
                        processStartedAt: skuStartedAt,
                        processTimeSeconds: skuElapsedSecs,
                        batchStartedAt,
                        batchEndedAt,
                        batchTotalSeconds: batchTotalSecs,
                    })
                ));
            }

            toast.success(
                isCross
                    ? `🚚 ອະນຸມັດໂອນຂ້າມສາຂາ ${pendingItems.length} ລາຍການ + ຫັກສາງ ${warehouseBranch} ແລະ ແຈ້ງ ${pendingItems[0]?.branch_id} ແລ້ວ`
                    : `✅ ຮັບຊາບ ແລະ ຫັກສາງ ${pendingItems.length} ລາຍການແລ້ວ`
            );
            setReplyNotes((prev) => {
                const next = { ...prev };
                delete next[batchId];
                return next;
            });
            fetchRequests();
        } catch (err) {
            toast.error('Error: ' + err.message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleCancelAccept = async (group) => {
        if (!canFulfillGroupOrItem(group)) {
            toast.warning(`ສະເພາະສາຂາ ${group.warehouse_branch} ຫຼື HQ ເທົ່ານັ້ນທີ່ຍົກເລີກໄດ້`);
            return;
        }
        if (group.items.some(i => Boolean(i.store_confirmed_at))) {
            toast.error('❌ ສາຂາປາຍທາງກົດຢືນຢັນຮັບສິນຄ້າເຂົ້າສະຕັອກແລ້ວ ບໍ່ສາມາດຍົກເລີກໄດ້');
            return;
        }
        if (!window.confirm(`ຕ້ອງການຍົກເລີກການຮັບບິນນີ້? (ຈະເພີ່ມສິນຄ້າກັບຄືນເຂົ້າສາງ ${group.warehouse_branch || ''})`)) return;

        try {
            setIsLoading(true);

            // 1. Restore Inventory to supplier warehouse branch
            for (const item of group.items) {
                const warehouseBranch = getWarehouseBranchForRequest(item);
                let invQuery = supabase
                    .from('location_inventory')
                    .select('id, qty, rack_location')
                    .eq('barcode_no', item.barcode)
                    .order('qty', { ascending: false });

                if (warehouseBranch) {
                    invQuery = invQuery.eq('branch_id', warehouseBranch);
                }

                const { data: invRows } = await invQuery.limit(1);

                if (invRows && invRows.length > 0) {
                    const inv = invRows[0];
                    await supabase
                        .from('location_inventory')
                        .update({ qty: (inv.qty || 0) + item.qty })
                        .eq('id', inv.id);
                }
            }

            // 2. Set status back to pending
            const itemIds = group.items.map(i => i.id);
            const { error } = await supabase
                .from('store_requests')
                .update({
                    status: 'pending',
                    accepted_by: null,
                    updated_at: new Date().toISOString()
                })
                .in('id', itemIds);

            if (error) throw error;
            toast.success('🔄 ຍົກເລີກການຮັບ ແລະ ຄືນສາງສຳເລັດ');
            fetchRequests();
        } catch (err) {
            toast.error('Error canceling: ' + err.message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleRejectBatch = async (batchId, items, groupMeta = null) => {
        const pendingItems = items.filter(item => item.status === 'pending');
        if (pendingItems.length === 0) return;
        const isCross = isCrossBranchRequest(groupMeta || pendingItems[0]);

        if (!canFulfillGroupOrItem(groupMeta || pendingItems[0])) {
            toast.warning('ບໍ່ມີສິດປະຕິເສດຄຳຂໍຂອງສາຂາອື່ນ');
            return;
        }

        if (!window.confirm(`ຢືນຢັນການປະຕິເສດ ${pendingItems.length} ລາຍການ?`)) return;

        try {
            setIsLoading(true);
            const itemIds = pendingItems.map(i => i.id);
            const replyNote = String(replyNotes[batchId] || '').trim();
            const updatePayload = {
                status: 'rejected',
                accepted_by: formatUserActor(currentUser, 'Admin'),
                updated_at: new Date().toISOString()
            };
            if (isCross && replyNote) {
                updatePayload.reply_note = replyNote;
            }

            const { error } = await supabase
                .from('store_requests')
                .update(updatePayload)
                .in('id', itemIds);

            if (error) throw error;
            toast.error(`❌ ປະຕິເສດ ${pendingItems.length} ລາຍການແລ້ວ`);
            fetchRequests();
        } catch (err) {
            toast.error('Error rejecting: ' + err.message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleReject = async (item) => {
        const { id, product_name: productName } = item;
        if (!canFulfillGroupOrItem(item)) {
            toast.warning('ບໍ່ມີສິດປະຕິເສດຄຳຂໍນີ້');
            return;
        }
        if (!window.confirm(`ຢືນຢັນການປະຕິເສດ ${productName}?`)) return;

        try {
            const batchKey = item.batch_id || `legacy_${item.id}`;
            const replyNote = String(replyNotes[batchKey] || '').trim();
            const updatePayload = {
                status: 'rejected',
                accepted_by: formatUserActor(currentUser, 'Admin'),
                updated_at: new Date().toISOString()
            };
            if (isCrossBranchRequest(item) && replyNote) {
                updatePayload.reply_note = replyNote;
            }

            const { error } = await supabase
                .from('store_requests')
                .update(updatePayload)
                .eq('id', id);

            if (error) throw error;
            toast.error(`❌ ປະຕິເສດ ${productName} ແລ້ວ`);
            fetchRequests();
        } catch (err) {
            toast.error('Error rejecting: ' + err.message);
        }
    };

    const handleExport = async (type = 'current') => {
        try {
            toast.info('Generating Excel...');
            setShowExportMenu(false);

            let dataToExport = [];
            let fileName = '';

            // 1. Fetch Data based on Template Type
            if (type === 'current') {
                dataToExport = [...requests];
                fileName = `Store_Requests_${startDate}_to_${endDate}`;
            } else if (type === 'all') {
                const { data, error } = await supabase
                    .from('store_requests')
                    .select('*')
                    .order('created_at', { ascending: false });
                if (error) throw error;
                dataToExport = data || [];
                fileName = `Store_Requests_All_History`;
            } else if (type === 'pending') {
                const { data, error } = await supabase
                    .from('store_requests')
                    .select('*')
                    .eq('status', 'pending')
                    .order('created_at', { ascending: false });
                if (error) throw error;
                dataToExport = data || [];
                fileName = `Store_Requests_Pending_Only`;
            }

            if (dataToExport.length === 0) {
                toast.info('No data to export for this selection');
                return;
            }

            // 2. Create Workbook using ExcelJS
            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Store Requests');

            // 3. Define Columns
            worksheet.columns = [
                { header: 'ID', key: 'id', width: 10 },
                { header: 'Type', key: 'request_type', width: 14 },
                { header: 'From Branch', key: 'branch_id', width: 16 },
                { header: 'Target Warehouse', key: 'target_branch_id', width: 18 },
                { header: 'Product Name', key: 'product_name', width: 40 },
                { header: 'Barcode', key: 'barcode', width: 15 },
                { header: 'Qty', key: 'qty', width: 10 },
                { header: 'Status', key: 'status', width: 15 },
                { header: 'Request By', key: 'request_by', width: 20 },
                { header: 'Accepted By', key: 'accepted_by', width: 20 },
                { header: 'Message Note', key: 'request_note', width: 28 },
                { header: 'Reply Note', key: 'reply_note', width: 28 },
                { header: 'Request Time', key: 'request_time', width: 20 },
                { header: 'Action Time', key: 'action_time', width: 20 }
            ];

            // 4. Style Header
            worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            worksheet.getRow(1).fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FF2563EB' } // Blue header
            };

            // 5. Add Rows and Apply Styles
            // Sort data to ensure batches are together
            dataToExport.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

            let currentBatch = null;
            let isAlternateColor = false;

            dataToExport.forEach(req => {
                const reqBatch = req.batch_id || new Date(req.created_at).getTime();
                if (currentBatch !== reqBatch) {
                    currentBatch = reqBatch;
                    isAlternateColor = !isAlternateColor;
                }

                const requestDate = new Date(req.created_at);
                const actionDate = req.updated_at ? new Date(req.updated_at) : null;

                const row = worksheet.addRow({
                    id: req.id,
                    request_type: isCrossBranchRequest(req) ? 'CROSS_BRANCH' : 'SAME_BRANCH',
                    branch_id: req.branch_id || '-',
                    target_branch_id: getWarehouseBranchForRequest(req) || '-',
                    product_name: req.product_name,
                    barcode: req.barcode,
                    qty: req.qty,
                    status: req.status.toUpperCase(),
                    request_by: req.request_by,
                    accepted_by: req.accepted_by || '-',
                    request_note: req.request_note || '-',
                    reply_note: req.reply_note || '-',
                    request_time: requestDate.toLocaleString('en-GB'),
                    action_time: actionDate ? actionDate.toLocaleString('en-GB') : '-'
                });

                // Apply borders and alternating colors for all cells FIRST
                row.eachCell((cell, colNumber) => {
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: isAlternateColor ? { argb: 'FFDBEAFE' } : { argb: 'FFDCFCE7' } // Light Blue vs Light Green
                    };
                    cell.border = {
                        top: { style: 'thin', color: { argb: 'FF9CA3AF' } },
                        left: { style: 'thin', color: { argb: 'FF9CA3AF' } },
                        bottom: { style: 'thin', color: { argb: 'FF9CA3AF' } },
                        right: { style: 'thin', color: { argb: 'FF9CA3AF' } }
                    };
                });

                // Override Color coding specifically for status column
                const statusCell = row.getCell('status');
                if (req.status === 'accepted') {
                    statusCell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFDCFCE7' } // Light Green
                    };
                    statusCell.font = { color: { argb: 'FF166534' }, bold: true }; // Dark Green Text
                } else if (req.status === 'pending') {
                    statusCell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFFFEDD5' } // Orange-ish
                    };
                    statusCell.font = { color: { argb: 'FF9A3412' }, bold: true }; // Dark Orange Text
                }

                row.getCell('qty').alignment = { horizontal: 'center' };
            });

            // 6. Download File
            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = window.URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `${fileName}.xlsx`;
            anchor.click();
            window.URL.revokeObjectURL(url);

            toast.success('Download Excel สำเร็จ! (พร้อมสี)');

        } catch (err) {
            console.error(err);
            toast.error('Export Error: ' + err.message);
        }
    };

    const handlePrintGroup = async (group) => {
        try {
            const firstAcceptedBy = (group.items || []).find((i) => i.accepted_by)?.accepted_by || '';
            const liveReplyNote = replyNotes[group.batch_id] || group.reply_note || '';
            await printA4RequisitionDocument({
                title: group.is_cross_branch ? 'ໃບຈັດສິນຄ້າ ແລະ ສົ່ງມອບຂ້າມສາຂາ' : 'ໃບຂໍເບີກສິນຄ້າ (Picking Slip)',
                batchId: group.batch_id,
                createdAt: group.created_at,
                sourceBranch: group.branch_id,
                targetBranch: group.warehouse_branch,
                isCrossBranch: group.is_cross_branch,
                requestBy: group.request_by,
                acceptedBy: firstAcceptedBy,
                requestNote: group.request_note,
                replyNote: liveReplyNote,
                items: group.items || [],
                printedBy: formatUserActor(currentUser, 'Warehouse Staff'),
            });
        } catch (err) {
            toast.error('ບໍ່ສາມາດພິມເອກະສານໄດ້: ' + err.message);
        }
    };

    const sameBranchGroups = useMemo(
        () => groupedRequests.filter((g) => !g.is_cross_branch),
        [groupedRequests]
    );
    const crossBranchGroups = useMemo(
        () => groupedRequests.filter((g) => g.is_cross_branch),
        [groupedRequests]
    );
    const samePendingCount = useMemo(
        () => sameBranchGroups.filter((g) => g.items.some((i) => i.status === 'pending')).length,
        [sameBranchGroups]
    );
    const crossPendingCount = useMemo(
        () => crossBranchGroups.filter((g) => g.items.some((i) => i.status === 'pending')).length,
        [crossBranchGroups]
    );

    const tabGroups = activeTab === 'cross' ? crossBranchGroups : sameBranchGroups;
    const activeTabGroups = tabGroups.filter((g) => g.items.some((i) => i.status === 'pending'));
    const historyTabGroups = tabGroups.filter((g) => !g.items.some((i) => i.status === 'pending')).slice(0, 15);

    return (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-slate-50 dark:bg-slate-900 w-full max-w-5xl h-[90vh] rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col relative">

                {/* Header Section */}
                <div className="px-6 sm:px-8 py-5 bg-white dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between z-10 sticky top-0">
                    <div>
                        <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-white tracking-tight">Store Request Manager</h2>
                        <p className="text-xs sm:text-sm font-bold text-slate-400 uppercase tracking-widest">ຈັດການຄຳຂໍເບີກສິນຄ້າ (ພາຍໃນ &amp; ຂ້າມສາຂາ)</p>
                        {/* Branch scope indicator */}
                        <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                            {isHQOrAdmin
                                ? <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300 uppercase tracking-widest">🌐 ທຸກສາຂາ (HQ)</span>
                                : <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 uppercase tracking-widest">📍 {managedBranch}</span>
                            }
                            {schemaMissingWarning && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-300 border border-rose-200 dark:border-rose-700">
                                    <AlertTriangle size={11} />
                                    {CROSS_BRANCH_SQL_NOTICE}
                                </span>
                            )}
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-slate-100 dark:bg-slate-700 hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-900/30 transition-all flex items-center justify-center shrink-0"
                    >
                        <X size={24} />
                    </button>
                </div>

                {/* Mode Tabs + Filter Bar */}
                <div className="px-6 sm:px-8 py-3.5 bg-white/70 dark:bg-slate-800/70 backdrop-blur-sm z-[5] border-b border-slate-100 dark:border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                        <button
                            onClick={() => setActiveTab('same')}
                            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-black transition-all ${activeTab === 'same'
                                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-md'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                        >
                            <Package size={15} />
                            <span>ຄຳຂໍໜ້າຮ້ານ (ພາຍໃນສາຂາ)</span>
                            {samePendingCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                                    {samePendingCount}
                                </span>
                            )}
                        </button>

                        <button
                            onClick={() => setActiveTab('cross')}
                            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs sm:text-sm font-black transition-all ${activeTab === 'cross'
                                    ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-md shadow-sky-500/25'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                        >
                            <Truck size={15} />
                            <span>ຄຳຂໍໂອນຂ້າມສາຂາ</span>
                            {crossPendingCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[10px] font-black animate-pulse">
                                    {crossPendingCount} ໃໝ່
                                </span>
                            )}
                        </button>
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-3 flex-wrap">
                        <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl">
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="bg-white dark:bg-slate-900 border-none rounded-xl px-3 py-1.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-0"
                            />
                            <span className="text-slate-400 font-bold">-</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="bg-white dark:bg-slate-900 border-none rounded-xl px-3 py-1.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-0"
                            />
                            <button
                                onClick={fetchRequests}
                                className="p-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-lg shadow-blue-500/30 transition-all"
                            >
                                <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
                            </button>
                        </div>

                        {/* Export Dropdown */}
                        <div className="relative" ref={exportMenuRef}>
                            <button
                                onClick={() => setShowExportMenu(!showExportMenu)}
                                className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold shadow-lg shadow-emerald-500/20 active:scale-95 transition-all text-xs sm:text-sm"
                            >
                                <FileSpreadsheet size={16} />
                                <span>Export (Excel)</span>
                                <ChevronDown size={14} />
                            </button>

                            {showExportMenu && (
                                <div className="absolute right-0 top-full mt-2 w-64 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-100 dark:border-slate-700 overflow-hidden z-[110] animate-scale-in">
                                    <div className="p-2">
                                        <div className="px-3 py-2 text-xs font-bold text-slate-400 uppercase tracking-widest">ເລືອກຮູບແບບ (Template)</div>
                                        <button
                                            onClick={() => handleExport('current')}
                                            className="w-full text-left px-3 py-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700/50 text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors mb-1"
                                        >
                                            📅 ລາຍການທີ່ເລືອກ (ຕາມວັນທີ)
                                        </button>
                                        <button
                                            onClick={() => handleExport('all')}
                                            className="w-full text-left px-3 py-3 rounded-xl hover:bg-blue-50 dark:hover:bg-blue-900/20 text-blue-700 dark:text-blue-300 text-sm font-medium transition-colors mb-1"
                                        >
                                            🗂️ ປະຫວັດທັງໝົດ
                                        </button>
                                        <button
                                            onClick={() => handleExport('pending')}
                                            className="w-full text-left px-3 py-3 rounded-xl hover:bg-orange-50 dark:hover:bg-orange-900/20 text-orange-700 dark:text-orange-300 text-sm font-medium transition-colors"
                                        >
                                            ⏳ ລາຍການຄ້າງ (Pending)
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-50 dark:bg-slate-900 space-y-6">
                    {/* Active Requests (Pending) */}
                    <div>
                        <div className="flex items-center gap-3 mb-6">
                            <div className={`w-2 h-2 rounded-full animate-pulse ${activeTab === 'cross' ? 'bg-sky-500' : 'bg-rose-500'}`}></div>
                            <h3 className="text-lg font-black text-slate-800 dark:text-white uppercase tracking-wider">
                                {activeTab === 'cross'
                                    ? `ຄຳຂໍໂອນຂ້າມສາຂາທີ່ລໍຖ້າດຳເນີນການ (${activeTabGroups.length})`
                                    : `ລໍຖ້າການຢືນຢັນ (${activeTabGroups.length})`}
                            </h3>
                        </div>

                        {activeTabGroups.length === 0 ? (
                            <div className="p-12 rounded-[2rem] border-2 border-dashed border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center text-slate-300 gap-4 mb-8">
                                <CheckCircle size={48} />
                                <span className="font-medium">
                                    {activeTab === 'cross'
                                        ? 'ບໍ່ມີຄຳຂໍຂ້າມສາຂາຄ້າງ (All clear!)'
                                        : 'ບໍ່ມີລາຍການຄ້າງ (All clear!)'}
                                </span>
                            </div>
                        ) : (
                            <div className="grid gap-6">
                                {activeTabGroups.map((group) => {
                                    const pendingCount = group.items.filter(i => i.status === 'pending').length;
                                    const canFulfill = canFulfillGroupOrItem(group);
                                    return (
                                        <div
                                            key={group.batch_id}
                                            className={`bg-white dark:bg-slate-800 rounded-[2rem] shadow-lg border overflow-hidden ring-2 ${group.is_cross_branch
                                                    ? 'border-sky-200 dark:border-sky-800 ring-sky-500/15'
                                                    : 'border-slate-100 dark:border-slate-700 ring-blue-500/10'
                                                }`}
                                        >
                                            {/* Batch Header */}
                                            <div className="bg-white dark:bg-slate-800 p-5 sm:p-6 border-b border-slate-100 dark:border-slate-700 space-y-4">
                                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                                    <div className="flex items-center gap-4">
                                                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-lg shrink-0 ${group.is_cross_branch
                                                                ? 'bg-gradient-to-br from-sky-500 to-blue-600 shadow-sky-500/30'
                                                                : 'bg-gradient-to-br from-indigo-500 to-purple-600 shadow-indigo-500/30'
                                                            }`}>
                                                            {group.is_cross_branch ? <Truck size={24} /> : <User size={24} />}
                                                        </div>
                                                        <div>
                                                            <h3 className="text-base sm:text-lg font-black text-slate-800 dark:text-white flex items-center gap-2 flex-wrap">
                                                                <span>{group.request_by || 'Unknown User'}</span>
                                                                {group.is_cross_branch ? (
                                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300 font-black">
                                                                        <span>{group.branch_id}</span>
                                                                        <ArrowRight size={11} />
                                                                        <span>ສາງ {group.warehouse_branch}</span>
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-2 py-0.5 rounded text-[10px] bg-rose-100 text-rose-600 uppercase tracking-widest font-bold">New Order</span>
                                                                )}
                                                            </h3>
                                                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 flex-wrap mt-1">
                                                                <Clock size={12} />
                                                                {new Date(group.created_at).toLocaleString('en-GB')}
                                                                <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                                                                {group.items.length} ລາຍການ (ທັງໝົດ: {group.items.reduce((sum, i) => sum + (i.qty || 0), 0)})
                                                                {group.is_cross_branch && (
                                                                    <>
                                                                        <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                                                                        <span className="font-mono text-sky-600 dark:text-sky-400">{group.batch_id}</span>
                                                                    </>
                                                                )}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2.5 flex-wrap">
                                                        <button
                                                            type="button"
                                                            onClick={() => handlePrintGroup(group)}
                                                            className="flex items-center gap-1.5 px-4 py-2.5 rounded-full border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-900 hover:text-white hover:border-slate-900 dark:hover:bg-white dark:hover:text-slate-900 font-bold text-xs sm:text-sm transition-all active:scale-95"
                                                            title="ພິມໃບຈັດສິນຄ້າ A4 (ຂາວ-ດຳ)"
                                                        >
                                                            <Printer size={15} />
                                                            <span>ພິມ A4</span>
                                                        </button>

                                                        {canFulfill ? (
                                                            <>
                                                                {/* REJECT ALL */}
                                                                <button
                                                                    onClick={() => handleRejectBatch(group.batch_id, group.items, group)}
                                                                    className="group/btn flex items-center gap-2 px-5 py-2.5 rounded-full border-2 border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-500 dark:text-rose-400 font-bold text-sm hover:bg-rose-500 hover:text-white hover:border-rose-500 dark:hover:bg-rose-600 dark:hover:border-rose-600 transition-all duration-200 active:scale-95 shadow-sm"
                                                                    title="Reject All"
                                                                >
                                                                    <Ban size={16} className="transition-transform group-hover/btn:rotate-12 duration-200" />
                                                                    <span>ປະຕິເສດ</span>
                                                                </button>

                                                                {/* ACCEPT ALL */}
                                                                <button
                                                                    onClick={() => handleAcceptBatch(group.batch_id, group.items, group)}
                                                                    className="group/btn flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white font-bold text-sm shadow-lg shadow-emerald-500/30 hover:shadow-emerald-500/50 transition-all duration-200 active:scale-95"
                                                                >
                                                                    <CheckCircle size={16} className="transition-transform group-hover/btn:scale-110 duration-200" />
                                                                    <span>{group.is_cross_branch ? `ອະນຸມັດ & ຫັກສາງ (${pendingCount})` : `ຮັບ (${pendingCount})`}</span>
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <span className="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 text-xs font-black text-amber-700 dark:text-amber-300">
                                                                📤 ລໍຖ້າສາງ {group.warehouse_branch} ອະນຸມັດ
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Cross-Branch Message + Reply Box */}
                                                {group.is_cross_branch && (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                                                        <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 flex items-start gap-2.5">
                                                            <MessageSquare size={16} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                                                            <div className="min-w-0">
                                                                <p className="text-[10px] font-black uppercase tracking-wider text-sky-600 dark:text-sky-400">
                                                                    ຂໍ້ຄວາມຈາກ {group.branch_id}
                                                                </p>
                                                                <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5 break-words">
                                                                    {group.request_note || '— (ບໍ່ມີຂໍ້ຄວາມເພີ່ມເຕີມ)'}
                                                                </p>
                                                            </div>
                                                        </div>

                                                        {canFulfill && (
                                                            <div className="flex flex-col justify-center">
                                                                <input
                                                                    type="text"
                                                                    value={replyNotes[group.batch_id] || ''}
                                                                    onChange={(e) => setReplyNotes((prev) => ({ ...prev, [group.batch_id]: e.target.value }))}
                                                                    placeholder={`ພິມຂໍ້ຄວາມຕອບກັບຫາ ${group.branch_id} (ເຊັ່ນ: ຈັດແລ້ວ, ສົ່ງລົດຮອບບ່າຍ)...`}
                                                                    className="w-full h-full min-h-[46px] px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Items List */}
                                            <div className="max-h-[400px] overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
                                                {group.items.map((item) => (
                                                    <div key={item.id} className="p-4 flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                                        {/* Qty Badge */}
                                                        <div className="flex-shrink-0 flex flex-col items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-500/20 text-white">
                                                            <span className="text-[9px] font-bold uppercase opacity-70 leading-none">QTY</span>
                                                            <span className="text-lg font-black leading-tight">{item.qty}</span>
                                                        </div>

                                                        {/* Info */}
                                                        <div className="flex-1 min-w-0">
                                                            <h4 className="font-bold text-slate-800 dark:text-white text-sm leading-tight truncate">{item.product_name}</h4>
                                                            <span className="text-[10px] font-mono text-slate-400">{item.barcode}</span>

                                                            {/* Rack Breakdown */}
                                                            {item.rack_details && item.rack_details.length > 1 ? (
                                                                <div className="mt-2">
                                                                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                                                                        {item.rack_details.map((r, i) => (
                                                                            <div key={i} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border ${r.qty > 0
                                                                                ? 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                                                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 line-through'
                                                                                }`}>
                                                                                <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${r.qty > 0 ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                                                                <span>{r.rack}</span>
                                                                                <span className="opacity-70">·</span>
                                                                                <span>{r.qty}</span>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 w-fit">
                                                                        <span className="text-[10px] font-black text-blue-700 dark:text-blue-300">
                                                                            ລວມສາງ {item.warehouse_branch || ''}
                                                                        </span>
                                                                        <span className="text-[10px] font-black text-blue-600 dark:text-blue-400">{item.available_qty} ຫນ່ວຍ</span>
                                                                    </div>
                                                                </div>
                                                            ) : (
                                                                <div className="flex items-center gap-2 mt-1.5">
                                                                    <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border ${item.available_qty > 0
                                                                        ? 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                                        : 'bg-rose-50 dark:bg-rose-900/30 border-rose-200 dark:border-rose-700 text-rose-600 dark:text-rose-400'
                                                                        }`}>
                                                                        <div className={`w-1.5 h-1.5 rounded-full ${item.available_qty > 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                                                                        <span>Stock ({item.warehouse_branch || ''}): {item.available_qty}</span>
                                                                    </div>
                                                                    {item.rack_location && item.rack_location !== 'N/A' && (
                                                                        <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                                                            📍 {item.rack_location}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {item.status === 'accepted' ? (
                                                            <span className="text-emerald-500"><CheckCircle size={16} /></span>
                                                        ) : item.status === 'rejected' ? (
                                                            <span className="text-rose-500"><Ban size={16} /></span>
                                                        ) : canFulfill ? (
                                                            <div className="flex items-center gap-1.5">
                                                                {/* Item-level REJECT */}
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleReject(item);
                                                                    }}
                                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full border border-rose-200 dark:border-rose-800 text-rose-500 dark:text-rose-400 text-[11px] font-bold hover:bg-rose-500 hover:text-white hover:border-rose-500 transition-all duration-150 active:scale-95"
                                                                    title="Reject"
                                                                >
                                                                    <Ban size={11} />
                                                                    ປະຕິເສດ
                                                                </button>
                                                                {/* Item-level ACCEPT */}
                                                                <button
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleAccept(item);
                                                                    }}
                                                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-white text-[11px] font-bold shadow shadow-emerald-500/30 transition-all duration-150 active:scale-95"
                                                                    title="Accept"
                                                                >
                                                                    <Check size={11} />
                                                                    ຮັບ
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <span className="text-[11px] font-bold text-amber-500">⏳ ລໍຖ້າ</span>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* History Section (Previously Processed) */}
                    <div className="opacity-70 hover:opacity-100 transition-opacity">
                        <div className="flex items-center gap-3 mb-6 mt-8 border-t border-slate-200 dark:border-slate-800 pt-8">
                            <h3 className="text-lg font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                ປະຫວັດ (History)
                            </h3>
                        </div>

                        <div className="space-y-4">
                            {historyTabGroups.map((group) => {
                                const canCancel = canFulfillGroupOrItem(group) && !group.items.some((i) => Boolean(i.store_confirmed_at));
                                return (
                                    <div key={group.batch_id} className="bg-white dark:bg-slate-800 rounded-3xl overflow-hidden border border-slate-100 dark:border-slate-700">
                                        <div
                                            className="p-4 flex items-center justify-between group/history cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors"
                                            onClick={() => setExpandedGroups(prev => ({ ...prev, [group.batch_id]: !prev[group.batch_id] }))}
                                        >
                                            <div className="flex items-center gap-4">
                                                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${group.is_cross_branch
                                                        ? 'bg-sky-50 dark:bg-sky-900/30 text-sky-500'
                                                        : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-500'
                                                    }`}>
                                                    {group.is_cross_branch ? <Truck size={20} /> : <CheckCircle size={20} />}
                                                </div>
                                                <div>
                                                    <h4 className="font-bold text-slate-700 dark:text-slate-300 text-sm flex items-center gap-2 flex-wrap">
                                                        <span>
                                                            {group.is_cross_branch
                                                                ? `${group.branch_id} ← ສາງ ${group.warehouse_branch}`
                                                                : 'ບິນດຳເນີນການແລ້ວ'}
                                                        </span>
                                                        <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${group.items[0].status === 'accepted' ? 'bg-emerald-100 text-emerald-600' : 'bg-rose-100 text-rose-600'}`}>
                                                            {group.items[0].status === 'accepted' ? 'Accepted' : 'Rejected'}
                                                        </span>
                                                        {group.items.every(i => Boolean(i.store_confirmed_at)) && (
                                                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-600">
                                                                ✓ ປາຍທາງຮັບເຂົ້າແລ້ວ
                                                            </span>
                                                        )}
                                                    </h4>
                                                    <p className="text-xs text-slate-400">{new Date(group.created_at).toLocaleString('en-GB')}</p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <div className="text-right flex items-center gap-3 sm:gap-5">
                                                    <div>
                                                        <div className="text-sm font-black text-slate-800 dark:text-white">{group.items.length} Items</div>
                                                        <div className="text-[10px] text-slate-400 font-bold uppercase">{group.request_by}</div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handlePrintGroup(group);
                                                        }}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-900 hover:text-white dark:hover:bg-white dark:hover:text-slate-900 text-slate-600 dark:text-slate-200 text-xs font-bold transition-all"
                                                        title="ພິມໃບເອກະສານ A4 (ຂາວ-ດຳ)"
                                                    >
                                                        <Printer size={14} />
                                                        <span className="hidden sm:inline">ພິມ A4</span>
                                                    </button>
                                                    {canCancel && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleCancelAccept(group);
                                                            }}
                                                            className="p-2 bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 rounded-xl transition-all opacity-0 group-hover/history:opacity-100"
                                                            title="ຍົກເລີກການຮັບ (ຄືນສາງ)"
                                                        >
                                                            <Undo2 size={18} />
                                                        </button>
                                                    )}
                                                </div>
                                                <ChevronDown size={20} className={`text-slate-400 transition-transform ${expandedGroups[group.batch_id] ? 'rotate-180' : ''}`} />
                                            </div>
                                        </div>

                                        {/* Expanded History Details */}
                                        {expandedGroups[group.batch_id] && (
                                            <div className="bg-slate-50/50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-700 p-4 space-y-2">
                                                {(group.request_note || group.reply_note) && (
                                                    <div className="space-y-1.5 pb-2 border-b border-slate-200/50 dark:border-slate-800/50">
                                                        {group.request_note && (
                                                            <p className="text-xs text-sky-700 dark:text-sky-300 font-bold">
                                                                💬 ຂໍ້ຄວາມຜູ້ຂໍ: "{group.request_note}"
                                                            </p>
                                                        )}
                                                        {group.reply_note && (
                                                            <p className="text-xs text-emerald-700 dark:text-emerald-300 font-bold">
                                                                📩 ຂໍ້ຄວາມຕອບກັບ: "{group.reply_note}"
                                                            </p>
                                                        )}
                                                    </div>
                                                )}
                                                {group.items.map(item => (
                                                    <div key={`hist-${item.id}`} className="flex items-center justify-between py-2 border-b border-slate-200/50 dark:border-slate-800/50 last:border-0">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-400">
                                                                {item.qty}
                                                            </div>
                                                            <div>
                                                                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">{item.product_name}</p>
                                                                <p className="text-[10px] font-mono text-slate-500">{item.barcode}</p>
                                                            </div>
                                                        </div>
                                                        <div className="text-right">
                                                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                                                                By: {item.accepted_by || '-'}
                                                            </p>
                                                            {item.status === 'accepted' ? (
                                                                <span className="text-[10px] text-emerald-500 font-bold">✓ Accepted</span>
                                                            ) : (
                                                                <span className="text-[10px] text-rose-500 font-bold">✗ Rejected</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
};

export default StoreRequestManager;
