import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ArrowLeft, Database, Filter, ListChecks, Wand2 } from 'lucide-react';
import StoreDashboard from './StoreDashboard';
import StoreResultTable from './StoreResultTable';
import PhonthongRackAuditorModal from './PhonthongRackAuditorModal';
import CrossBranchRequestModal from './CrossBranchRequestModal';
import { supabase } from '../../../utils/supabaseClient';
import { useToast } from '../../ui/ToastProvider';
import { getStoreRackSuggestions, validateStoreRack, mapPhonthongRackLocation } from '../../../utils/storeRackUtils';
import { logStoreInventoryHistory } from '../../../utils/supabaseSync';
import { PHONTHONG_BRANCH, getPhonthongRackDecision, isPhonthongStyleBranch } from '../../../utils/phonthongRackRules';
import {
  CROSS_BRANCH_DEFAULT_TARGET,
  REQUEST_TYPE_CROSS,
  buildCrossBranchStatusMap,
  getCrossBranchTargetBranch,
  isMissingCrossBranchColumnError,
} from '../../../utils/crossBranchRequest';

const BRANCHES = ['ຕະຫຼາດລາວ', 'ສີວິໄລ', 'ວັງຊາຍ', 'ໂພນສີນວນ', 'ເມກ້າມໍ', 'ໂພນຕ້ອງ', 'ດົງໂດກ', 'ສົມຫວັງ', 'ເທຣນນິ້ງ (Training)'];
const MEGAMALL = 'ເມກ້າມໍ';

const StoreInventoryDashboard = ({ onBack, currentUser, isAdmin, initialBranch, onOpenStoreInbox }) => {
  const toast = useToast();

  const [filterStatus, setFilterStatus] = useState('all');
  const [hideZeroQty, setHideZeroQty] = useState(false);
  const [locationFilter, setLocationFilter] = useState('');
  const [selectedBranch, setSelectedBranch] = useState(
    initialBranch || (isAdmin ? 'ຕະຫຼາດລາວ' : (currentUser?.branch_id || ''))
  );
  const [results, setResults] = useState([]);
  const [masterDataList, setMasterDataList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isAutoAssigning, setIsAutoAssigning] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [roCountsRefreshNonce, setRoCountsRefreshNonce] = useState(0);
  const [showRackAuditor, setShowRackAuditor] = useState(false);
  const [showCrossBranchModal, setShowCrossBranchModal] = useState(false);
  const [sharedOrderCounts, setSharedOrderCounts] = useState({});
  const [crossBranchRequests, setCrossBranchRequests] = useState([]);

  // Check if branch uses Phonthong layout (ໂພນຕ້ອງ / JmartDD / ສົມຫວັງ)
  const isPhonthong = isPhonthongStyleBranch(selectedBranch);
  const crossBranchTarget = getCrossBranchTargetBranch(selectedBranch);

  // O(1) barcode lookup instead of scanning masterDataList for every row.
  const masterDataMap = useMemo(() => {
    const map = new Map();
    for (const row of masterDataList) {
      const barcode = String(row.barcode || '').trim();
      if (barcode) map.set(barcode, row);
    }
    return map;
  }, [masterDataList]);

  // Helper to find category from masterDataList
  const getCategoryFromMaster = (barcode) => {
    const bc = String(barcode).trim();
    const match = masterDataMap.get(bc);
    return match?.category_1 || match?.category_2 || '';
  };

  // หน้าร้านไม่ดึง master_data แล้ว เพื่อลด network, memory และเวลาโหลดบนมือถือ
  // ข้อมูลชื่อสินค้า/หมวดหมู่จะใช้จาก store_inventory โดยตรง

  // Helper: find master_data row by barcode
  const getMasterRow = (barcode) => {
    const bc = String(barcode || '').trim();
    return masterDataMap.get(bc) || null;
  };

  // Map store_inventory row → StoreResultTable row shape
  const mapRow = (row, idx, warehouseMap = {}, dcMap = {}, warehouseRackMap = {}, sivilayMap = {}) => {
    const qty = row.store_qty ?? 0;
    const rack = row.shelf_location || '';
    const bc = String(row.barcode_no || '').trim();

    // Lookup master_data
    const masterRow = getMasterRow(bc);

    // PRIORITIZE:
    // 1. item_name จาก store_inventory
    // 2. product_name_la หรือ item_name จาก master_data
    const resolvedItemName =
      row.item_name ||
      masterRow?.product_name_la ||
      masterRow?.item_name ||
      '';

    // PRIORITIZE:
    // 1. category_1_actual ที่บันทึกใน DB
    // 2. category_1 จาก master_data
    const masterCategory =
      row.category_1_actual ||
      masterRow?.category_1 ||
      masterRow?.category_2 ||
      '';

    const resolvedCategory2 =
      row.category_2_actual ||
      masterRow?.category_2 ||
      '';

    // Determine status based on Rules
    let status = 'passed';
    const cleanRackStr = String(rack || '').trim();
    const isRackEmpty = !cleanRackStr || cleanRackStr === '—' || cleanRackStr.toLowerCase() === 'null';

    if (qty === 0) {
      status = 'missing';
    } else if (!masterCategory) {
      status = 'incomplete'; // ไม่มี Category 1
    } else if (isRackEmpty) {
      status = 'incomplete'; // ยังไม่ได้จัดลงชั้น Rack (Unassigned Location)
    } else if (!validateStoreRack(rack, masterCategory, selectedBranch)) {
      status = 'mismatch'; // มี Rack แต่ Rack ไม่ตรงตามหมวดหมู่
    }

    return {
      id: row.id,
      rowIndex: idx + 1,
      barcode: bc,
      itemName: resolvedItemName,
      masterItemName: resolvedItemName,
      rackLocation: rack || '—',
      qty: qty,
      maxQty: row.max_qty || null,
      productTag: row.product_tag || null,
      masterQty: qty,
      warehouseQty: warehouseMap[bc] ?? 0,
      warehouseRack: warehouseRackMap[bc]
        ? Array.from(warehouseRackMap[bc]).join(', ')
        : '',
      dcQty: dcMap[bc] ?? 0,
      salesQty: row.sales_qty ?? null,
      category1: masterCategory,
      category2: resolvedCategory2,
      status: status,
      branch_id: row.branch_id,
      sivilayTotalQty: (sivilayMap && sivilayMap[bc]) ? sivilayMap[bc].total : 0,
      sivilayStoreQty: (sivilayMap && sivilayMap[bc]) ? sivilayMap[bc].storeQty : 0,
      sivilayWarehouseQty: (sivilayMap && sivilayMap[bc]) ? sivilayMap[bc].warehouseQty : 0,
      sivilayShelfLocation: (sivilayMap && sivilayMap[bc]) ? sivilayMap[bc].shelfLocation : "",
      sivilayWhLocations: (sivilayMap && sivilayMap[bc]) ? sivilayMap[bc].whLocations : [],
    };
  };

  const fetchData = useCallback(async () => {
    if (!selectedBranch) return;

    setIsLoading(true);

    try {
      // ==========================================================
      // 1. Fetch store_inventory (ໜ້າຮ້ານ)
      // ==========================================================
      let storeData = [];
      let storePage = 0;
      const storePageSize = 1000;
      let storeHasMore = true;

      while (storeHasMore) {
        const { data: pageData, error: storeErr } = await supabase
          .from('store_inventory')
          .select(
            'id, barcode_no, item_name, store_qty, shelf_location, category_1_actual, category_2_actual, max_qty, product_tag, sales_qty, branch_id'
          )
          .eq('branch_id', selectedBranch)
          .range(
            storePage * storePageSize,
            (storePage + 1) * storePageSize - 1
          );

        if (storeErr) throw storeErr;

        if (!pageData || pageData.length === 0) {
          storeHasMore = false;
        } else {
          storeData.push(...pageData);

          if (pageData.length < storePageSize) {
            storeHasMore = false;
          }

          storePage++;
        }

        if (storePage > 25) break;
      }

      // ==========================================================
      // 2. Fetch location_inventory + table_dc_stock
      // ==========================================================
      const relevantBarcodes = [
        ...new Set((storeData || []).map(r => r.barcode_no))
      ].filter(Boolean);

      let whData = [];
      let dcData = [];
      let sivilayStoreData = [];
      let sivilayWhData = [];

      if (relevantBarcodes.length > 0) {
        const chunkSize = 200;
        const whPromises = [];
        const dcPromises = [];
        const sivilayStorePromises = [];
        const sivilayWhPromises = [];

        for (let i = 0; i < relevantBarcodes.length; i += chunkSize) {
          const chunk = relevantBarcodes.slice(i, i + chunkSize);

          // location_inventory → warehouseQty
          whPromises.push(
            supabase
              .from('location_inventory')
              .select('barcode_no, qty, rack_location')
              .eq('branch_id', selectedBranch)
              .in('barcode_no', chunk)
          );

          // table_dc_stock → dcQty
          dcPromises.push(
            supabase
              .from('table_dc_stock')
              .select('barcode, qty')
              .eq('branch_id', selectedBranch)
              .in('barcode', chunk)
          );

          // 🆕 Supplier branch stock (Read-only reference: ດົງໂດກ → ຕະຫຼາດລາວ, ໂພນຕ້ອງ/ສົມຫວັງ → ສີວິໄລ)
          if (isPhonthong) {
            sivilayStorePromises.push(
              supabase
                .from('store_inventory')
                .select('barcode_no, store_qty, shelf_location')
                .eq('branch_id', crossBranchTarget)
                .in('barcode_no', chunk)
            );
            sivilayWhPromises.push(
              supabase
                .from('location_inventory')
                .select('barcode_no, qty, rack_location')
                .eq('branch_id', crossBranchTarget)
                .in('barcode_no', chunk)
            );
          }
        }

        // Execute queries in parallel
        const [whResponses, dcResponses, svStoreResponses, svWhResponses] = await Promise.all([
          Promise.all(whPromises),
          Promise.all(dcPromises),
          isPhonthong ? Promise.all(sivilayStorePromises) : Promise.resolve([]),
          isPhonthong ? Promise.all(sivilayWhPromises) : Promise.resolve([])
        ]);

        // Merge warehouse results
        whResponses.forEach(res => {
          if (!res.error && res.data) {
            whData.push(...res.data);
          }
        });

        // Merge DC results
        dcResponses.forEach(res => {
          if (!res.error && res.data) {
            dcData.push(...res.data);
          }
        });

        // Merge Sivilay results (read-only for Phonthong reference)
        svStoreResponses.forEach(res => {
          if (!res.error && res.data) {
            sivilayStoreData.push(...res.data);
          }
        });
        svWhResponses.forEach(res => {
          if (!res.error && res.data) {
            sivilayWhData.push(...res.data);
          }
        });
      }

      // ==========================================================
      // Build warehouseMap
      // ==========================================================
      const warehouseMap = {};
      const warehouseRackMap = {};

      whData.forEach(row => {
        const bc = String(row.barcode_no || '').trim();

        if (bc) {
          warehouseMap[bc] =
            (warehouseMap[bc] || 0) + Number(row.qty || 0);

          if (
            row.rack_location &&
            row.rack_location !== '-' &&
            row.rack_location !== 'N/A'
          ) {
            if (!warehouseRackMap[bc]) {
              warehouseRackMap[bc] = new Set();
            }

            warehouseRackMap[bc].add(row.rack_location);
          }
        }
      });

      // ==========================================================
      // Build dcMap
      // ==========================================================
      const dcMap = {};

      dcData.forEach(row => {
        const bc = String(row.barcode || '').trim();

        if (bc) {
          dcMap[bc] =
            (dcMap[bc] || 0) + Number(row.qty || 0);
        }
      });

      // ==========================================================
      // Build sivilayMap (Sivilay store_qty + warehouse qty)
      // ==========================================================
      const sivilayMap = {};
      if (isPhonthong) {
        sivilayStoreData.forEach(row => {
          const bc = String(row.barcode_no || '').trim();
          if (bc) {
            if (!sivilayMap[bc]) sivilayMap[bc] = { total: 0, storeQty: 0, warehouseQty: 0, shelfLocation: "", whLocations: [] };
            if (row.shelf_location) sivilayMap[bc].shelfLocation = row.shelf_location;
            const q = Number(row.store_qty || 0);
            sivilayMap[bc].storeQty += q;
            sivilayMap[bc].total += q;
          }
        });
        sivilayWhData.forEach(row => {
          const bc = String(row.barcode_no || '').trim();
          if (bc) {
            if (!sivilayMap[bc]) sivilayMap[bc] = { total: 0, storeQty: 0, warehouseQty: 0, shelfLocation: "", whLocations: [] };
            const q = Number(row.qty || 0);
            sivilayMap[bc].warehouseQty += q;
            sivilayMap[bc].total += q;
            if (row.rack_location) {
              sivilayMap[bc].whLocations.push({
                rack: row.rack_location,
                qty: q
              });
            }
          }
        });
      }

      // ==========================================================
      // Map final results
      // ==========================================================
      setResults(
        (storeData || []).map(
          (row, idx) => mapRow(row, idx, warehouseMap, dcMap, warehouseRackMap, sivilayMap)
        )
      );

    } catch (err) {
      console.error('[StoreInventory] ❌ fetchData error:', err);

      toast.error(
        'ດຶງຂໍ້ມູນຜິດພາດ: ' + err.message
      );

    } finally {
      setIsLoading(false);
    }
  }, [selectedBranch, masterDataMap]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Fetch cross-branch requisition history & live status for Phonthong branches
  const fetchCrossBranchRequests = useCallback(async () => {
    if (!isPhonthong || !selectedBranch) {
      setCrossBranchRequests([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('store_requests')
        .select('*')
        .eq('branch_id', selectedBranch)
        .eq('request_type', REQUEST_TYPE_CROSS)
        .order('created_at', { ascending: false })
        .limit(500);

      if (error) {
        if (!isMissingCrossBranchColumnError(error)) {
          console.error('[CrossBranch] fetch error:', error);
        }
        return;
      }
      setCrossBranchRequests(data || []);
    } catch (err) {
      console.error('[CrossBranch] fetch exception:', err);
    }
  }, [isPhonthong, selectedBranch]);

  useEffect(() => {
    fetchCrossBranchRequests();
  }, [fetchCrossBranchRequests]);

  const crossBranchStatusMap = useMemo(
    () => buildCrossBranchStatusMap(crossBranchRequests),
    [crossBranchRequests]
  );

  const crossBranchDashboardCounts = useMemo(() => {
    if (!isPhonthong) return { readyCount: 0, pendingCount: 0, inboundReadyCount: 0 };
    const readyBarcodes = new Set();
    for (const r of results) {
      if (r.barcode && Number(r.sivilayWarehouseQty || 0) > 5) {
        readyBarcodes.add(r.barcode);
      }
    }
    const pendingCount = crossBranchRequests.filter((r) => r.status === 'pending').length;
    const inboundReadyCount = crossBranchRequests.filter(
      (r) => (r.status === 'accepted' || r.status === 'approved') && !r.store_confirmed_at
    ).length;
    return {
      readyCount: readyBarcodes.size,
      pendingCount,
      inboundReadyCount,
    };
  }, [isPhonthong, results, crossBranchRequests]);

  // ============================================================
  // Auto Auto-Assign Rack Location (สาขา ໂພນຕ້ອງ & JmartDD)
  // ============================================================
  const handleAutoAssignPhonthongRacks = async () => {
    if (!isPhonthongStyleBranch(selectedBranch)) {
      toast.error('ຟັງຊັ່ນນີ້ຮອງຮັບສະເພາະສາຂາ ໂພນຕ້ອງ / ດົງໂດກ / ສົມຫວັງ ເທົ່ານັ້ນ');
      return;
    }

    setIsAutoAssigning(true);
    let assignedCount = 0;
    let skippedCount = 0;

    try {
      // คัดเลือกรายการของสาขาที่ยังไม่มี shelf_location (หรือเป็นค่าว่าง/—/null)
      const unassignedItems = results.filter(r => {
        const itemBranch = r.branch_id || selectedBranch;
        if (!isPhonthongStyleBranch(itemBranch)) return false;

        const loc = r.shelf_location ?? r.rackLocation ?? r.rack_location ?? '';
        return !loc || loc === '—' || loc.toLowerCase() === 'null' || loc.trim() === '';
      });

      if (unassignedItems.length === 0) {
        toast.info(`ສິນຄ້າທັງໝົດໃນສາຂາ ${selectedBranch} ມີຕຳແໜ່ງ Rack ຮຽບຮ້ອຍແລ້ວ`);
        setIsAutoAssigning(false);
        return;
      }

      const updatePromises = [];

      for (const item of unassignedItems) {
        const branchId = item.branch_id || selectedBranch;
        if (!isPhonthongStyleBranch(branchId)) {
          skippedCount++;
          continue;
        }

        const decision = getPhonthongRackDecision({
          branchId: selectedBranch,
          category1: item.category1 ?? item.category_1,
          category2: item.category2 ?? item.category_2,
        });

        if (decision.status === "ASSIGNED") {
          assignedCount++;
          updatePromises.push(
            supabase
              .from('store_inventory')
              .update({
                shelf_location: decision.rackLocation,
                ...((!item.category1 && !item.category_1 && decision.normalizedCategory1) ? { category_1_actual: decision.normalizedCategory1 } : {}),
                updated_by: currentUser?.name || 'Auto-Assign Bot',
                last_updated: new Date().toISOString()
              })
              .eq('id', item.id)
              .eq('branch_id', selectedBranch)
          );
        } else {
          skippedCount++;
        }
      }

      if (updatePromises.length > 0) {
        const responses = await Promise.all(updatePromises);
        const errors = responses.filter(res => res.error);

        if (errors.length > 0) {
          console.error('[AutoAssign] ❌ Partial update error:', errors);
        }

        toast.success(`ຈັດຕຳແໜ່ງ Rack ອັດໂນມັດສຳເລັດ ${assignedCount} ລາຍການ!`);
        await fetchData();
      } else {
        toast.warn(`ບໍ່ພົບລາຍການສິນຄ້າທີ່ກົງຕາມເງື່ອນໄຂ Rack (ຂ້າມ ${skippedCount} ລາຍການ)`);
      }
    } catch (err) {
      console.error('[AutoAssign] ❌ Exception:', err);
      toast.error('ເກີດຂໍ້ຜິດພາດໃນການ Auto-Assign Rack: ' + err.message);
    } finally {
      setIsAutoAssigning(false);
    }
  };

  // ============================================================
  // Realtime
  // ============================================================
  useEffect(() => {
    let debounceTimer = null;

    const triggerRefresh = () => {
      clearTimeout(debounceTimer);

      debounceTimer = setTimeout(() => {
        fetchData();
      }, 3000);
    };

    const channel = supabase
      .channel(`store_rt_all_${selectedBranch}`)

      // ========================================================
      // 1. Store QTY
      // ========================================================
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'store_inventory'
        },
        async (payload) => {
          const rowId =
            payload.new?.id ||
            payload.old?.id;

          if (!rowId) return;

          if (payload.eventType === 'DELETE') {
            setResults(prev =>
              prev.filter(r => r.id !== rowId)
            );

            return;
          }

          if (
            payload.eventType === 'UPDATE' ||
            payload.eventType === 'INSERT'
          ) {
            try {
              const { data: freshRow, error } =
                await supabase
                  .from('store_inventory')
                  .select('*')
                  .eq('id', rowId)
                  .single();

              if (error || !freshRow) return;

              if (
                freshRow.branch_id !== selectedBranch
              ) {
                return;
              }

              setResults(prev => {
                const existingIdx =
                  prev.findIndex(r => r.id === rowId);

                if (existingIdx >= 0) {
                  const oldRow = prev[existingIdx];

                  const updatedRow = {
                    ...mapRow(
                      freshRow,
                      oldRow.rowIndex - 1,
                      {},
                      {},
                      {}
                    ),
                    warehouseQty:
                      oldRow.warehouseQty,
                    warehouseRack:
                      oldRow.warehouseRack,
                    dcQty:
                      oldRow.dcQty
                  };

                  const newArr = [...prev];

                  newArr[existingIdx] = updatedRow;

                  return newArr;
                } else {
                  const newRow =
                    mapRow(
                      freshRow,
                      prev.length,
                      {},
                      {},
                      {}
                    );

                  return [
                    newRow,
                    ...prev
                  ];
                }
              });

            } catch (err) {
              console.error(
                '[Realtime sync error]:',
                err
              );
            }
          }
        }
      )

      // ========================================================
      // 2. Warehouse QTY
      // ========================================================
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'location_inventory'
        },
        (payload) => {
          const rowBranch =
            payload.new?.branch_id ||
            payload.old?.branch_id;

          if (
            rowBranch &&
            rowBranch !== selectedBranch &&
            !(isPhonthong && rowBranch === CROSS_BRANCH_DEFAULT_TARGET)
          ) {
            return;
          }

          triggerRefresh();
        }
      )

      // ========================================================
      // 2b. Phonthong RO Counts/Orders sync across devices
      // ========================================================
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'store_ro_counts'
        },
        (payload) => {
          if (!isPhonthong) return;
          const rowBranch = payload.new?.branch_id || payload.old?.branch_id;
          if (rowBranch && rowBranch !== selectedBranch) return;
          setRoCountsRefreshNonce((n) => n + 1);
        }
      )

      // ========================================================
      // 3. DC Stock QTY
      // ========================================================
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'table_dc_stock'
        },
        (payload) => {
          const rowBranch =
            payload.new?.branch_id ||
            payload.old?.branch_id;

          if (
            rowBranch &&
            rowBranch !== selectedBranch
          ) {
            return;
          }

          triggerRefresh();
        }
      )

      .subscribe();

    return () => {
      clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };

  }, [selectedBranch, fetchData, isPhonthong]);

  // Dedicated Realtime + Focus sync for Cross-Branch Requisitions (isolated from fetchData/masterDataMap)
  useEffect(() => {
    if (!isPhonthong || !selectedBranch) return;

    let xbDebounce = null;
    const scheduleSync = () => {
      if (xbDebounce) clearTimeout(xbDebounce);
      xbDebounce = setTimeout(() => {
        fetchCrossBranchRequests();
      }, 250);
    };

    const channel = supabase
      .channel(`xb_req_rt_${selectedBranch}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'store_requests',
          filter: `branch_id=eq.${selectedBranch}`,
        },
        () => {
          scheduleSync();
        }
      )
      .subscribe();

    const handleResumeSync = () => {
      if (document.visibilityState === 'visible') {
        scheduleSync();
      }
    };

    window.addEventListener('focus', scheduleSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      if (xbDebounce) clearTimeout(xbDebounce);
      window.removeEventListener('focus', scheduleSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      supabase.removeChannel(channel);
    };
  }, [isPhonthong, selectedBranch, fetchCrossBranchRequests]);

  // ============================================================
  // Update qty in local state
  // ============================================================
  const handleUpdateRowQty = (rowIndex, updates) => {
    setResults(prev =>
      prev.map(r =>
        r.rowIndex === rowIndex
          ? {
            ...r,
            ...updates,
            status:
              updates.qty > 0
                ? 'passed'
                : 'missing'
          }
          : r
      )
    );
  };

  const addInFlightRef = useRef(new Set());

  // ============================================================
  // Add New Product
  // ============================================================
  const handleAddNewProduct = async (formData) => {
    const searchBarcode = String(formData.barcode_no || '').trim();
    const targetShelf = String(formData.rack_location || '-').trim().toUpperCase();
    const dedupKey = `${selectedBranch}|${searchBarcode}|${targetShelf}`;

    if (addInFlightRef.current.has(dedupKey)) {
      console.warn('[StoreInventory] Duplicate in-flight QuickAdd ignored:', dedupKey);
      return;
    }
    addInFlightRef.current.add(dedupKey);

    try {
      const payload = {
        barcode_no: searchBarcode,

        item_name:
          formData.item_name ||
          'New Item',

        store_qty:
          formData.qty || 0,

        shelf_location: targetShelf,

        category_1_actual:
          formData.category_1_actual || '',

        category_2_actual:
          formData.category_2_actual || '',

        max_qty:
          formData.max_qty
            ? Number(formData.max_qty)
            : null,

        product_tag:
          formData.product_tag || null,

        branch_id:
          selectedBranch,

        updated_by:
          currentUser?.id
            ? `${currentUser.name} (${currentUser.id})`
            : (currentUser?.name || 'Staff'),

        last_updated:
          new Date().toISOString()
      };

      // Check if item already exists
      // at exact shelf_location + branch
      const {
        data: existingRow
      } = await supabase
        .from('store_inventory')
        .select('id, store_qty')
        .eq(
          'barcode_no',
          payload.barcode_no
        )
        .eq(
          'shelf_location',
          payload.shelf_location
        )
        .eq(
          'branch_id',
          selectedBranch
        )
        .maybeSingle();

      let error = null;

      if (existingRow) {
        // Update existing row
        const updatePayload = {
          item_name:
            payload.item_name,

          store_qty:
            payload.store_qty,

          category_1_actual:
            payload.category_1_actual,

          category_2_actual:
            payload.category_2_actual,

          max_qty:
            payload.max_qty,

          product_tag:
            payload.product_tag,

          updated_by:
            payload.updated_by,

          last_updated:
            payload.last_updated
        };

        const res =
          await supabase
            .from('store_inventory')
            .update(updatePayload)
            .eq(
              'id',
              existingRow.id
            );

        error = res.error;

      } else {
        // Upsert new row
        const res =
          await supabase
            .from('store_inventory')
            .upsert(
              payload,
              {
                onConflict:
                  'barcode_no,shelf_location,branch_id'
              }
            );

        error = res.error;
      }

      if (error) {
        console.error(
          '[StoreInventory.DEBUG] ❌ Supabase UPSERT Error:',
          error
        );

        throw error;
      }

      // ========================================================
      // Log to history
      // ========================================================
      await logStoreInventoryHistory({
        actionType: 'added',

        barcode:
          payload.barcode_no,

        itemName:
          payload.item_name,

        oldQty: 0,

        newQty:
          payload.store_qty,

        oldLocation: null,

        newLocation:
          payload.shelf_location,

        oldTag: null,

        newTag:
          payload.product_tag,

        oldMaxQty: null,

        newMaxQty:
          payload.max_qty,

        reason:
          formData.remarks ||
          formData.reason ||
          'New Item Add',

        branchId:
          selectedBranch,

        updatedBy:
          payload.updated_by
      });

      // ========================================================
      // Deduct DC stock
      // ========================================================
      const remarkStr =
        formData.remarks ||
        formData.reason ||
        '';

      const isNewStock =
        remarkStr.includes('New Stock In') ||
        remarkStr.includes('ສິນຄ້າເຂົ້າໃໝ່') ||
        remarkStr.includes(
          'First-time product data recording'
        ) ||
        remarkStr.includes(
          'ການບັນທຶກຂໍ້ມູນສິນຄ້າໜ້າຮ້ານຄັ້ງທຳອິດ'
        );

      if (
        isNewStock &&
        Number(formData.qty) > 0
      ) {
        try {
          const deductAmt =
            Number(formData.qty);

          const {
            data: dcRow,
            error: dcFetchErr
          } = await supabase
            .from('table_dc_stock')
            .select('qty')
            .eq(
              'barcode',
              formData.barcode_no
            )
            .eq(
              'branch_id',
              selectedBranch
            )
            .maybeSingle();

          console.log(
            '[DC Deduct] dcRow:',
            dcRow,
            '| deductAmt:',
            deductAmt,
            '| branch:',
            selectedBranch,
            '| barcode:',
            formData.barcode_no,
            '| fetchErr:',
            dcFetchErr
          );

          if (dcRow) {
            const newDcQty =
              Math.max(
                0,
                (dcRow.qty || 0) -
                deductAmt
              );

            const {
              error: dcUpdateErr
            } = await supabase
              .from('table_dc_stock')
              .update({
                qty: newDcQty,
                updated_at:
                  new Date().toISOString()
              })
              .eq(
                'barcode',
                formData.barcode_no
              )
              .eq(
                'branch_id',
                selectedBranch
              );

            if (dcUpdateErr) {
              console.error(
                '[DC Deduct] Update error:',
                dcUpdateErr
              );
            } else {
              console.log(
                `[DC Deduct] ✅ DC qty updated: ${dcRow.qty} → ${newDcQty}`
              );
            }

          } else {
            console.warn(
              '[DC Deduct] ⚠️ No DC record found for',
              formData.barcode_no,
              'branch:',
              selectedBranch
            );
          }

        } catch (dcErr) {
          console.error(
            '[DC Deduct] Exception:',
            dcErr
          );
        }
      }

      console.log(
        '[StoreInventory.DEBUG] ✅ Success! UI will update via Realtime...'
      );

      toast.success(
        'ເພີ່ມສິນຄ້າໃໝ່ສຳເລັດ!'
      );

    } catch (err) {
      console.error(
        '[StoreInventory.DEBUG] ❌ Exception in handleAddNewProduct:',
        err
      );

      toast.error(
        'ເພີ່ມສິນຄ້າໃໝ່ຜິດພາດ: ' +
        err.message
      );

      throw err;
    } finally {
      addInFlightRef.current.delete(dedupKey);
    }
  };

  // ============================================================
  // Dashboard Stats
  // ============================================================
  const stats = useMemo(() => {
    const next = {
      total: results.length,
      passed: 0,
      mismatch: 0,
      incomplete: 0,
      missing: 0,
      zeroQty: 0,
      hasQty: 0,
    };

    for (const row of results) {
      if (row.status in next) next[row.status]++;
      if ((row.qty ?? 0) === 0) next.zeroQty++;
      else next.hasQty++;
    }

    return next;
  }, [results]);

  return (
    <div className="w-full h-full space-y-4 sm:space-y-8 animate-fade-in-up">

      {/* Header */}
      <div className="flex items-center gap-2 sm:gap-4 bg-white dark:bg-slate-900 p-2 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800">

        <button
          onClick={onBack}
          className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white dark:bg-slate-800 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-colors"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6" />
        </button>

        <div className="flex-1 min-w-0">

          <h2 className="text-base sm:text-xl font-black text-slate-800 dark:text-white flex items-center gap-2 truncate">
            <Database className="text-emerald-500 w-4 h-4 sm:w-5 sm:h-5" />
            ຂໍ້ມູນຊັ້ນວ່າງເຄື່ອງໜ້າຮ້ານ
          </h2>

          <p className="text-[10px] sm:text-xs text-slate-400 font-bold uppercase tracking-widest">
            Store Inventory · {selectedBranch}
          </p>

        </div>

        {isPhonthong && (
          <button
            onClick={handleAutoAssignPhonthongRacks}
            disabled={isAutoAssigning}
            className="flex items-center gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-600 hover:from-amber-600 hover:to-emerald-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-emerald-500/20 active:scale-95 transition-all disabled:opacity-50"
            title={`Auto-Assign Rack Location (${selectedBranch})`}
          >
            <Wand2 className={`w-4 h-4 ${isAutoAssigning ? 'animate-spin' : ''}`} />
            <span>{isAutoAssigning ? 'ກຳລັງ Auto Assign...' : `Auto-Assign Racks (${selectedBranch})`}</span>
          </button>
        )}

      </div>

      {/* Dashboard Stats */}
      <StoreDashboard
        stats={stats}
        activeFilter={filterStatus}
        onFilterChange={setFilterStatus}
        hideZeroQty={hideZeroQty}
        onHideZeroQtyChange={setHideZeroQty}
        branchName={selectedBranch}
        onOpenRackAuditor={
          isPhonthong
            ? () => setShowRackAuditor(true)
            : null
        }
        onOpenCrossBranchRequest={
          isPhonthong
            ? () => setShowCrossBranchModal(true)
            : null
        }
        crossBranchTargetBranch={crossBranchTarget}
        crossBranchReadyCount={crossBranchDashboardCounts.readyCount}
        crossBranchPendingCount={crossBranchDashboardCounts.pendingCount}
        crossBranchInboundReadyCount={crossBranchDashboardCounts.inboundReadyCount}
      />

      {/* Real Table */}
      <StoreResultTable
        results={results}
        allResults={results}
        locationFilter={locationFilter}
        onLocationFilterChange={setLocationFilter}
        masterData={masterDataList}
        rawFile={null}
        locationSheetName={selectedBranch}
        filterStatus={filterStatus}
        onFilterChange={setFilterStatus}
        dbSource="supabase"
        onRefresh={() => {
          fetchData();
          fetchCrossBranchRequests();
          setRoCountsRefreshNonce((n) => n + 1);
        }}
        refreshTrigger={refreshTrigger}
        roCountsRefreshTrigger={roCountsRefreshNonce}
        onUpdateRowQty={handleUpdateRowQty}
        currentUser={
          currentUser || {
            name: 'Staff',
            branch_id: selectedBranch,
            role: isAdmin ? 'HQ' : 'Store'
          }
        }
        currentBranch={selectedBranch}
        onAddNewProduct={handleAddNewProduct}
        onOrderCountsSync={setSharedOrderCounts}
        crossBranchStatusMap={crossBranchStatusMap}
        crossBranchTargetBranch={crossBranchTarget}
      />

      {/* ໂພນຕ້ອງ ເທົ່ານັ້ນ */}
      {showRackAuditor && (
        <PhonthongRackAuditorModal
          isOpen={showRackAuditor}
          onClose={() =>
            setShowRackAuditor(false)
          }
          inventoryData={results}
          branchName={selectedBranch}
        />
      )}

      {showCrossBranchModal && isPhonthong && (
        <CrossBranchRequestModal
          isOpen={showCrossBranchModal}
          onClose={() => setShowCrossBranchModal(false)}
          inventoryData={results}
          orderCounts={sharedOrderCounts}
          sourceBranch={selectedBranch}
          targetBranch={crossBranchTarget}
          currentUser={currentUser}
          crossBranchRequests={crossBranchRequests}
          onSubmitted={async (batchId) => {
            await fetchCrossBranchRequests(batchId);
            setRoCountsRefreshNonce((n) => n + 1);
          }}
          onRefreshRequests={fetchCrossBranchRequests}
          onOpenInbox={onOpenStoreInbox}
        />
      )}

    </div>
  );
};

export default StoreInventoryDashboard;
