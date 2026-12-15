import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../utils/supabaseClient';
import {
  Search,
  Filter,
  Download,
  Copy,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Building2,
  Warehouse,
  Store,
  Layers,
  FileSpreadsheet,
  ArrowLeft,
  ChevronDown,
  Info,
  Check,
  ExternalLink,
  Trash2,
  X,
  Loader2,
  Sparkles,
  Tag,
  Clock
} from 'lucide-react';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';

const BRANCH_OPTIONS = [
  { id: 'ໂພນສີນວນ', label: 'ໂພນສີນວນ (Phonsinuan)' },
  { id: 'ສີວິໄລ', label: 'ສີວິໄລ (Sivilai)' },
  { id: 'ວັງຊາຍ', label: 'ວັງຊາຍ (Vang Say)' },
  { id: 'ຕະຫຼາດລາວ', label: 'ຕະຫຼາດລາວ (Talad Lao)' },
  { id: 'ເມກ້າມໍ', label: 'ເມກ້າມໍ (Mega Mall)' },
  { id: 'ໂພນຕ້ອງ', label: 'ໂພນຕ້ອງ (Phontong)' },
  { id: 'ດົງໂດກ', label: 'ດົງໂດກ (Dongdok)' },
  { id: 'ສົມຫວັງ', label: 'ສົມຫວັງ (Somvang)' },
];

export default function BarcodeIntegrityInspector({ onBack, defaultBranch = 'ໂພນສີນວນ' }) {
  const [selectedBranch, setSelectedBranch] = useState(defaultBranch);
  const [scope, setScope] = useState('both'); // 'both' | 'warehouse' | 'store'
  const [loading, setLoading] = useState(false);
  const [rawData, setRawData] = useState([]);
  const [masterWhitelistedSet, setMasterWhitelistedSet] = useState(() => new Set());
  const [filterType, setFilterType] = useState('all_issues'); // 'all_issues' | 'not_13' | 'contains_non_digits' | 'empty' | 'valid'
  const [searchKeyword, setSearchKeyword] = useState('');
  const [copied, setCopied] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [deletingKey, setDeletingKey] = useState(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null); // { mode: 'single', item } | { mode: 'bulk', items }
  const [statusToast, setStatusToast] = useState(null); // { type: 'success' | 'error', text: string }

  // New Item Name Resolver state (master_data -> price_checker)
  const [nameLookupMap, setNameLookupMap] = useState({}); // { [barcode]: { newName, source: 'master_data' | 'price_checker', cat1?, cat2? } }
  const [isLookingUpNames, setIsLookingUpNames] = useState(false);
  const [hasSearchedNames, setHasSearchedNames] = useState(false);
  const [isUpdatingNames, setIsUpdatingNames] = useState(false);
  const [updatingRowKey, setUpdatingRowKey] = useState(null);
  const [updateProgress, setUpdateProgress] = useState({ done: 0, total: 0 });
  const [displayLimit, setDisplayLimit] = useState(300);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showTableExportMenu, setShowTableExportMenu] = useState(false);

  const getRowKey = (item) => `${item.source}:${item.sourceId}`;

  const isRealProductName = (name) => {
    const s = String(name || '').trim();
    if (!s) return false;
    const lower = s.toLowerCase();
    return lower !== 'new item' && lower !== 'n/a' && lower !== '-' && lower !== 'unnamed item';
  };

  const isEmptyCategory = (val) => {
    const s = String(val || '').trim();
    if (!s) return true;
    const lower = s.toLowerCase();
    return lower === '-' || lower === '0' || lower === 'n/a' || lower === 'null' || lower === '—';
  };

  const showToast = (type, text) => {
    setStatusToast({ type, text });
    setTimeout(() => setStatusToast(null), 4000);
  };

  const formatAddedTimeAndAge = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return null;

    const pad = (n) => String(n).padStart(2, '0');
    const dateTimeText = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const itemMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.max(0, Math.round((todayMidnight - itemMidnight) / 86400000));

    const ageLabel = diffDays === 0
      ? 'ຖືກເພີ່ມມື້ນີ້ (0 ມື້)'
      : `ຖືກເພີ່ມເຂົ້າມາ ${diffDays} ມື້ແລ້ວ`;

    return { dateTimeText, diffDays, ageLabel };
  };

  // Paginated fetch helper so branches with >1000 rows don't get truncated by PostgREST 1000-row cap
  const fetchAllPages = async (table, selectCols) => {
    const PAGE = 1000;
    const rows = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from(table)
        .select(selectCols)
        .eq('branch_id', selectedBranch)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      rows.push(...data);
      if (data.length < PAGE) break;
      from += PAGE;
    }
    return rows;
  };

  // Fetch data from Supabase
  const fetchData = async () => {
    setLoading(true);
    try {
      const combined = [];

      // 1. Fetch Warehouse: location_inventory (all pages)
      if (scope === 'warehouse' || scope === 'both') {
        try {
          const whData = await fetchAllPages(
            'location_inventory',
            'id, barcode_no, item_name, rack_location, qty, category_1_actual, category_2_actual, uploaded_by, change_reason, branch_id, updated_at'
          );
          whData.forEach(item => {
            combined.push({
              sourceId: item.id,
              source: 'warehouse',
              sourceLabel: 'ສາງ (Warehouse)',
              barcode: item.barcode_no ? String(item.barcode_no).trim() : '',
              itemName: item.item_name || 'N/A',
              location: item.rack_location || '-',
              qty: item.qty ?? 0,
              cat1: item.category_1_actual || '',
              cat2: item.category_2_actual || '',
              updatedBy: item.uploaded_by || '-',
              changeReason: item.change_reason || '',
              branch: item.branch_id,
              updatedAt: item.updated_at
            });
          });
        } catch (whError) {
          console.error('Error fetching location_inventory:', whError);
        }
      }

      // 2. Fetch Store Front: store_inventory (all pages)
      if (scope === 'store' || scope === 'both') {
        try {
          const storeData = await fetchAllPages(
            'store_inventory',
            'id, barcode_no, item_name, shelf_location, store_qty, category_1_actual, category_2_actual, product_tag, max_qty, sales_qty, updated_by, branch_id, last_updated'
          );
          storeData.forEach(item => {
            combined.push({
              sourceId: item.id,
              source: 'store',
              sourceLabel: 'ໜ້າຮ້ານ (Store Front)',
              barcode: item.barcode_no ? String(item.barcode_no).trim() : '',
              itemName: item.item_name || 'N/A',
              location: item.shelf_location || '-',
              qty: item.store_qty ?? 0,
              productTag: item.product_tag || '-',
              maxQty: item.max_qty ?? '-',
              salesQty: item.sales_qty ?? '-',
              cat1: item.category_1_actual || '',
              cat2: item.category_2_actual || '',
              updatedBy: item.updated_by || '-',
              branch: item.branch_id,
              updatedAt: item.last_updated
            });
          });
        } catch (storeError) {
          console.error('Error fetching store_inventory:', storeError);
        }
      }

      // 3. Optional: Cross-check with history tables for fallback if updated_by is empty or unknown
      const suspiciousBarcodes = combined
        .filter(i => (!i.updatedBy || i.updatedBy === '-' || i.updatedBy === 'Unknown') && i.barcode)
        .map(i => i.barcode);

      if (suspiciousBarcodes.length > 0) {
        const uniqueCodes = [...new Set(suspiciousBarcodes)].slice(0, 500);

        // Check inventory_history
        const { data: whHist } = await supabase
          .from('inventory_history')
          .select('barcode, updated_by, updated_at')
          .eq('branch_id', selectedBranch)
          .in('barcode', uniqueCodes)
          .order('updated_at', { ascending: false })
          .limit(1000);

        const whHistMap = {};
        if (whHist) {
          whHist.forEach(h => {
            if (h.barcode && !whHistMap[h.barcode] && h.updated_by) {
              whHistMap[h.barcode] = { updatedBy: h.updated_by, updatedAt: h.updated_at };
            }
          });
        }

        // Check store_inventory_history
        const { data: storeHist } = await supabase
          .from('store_inventory_history')
          .select('barcode_no, updated_by, updated_at')
          .eq('branch_id', selectedBranch)
          .in('barcode_no', uniqueCodes)
          .order('updated_at', { ascending: false })
          .limit(1000);

        const storeHistMap = {};
        if (storeHist) {
          storeHist.forEach(h => {
            if (h.barcode_no && !storeHistMap[h.barcode_no] && h.updated_by) {
              storeHistMap[h.barcode_no] = { updatedBy: h.updated_by, updatedAt: h.updated_at };
            }
          });
        }

        // Merge history fallback
        combined.forEach(item => {
          if (!item.updatedBy || item.updatedBy === '-' || item.updatedBy === 'Unknown') {
            if (item.source === 'warehouse' && whHistMap[item.barcode]) {
              item.updatedBy = whHistMap[item.barcode].updatedBy;
              if (!item.updatedAt) item.updatedAt = whHistMap[item.barcode].updatedAt;
            } else if (item.source === 'store' && storeHistMap[item.barcode]) {
              item.updatedBy = storeHistMap[item.barcode].updatedBy;
              if (!item.updatedAt) item.updatedAt = storeHistMap[item.barcode].updatedAt;
            }
          }
        });
      }

      // 4. Master Data Auto-Whitelist:
      // Any non-empty barcode that would otherwise be flagged (length != 13 or non-numeric)
      // is checked against public.master_data; if found, it passes as valid automatically.
      const candidateBadBarcodes = [...new Set(
        combined
          .map(i => i.barcode)
          .filter(code => code && (code.length !== 13 || /\D/.test(code)))
      )];

      const matchedInMaster = new Set();
      if (candidateBadBarcodes.length > 0) {
        try {
          const CHUNK = 200;
          for (let i = 0; i < candidateBadBarcodes.length; i += CHUNK) {
            const slice = candidateBadBarcodes.slice(i, i + CHUNK);
            const { data: mdRows, error: mdErr } = await supabase
              .from('master_data')
              .select('barcode')
              .in('barcode', slice);
            if (!mdErr && Array.isArray(mdRows)) {
              mdRows.forEach(r => {
                if (r.barcode) matchedInMaster.add(String(r.barcode).trim());
              });
            }
          }
        } catch (mdLookupErr) {
          console.warn('[BarcodeInspector] master_data whitelist lookup warning:', mdLookupErr);
        }
      }

      setMasterWhitelistedSet(matchedInMaster);
      setRawData(combined);
    } catch (err) {
      console.error('Error loading inventory data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedKeys(new Set());
    setNameLookupMap({});
    setHasSearchedNames(false);
    setDisplayLimit(300);
    fetchData();
  }, [selectedBranch, scope]);

  useEffect(() => {
    setDisplayLimit(300);
  }, [filterType, searchKeyword]);

  // Analyze each barcode
  const analyzedList = useMemo(() => {
    return rawData.map(item => {
      const code = item.barcode;
      const issues = [];

      const trimmedName = (item.itemName || '').trim().toLowerCase();
      // Flag placeholder names ('new item', 'n/a', or empty)
      const isNewItemName = trimmedName === 'new item';
      const isPlaceholderName = !trimmedName || isNewItemName || trimmedName === 'n/a';
      const isInMasterData = Boolean(code && masterWhitelistedSet.has(code));

      // Rule: If barcode exists in master_data, auto-pass even if != 13 digits or non-numeric
      if (isPlaceholderName && !isInMasterData) {
        if (!code || code === '') {
          issues.push({ code: 'EMPTY', label: 'ບໍ່ມີບາໂຄ້ດ (ວ່າງເປົ່າ / ຫວ່າງ)' });
        } else {
          // Check non-numeric
          if (/\D/.test(code)) {
            const invalidChars = code.replace(/\d/g, '');
            issues.push({ code: 'NON_NUMERIC', label: `ມີຕົວອັກສອນ / ອັກຂະລະປົນ (${invalidChars})` });
          }
          // Check length != 13
          if (code.length !== 13) {
            if (code.length < 13) {
              issues.push({ code: 'LENGTH_MISMATCH', label: `ບາໂຄ້ດບໍ່ຄົບ 13 ຫຼັກ (ມີພຽງ ${code.length} ຫຼັກ)` });
            } else {
              issues.push({ code: 'LENGTH_MISMATCH', label: `ບາໂຄ້ດເກີນ 13 ຫຼັກ (ມີ ${code.length} ຫຼັກ)` });
            }
          }
        }
      }

      const isValid = issues.length === 0;

      return {
        ...item,
        isNewItemName,
        isPlaceholderName,
        isInMasterData,
        isWhitelisted: !isPlaceholderName || isInMasterData,
        issues,
        isValid,
        issueSummary: issues.length > 0
          ? issues.map(i => i.label).join(' • ')
          : isInMasterData
            ? 'ປົກກະຕິ (ພົບໃນ Master Data — ຜ່ານອັດຕະໂນມັດ)'
            : 'ປົກກະຕິ (ສິນຄ້າມີຊື່ແທ້)'
      };
    });
  }, [rawData, masterWhitelistedSet]);

  // Filtered List
  const filteredList = useMemo(() => {
    return analyzedList.filter(item => {
      // Issue filter
      if (filterType === 'all_issues' && item.isValid) return false;
      if (filterType === 'new_item' && !item.isPlaceholderName) return false;
      if (filterType === 'not_13' && !item.issues.some(i => i.code === 'LENGTH_MISMATCH')) return false;
      if (filterType === 'contains_non_digits' && !item.issues.some(i => i.code === 'NON_NUMERIC')) return false;
      if (filterType === 'empty' && !item.issues.some(i => i.code === 'EMPTY')) return false;
      if (filterType === 'valid' && !item.isValid) return false;

      // Keyword search
      if (searchKeyword.trim()) {
        const kw = searchKeyword.toLowerCase();
        const matchCode = item.barcode.toLowerCase().includes(kw);
        const matchName = item.itemName.toLowerCase().includes(kw);
        const matchLoc = item.location.toLowerCase().includes(kw);
        if (!matchCode && !matchName && !matchLoc) return false;
      }

      return true;
    });
  }, [analyzedList, filterType, searchKeyword]);

  // Statistics counters
  const stats = useMemo(() => {
    let total = analyzedList.length;
    let validCount = 0;
    let not13Count = 0;
    let nonNumericCount = 0;
    let emptyCount = 0;
    let newItemCount = 0;

    analyzedList.forEach(item => {
      if (item.isValid) validCount++;
      if (item.isPlaceholderName) newItemCount++;
      if (item.issues.some(i => i.code === 'LENGTH_MISMATCH')) not13Count++;
      if (item.issues.some(i => i.code === 'NON_NUMERIC')) nonNumericCount++;
      if (item.issues.some(i => i.code === 'EMPTY')) emptyCount++;
    });

    const issuesTotal = total - validCount;

    return { total, validCount, not13Count, nonNumericCount, emptyCount, issuesTotal, newItemCount };
  }, [analyzedList]);

  const newItemRows = useMemo(
    () => analyzedList.filter(item => item.isPlaceholderName),
    [analyzedList]
  );

  // Lookup real names + categories for all "New Item" / "N/A" rows from mr_kim_catalog ONLY (item_name_lao -> item_name_eng)
  const handleLookupNewItemNames = async () => {
    const barcodes = [...new Set(newItemRows.map(i => i.barcode).filter(Boolean))];
    if (barcodes.length === 0) {
      showToast('error', 'ບໍ່ມີລາຍການ New Item / N/A ທີ່ມີບາໂຄ້ດ');
      return;
    }

    setIsLookingUpNames(true);
    try {
      const resolved = {}; // barcode -> { newName, lang: 'LAO' | 'ENG', source: 'mr_kim_catalog', cat1, cat2 }
      const CHUNK = 400;
      const CONCURRENCY = 6;
      const slices = [];
      for (let i = 0; i < barcodes.length; i += CHUNK) {
        slices.push(barcodes.slice(i, i + CHUNK));
      }

      for (let i = 0; i < slices.length; i += CONCURRENCY) {
        const group = slices.slice(i, i + CONCURRENCY);
        const responses = await Promise.all(
          group.map((slice) =>
            supabase
              .from('mr_kim_catalog')
              .select('barcode, item_name_lao, item_name_eng, category1, category2')
              .in('barcode', slice)
          )
        );

        for (const { data: kimRows, error: kimErr } of responses) {
          if (kimErr) throw kimErr;
          (kimRows || []).forEach(row => {
            const bc = String(row.barcode || '').trim();
            if (!bc) return;

            const laoOk = isRealProductName(row.item_name_lao);
            const engOk = isRealProductName(row.item_name_eng);
            if (!laoOk && !engOk) return;

            resolved[bc] = {
              newName: laoOk ? String(row.item_name_lao).trim() : String(row.item_name_eng).trim(),
              lang: laoOk ? 'LAO' : 'ENG',
              source: 'mr_kim_catalog',
              cat1: !isEmptyCategory(row.category1) ? String(row.category1).trim() : '',
              cat2: !isEmptyCategory(row.category2) ? String(row.category2).trim() : '',
            };
          });
        }
      }

      setNameLookupMap(resolved);
      setHasSearchedNames(true);

      const laoCount = Object.values(resolved).filter(v => v.lang === 'LAO').length;
      const engCount = Object.values(resolved).filter(v => v.lang === 'ENG').length;
      const totalMatchedBarcodes = laoCount + engCount;
      showToast(
        totalMatchedBarcodes > 0 ? 'success' : 'error',
        totalMatchedBarcodes > 0
          ? `ພົບຊື່ແທ້ໃນ mr_kim_catalog ${totalMatchedBarcodes}/${barcodes.length} ບາໂຄ້ດ (ລາວ: ${laoCount}, ອັງກິດ: ${engCount})`
          : `ບໍ່ພົບຊື່ສິນຄ້າໃນ mr_kim_catalog (${barcodes.length} ບາໂຄ້ດ)`
      );
    } catch (err) {
      console.error('Lookup mr_kim_catalog error:', err);
      showToast('error', `ຄົ້ນຫາຊື່ຜິດພາດ: ${err.message}`);
    } finally {
      setIsLookingUpNames(false);
    }
  };

  // Summary of matched New Item / N/A rows
  const nameMatchStats = useMemo(() => {
    let fromLao = 0;
    let fromEng = 0;
    let catFillCount = 0;
    let unmatched = 0;
    const updatableRows = [];

    newItemRows.forEach(row => {
      const match = row.barcode ? nameLookupMap[row.barcode] : null;
      if (match?.newName) {
        if (match.lang === 'LAO') fromLao++;
        else fromEng++;
        const willFillCat1 = isEmptyCategory(row.cat1) && !isEmptyCategory(match.cat1);
        const willFillCat2 = isEmptyCategory(row.cat2) && !isEmptyCategory(match.cat2);
        if (willFillCat1 || willFillCat2) catFillCount++;
        updatableRows.push({ row, match });
      } else {
        unmatched++;
      }
    });

    return { fromLao, fromEng, catFillCount, unmatched, updatableRows };
  }, [newItemRows, nameLookupMap]);

  // Apply name update (+ fill-only empty category_1_actual / category_2_actual) in fast 400-row bulk upserts
  const applyNameUpdates = async (pairs, singleKey = null) => {
    if (!pairs || pairs.length === 0) return;
    if (singleKey) setUpdatingRowKey(singleKey);
    else {
      setIsUpdatingNames(true);
      setUpdateProgress({ done: 0, total: pairs.length });
    }

    try {
      const nowIso = new Date().toISOString();
      const updatedMap = new Map(); // rowKey -> { itemName, cat1?, cat2? }
      let done = 0;

      // Single-row fast path (direct UPDATE by id)
      if (pairs.length === 1) {
        const { row, match } = pairs[0];
        const payload = { item_name: match.newName };
        if (isEmptyCategory(row.cat1) && !isEmptyCategory(match.cat1)) {
          payload.category_1_actual = match.cat1;
        }
        if (isEmptyCategory(row.cat2) && !isEmptyCategory(match.cat2)) {
          payload.category_2_actual = match.cat2;
        }
        const table = row.source === 'warehouse' ? 'location_inventory' : 'store_inventory';
        payload[row.source === 'warehouse' ? 'updated_at' : 'last_updated'] = nowIso;

        const { error } = await supabase
          .from(table)
          .update(payload)
          .eq('id', row.sourceId)
          .eq('branch_id', selectedBranch);
        if (error) throw error;

        const patch = { itemName: match.newName };
        if (payload.category_1_actual) patch.cat1 = payload.category_1_actual;
        if (payload.category_2_actual) patch.cat2 = payload.category_2_actual;
        updatedMap.set(getRowKey(row), patch);
      } else {
        // Bulk fast path: fetch fresh rows in 100-row chunks (safe UUID URL length, never hits 414 URI Too Long)
        // with 4x parallel batches -> 3,000 rows finish in ~3-5 seconds
        const BATCH = 100;
        const CONCURRENCY = 4;
        const groups = [
          {
            source: 'warehouse',
            table: 'location_inventory',
            tsCol: 'updated_at',
            list: pairs.filter(p => p.row.source === 'warehouse'),
          },
          {
            source: 'store',
            table: 'store_inventory',
            tsCol: 'last_updated',
            list: pairs.filter(p => p.row.source === 'store'),
          },
        ];

        const processBatch = async (group, batchPairs) => {
          const pairById = new Map(batchPairs.map(p => [p.row.sourceId, p]));
          const ids = [...pairById.keys()];

          // 1. Fetch exact live rows so every other column (qty, rack, max_qty, etc.) stays 100% untouched
          const { data: freshRows, error: fetchErr } = await supabase
            .from(group.table)
            .select('*')
            .eq('branch_id', selectedBranch)
            .in('id', ids);

          if (fetchErr) throw fetchErr;
          if (!freshRows || freshRows.length === 0) return;

          // 2. Patch ONLY item_name (only if still placeholder in DB) + empty category_1_actual / category_2_actual
          const upsertBatch = [];
          for (const fresh of freshRows) {
            const pair = pairById.get(fresh.id);
            if (!pair) continue;
            const { match } = pair;

            const shouldUpdateName = !isRealProductName(fresh.item_name);
            const fillCat1 = isEmptyCategory(fresh.category_1_actual) && !isEmptyCategory(match.cat1);
            const fillCat2 = isEmptyCategory(fresh.category_2_actual) && !isEmptyCategory(match.cat2);
            if (!shouldUpdateName && !fillCat1 && !fillCat2) continue;

            const patched = {
              ...fresh,
              [group.tsCol]: nowIso,
            };
            if (shouldUpdateName) patched.item_name = match.newName;
            if (fillCat1) patched.category_1_actual = match.cat1;
            if (fillCat2) patched.category_2_actual = match.cat2;
            upsertBatch.push(patched);
          }

          // 3. Single bulk UPSERT for up to 100 rows in one HTTP round-trip
          if (upsertBatch.length > 0) {
            const { error: upsertErr } = await supabase
              .from(group.table)
              .upsert(upsertBatch, { onConflict: 'id' });

            if (upsertErr) throw upsertErr;

            for (const patched of upsertBatch) {
              const pair = pairById.get(patched.id);
              if (!pair) continue;
              updatedMap.set(getRowKey(pair.row), {
                itemName: patched.item_name,
                cat1: patched.category_1_actual || pair.row.cat1,
                cat2: patched.category_2_actual || pair.row.cat2,
              });
            }
          }
        };

        for (const group of groups) {
          if (group.list.length === 0) continue;
          const chunks = [];
          for (let i = 0; i < group.list.length; i += BATCH) {
            chunks.push(group.list.slice(i, i + BATCH));
          }
          for (let i = 0; i < chunks.length; i += CONCURRENCY) {
            const parallelChunks = chunks.slice(i, i + CONCURRENCY);
            await Promise.all(parallelChunks.map(c => processBatch(group, c)));
            done += parallelChunks.reduce((acc, c) => acc + c.length, 0);
            setUpdateProgress({ done, total: pairs.length });
          }
        }
      }

      if (updatedMap.size > 0) {
        setRawData(prev =>
          prev.map(item => {
            const patch = updatedMap.get(getRowKey(item));
            return patch ? { ...item, ...patch } : item;
          })
        );
        showToast('success', `ອັບເດດຊື່ສິນຄ້າສຳເລັດ ${updatedMap.size} ລາຍການ!`);
      } else {
        showToast('error', 'ບໍ່ສາມາດອັບເດດຊື່ສິນຄ້າໄດ້');
      }
    } catch (err) {
      console.error('Apply name updates error:', err);
      showToast('error', `ອັບເດດບໍ່ສຳເລັດ: ${err.message}`);
    } finally {
      setUpdatingRowKey(null);
      setIsUpdatingNames(false);
    }
  };

  // Shared Store Recheck Excel workbook builder (used by both <=30 days and All items templates)
  const exportStoreRecheckWorkbook = async ({ itemsWithTime, titleText, sheetName, fileName }) => {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet(sheetName);

    const FONT = { name: 'Phetsarath OT', size: 11 };
    const FONT_BOLD = { name: 'Phetsarath OT', size: 11, bold: true };
    const BORDER = { style: 'thin', color: { argb: 'FFCBD5E1' } };
    const ALL_BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };

    const nowText = formatAddedTimeAndAge(new Date().toISOString())?.dateTimeText || '';
    const titleRow = ws.addRow([titleText]);
    ws.mergeCells('A1:M1');
    titleRow.font = { name: 'Phetsarath OT', size: 15, bold: true, color: { argb: 'FF0F172A' } };
    titleRow.height = 28;
    titleRow.alignment = { vertical: 'middle', horizontal: 'left' };

    const subRow = ws.addRow([
      `ຂອບເຂດ: ${scope === 'both' ? 'ສາງ + ໜ້າຮ້ານ' : scope === 'warehouse' ? 'ສາງ' : 'ໜ້າຮ້ານ'} · ຈຳນວນ: ${itemsWithTime.length} ລາຍການ · Export ເມື່ອ: ${nowText} · ໝາຍເຫດ: ກະລຸນາກວດຄືນວ່າແມ່ນສິນຄ້າໃດ ເພື່ອຢືນຢັນລຶບ ແລະ ເພີ່ມໃໝ່`
    ]);
    ws.mergeCells('A2:M2');
    subRow.font = { name: 'Phetsarath OT', size: 10, italic: true, color: { argb: 'FF475569' } };
    subRow.height = 22;
    subRow.alignment = { vertical: 'middle', horizontal: 'left' };

    ws.addRow([]);

    const headers = [
      '#',
      'ບ່ອນຢູ່ (Scope)',
      'ບາໂຄ້ດ (Barcode)',
      'ຊື່ສິນຄ້າປັດຈຸບັນ',
      'ບັນຫາທີ່ພົບ (Issue)',
      'ພິກັດ / ໂລ (Location)',
      'ຈຳນວນ (Qty)',
      'Tag / Max Qty',
      'ຜູ້ເພີ່ມ / ແກ້ໄຂ (Added By)',
      'ວັນທີ-ເວລາທີ່ເພີ່ມ',
      'ອາຍຸ (ກີ່ມື້ແລ້ວ)',
      'ຜົນກວດສອບໜ້າຮ້ານ (ຊື່ແທ້ / ບາໂຄ້ດໃໝ່)',
      'ຢືນຢັນລຶບ / ເພີ່ມໃໝ່'
    ];

    const headerRow = ws.addRow(headers);
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { ...FONT_BOLD, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = ALL_BORDERS;
    });

    itemsWithTime.forEach(({ item, timeInfo }, idx) => {
      const tagMax = [
        item.productTag && item.productTag !== '-' ? item.productTag : null,
        item.maxQty !== '-' && item.maxQty !== undefined ? `Max:${item.maxQty}` : null,
      ].filter(Boolean).join(' / ') || '-';

      const row = ws.addRow([
        idx + 1,
        item.sourceLabel,
        item.barcode || '(ຫວ່າງເປົ່າ / Null)',
        item.itemName || '-',
        item.issueSummary || '-',
        item.location || '-',
        item.qty ?? 0,
        tagMax,
        item.updatedBy || '-',
        timeInfo ? timeInfo.dateTimeText : '-',
        timeInfo ? timeInfo.ageLabel : '-',
        '',
        ''
      ]);
      row.height = 22;
      row.eachCell((cell, colNumber) => {
        cell.font = FONT;
        cell.border = ALL_BORDERS;
        cell.alignment = {
          vertical: 'middle',
          horizontal: (colNumber === 1 || colNumber === 7) ? 'center' : 'left',
          wrapText: true
        };
        if (colNumber === 12 || colNumber === 13) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
        }
      });
    });

    ws.columns = [
      { width: 6 },
      { width: 20 },
      { width: 22 },
      { width: 28 },
      { width: 34 },
      { width: 18 },
      { width: 12 },
      { width: 18 },
      { width: 26 },
      { width: 20 },
      { width: 26 },
      { width: 36 },
      { width: 22 },
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), fileName);
  };

  // Export Template 1: Store Recheck Notice (All currently shown/selected items, same clean layout)
  const handleExportExcel = async () => {
    const baseList = selectedItems.length > 0 ? selectedItems : filteredList;
    if (baseList.length === 0) {
      showToast('error', 'ບໍ່ມີຂໍ້ມູນສຳລັບ Export');
      return;
    }

    const itemsWithTime = baseList
      .map(item => ({ item, timeInfo: formatAddedTimeAndAge(item.updatedAt) }))
      .sort((a, b) => (a.timeInfo?.diffDays ?? 999999) - (b.timeInfo?.diffDays ?? 999999));

    const todayTag = new Date().toISOString().split('T')[0];
    await exportStoreRecheckWorkbook({
      itemsWithTime,
      titleText: `ໃບແຈ້ງໜ້າຮ້ານກວດສອບສິນຄ້າຄືນ (ທັງໝົດ) — ສາຂາ ${selectedBranch}`,
      sheetName: 'Store Recheck All',
      fileName: `Store_Recheck_All_${selectedBranch}_${todayTag}.xlsx`,
    });
    showToast('success', `Export ໃບແຈ້ງໜ້າຮ້ານທັງໝົດ (${itemsWithTime.length} ລາຍການ) ສຳເລັດ!`);
  };

  // Export Template 2: Store Recheck Notice (Only items added/updated within 30 days)
  const handleExportStoreRecheck30Days = async () => {
    const baseList = selectedItems.length > 0 ? selectedItems : filteredList;
    const recentItems = baseList
      .map(item => ({ item, timeInfo: formatAddedTimeAndAge(item.updatedAt) }))
      .filter(({ timeInfo }) => timeInfo && timeInfo.diffDays <= 30)
      .sort((a, b) => a.timeInfo.diffDays - b.timeInfo.diffDays);

    if (recentItems.length === 0) {
      showToast('error', 'ບໍ່ພົບຂໍ້ມູນທີ່ເພີ່ມບໍ່ເກີນ 30 ມື້ (1 ເດືອນ) ສຳລັບ Export');
      return;
    }

    const todayTag = new Date().toISOString().split('T')[0];
    await exportStoreRecheckWorkbook({
      itemsWithTime: recentItems,
      titleText: `ໃບແຈ້ງໜ້າຮ້ານກວດສອບສິນຄ້າຄືນ (ຂໍ້ມູນບໍ່ເກີນ 30 ມື້) — ສາຂາ ${selectedBranch}`,
      sheetName: 'Store Recheck <=30d',
      fileName: `Store_Recheck_30Days_${selectedBranch}_${todayTag}.xlsx`,
    });
    showToast('success', `Export ໃບແຈ້ງໜ້າຮ້ານ (${recentItems.length} ລາຍການ, ≤ 30 ມື້) ສຳເລັດ!`);
  };

  // Copy list to clipboard
  const handleCopyBarcodes = () => {
    const text = filteredList.map(i => `${i.barcode}\t${i.location}\t${i.itemName}`).join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Toggle row selection for bulk delete
  const toggleSelectRow = (item) => {
    const key = getRowKey(item);
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allFilteredSelected =
    filteredList.length > 0 && filteredList.every(item => selectedKeys.has(getRowKey(item)));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedKeys(prev => {
        const next = new Set(prev);
        filteredList.forEach(item => next.delete(getRowKey(item)));
        return next;
      });
    } else {
      setSelectedKeys(prev => {
        const next = new Set(prev);
        filteredList.forEach(item => next.add(getRowKey(item)));
        return next;
      });
    }
  };

  const selectedItems = useMemo(
    () => filteredList.filter(item => selectedKeys.has(getRowKey(item))),
    [filteredList, selectedKeys]
  );

  // Execute delete for single item or bulk items from Supabase
  const executeDelete = async () => {
    if (!confirmTarget) return;
    const targets = confirmTarget.mode === 'single' ? [confirmTarget.item] : confirmTarget.items;
    if (!targets || targets.length === 0) {
      setConfirmTarget(null);
      return;
    }

    const isBulk = confirmTarget.mode === 'bulk';
    if (isBulk) setIsBulkDeleting(true);
    else setDeletingKey(getRowKey(targets[0]));

    try {
      const whIds = targets.filter(i => i.source === 'warehouse').map(i => i.sourceId).filter(Boolean);
      const storeIds = targets.filter(i => i.source === 'store').map(i => i.sourceId).filter(Boolean);

      if (whIds.length > 0) {
        const { error: whDelErr } = await supabase
          .from('location_inventory')
          .delete()
          .in('id', whIds)
          .eq('branch_id', selectedBranch);
        if (whDelErr) throw whDelErr;
      }

      if (storeIds.length > 0) {
        const { error: storeDelErr } = await supabase
          .from('store_inventory')
          .delete()
          .in('id', storeIds)
          .eq('branch_id', selectedBranch);
        if (storeDelErr) throw storeDelErr;
      }

      const deletedKeySet = new Set(targets.map(getRowKey));
      setRawData(prev => prev.filter(item => !deletedKeySet.has(getRowKey(item))));
      setSelectedKeys(prev => {
        const next = new Set(prev);
        deletedKeySet.forEach(k => next.delete(k));
        return next;
      });

      showToast('success', `ລຶບຂໍ້ມູນສຳເລັດ ${targets.length} ລາຍການ`);
    } catch (err) {
      console.error('Error deleting barcode record(s):', err);
      showToast('error', `ລຶບບໍ່ສຳເລັດ: ${err.message}`);
    } finally {
      setDeletingKey(null);
      setIsBulkDeleting(false);
      setConfirmTarget(null);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Top Bar Header */}
      <header className="px-6 py-4 border-b border-slate-800 bg-slate-900/60 backdrop-blur-md flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Return"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-white tracking-wide">
                Barcode &amp; Inventory Integrity Inspector
              </h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                AUDIT ENGINE
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Audit invalid, malformed, or non-13 digit barcodes across warehouse and store front inventories.
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3">
          <button
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleCopyBarcodes}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copied ? 'Copied!' : 'Copy List'}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu(v => !v)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>Export Excel</span>
              <ChevronDown size={13} />
            </button>

            {showExportMenu && (
              <div
                className="absolute right-0 mt-2 w-80 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1.5 z-50"
                onMouseLeave={() => setShowExportMenu(false)}
              >
                <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  ເລືອກ Template Export
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportStoreRecheck30Days();
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-800 transition-colors cursor-pointer space-y-0.5"
                >
                  <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Store size={13} />
                    <span>ໃບແຈ້ງໜ້າຮ້ານກວດຄືນ (≤ 30 ມື້)</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    ສະເພາະຂໍ້ມູນບໍ່ເກີນ 1 ເດືອນ · ບອກຜູ້ເພີ່ມ, ວັນທີ, ກີ່ມື້ແລ້ວ, ຈຳນວນ + ຊ່ອງຢືນຢັນລຶບ/ເພີ່ມໃໝ່
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleExportExcel();
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-800/80 space-y-0.5"
                >
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <FileSpreadsheet size={13} />
                    <span>ລາຍງານກວດສອບທັງໝົດ (Standard Audit)</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Export ທຸກລາຍການທີ່ກຳລັງສະແດງຢູ່ ({filteredList.length} ແຖວ)
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Container - Full Screen Width */}
      <div className="p-6 w-full space-y-6 flex-1 flex flex-col">
        {/* Filters Toolbar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 p-4 rounded-xl bg-slate-900 border border-slate-800 shadow-sm">
          {/* Branch Picker */}
          <div className="md:col-span-4 space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-400 flex items-center gap-1.5">
              <Building2 size={13} className="text-cyan-400" />
              Target Branch (ເລືອກສາຂາ)
            </label>
            <div className="relative">
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="w-full h-10 px-3 pr-8 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white font-medium focus:border-cyan-400 focus:outline-none appearance-none cursor-pointer"
              >
                {BRANCH_OPTIONS.map(b => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>
          </div>

          {/* Scope Toggle */}
          <div className="md:col-span-4 space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-400 flex items-center gap-1.5">
              <Layers size={13} className="text-cyan-400" />
              Inventory Scope (ສາງ / ໜ້າຮ້ານ)
            </label>
            <div className="flex h-10 p-1 rounded-lg bg-slate-950 border border-slate-700">
              <button
                onClick={() => setScope('both')}
                className={`flex-1 text-xs font-medium rounded-md transition-all ${
                  scope === 'both' ? 'bg-slate-800 text-white font-bold shadow' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All (ທັງສອງ)
              </button>
              <button
                onClick={() => setScope('warehouse')}
                className={`flex-1 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 ${
                  scope === 'warehouse' ? 'bg-slate-800 text-cyan-300 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Warehouse size={13} />
                <span>ສາງ</span>
              </button>
              <button
                onClick={() => setScope('store')}
                className={`flex-1 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1 ${
                  scope === 'store' ? 'bg-slate-800 text-amber-300 font-bold shadow' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Store size={13} />
                <span>ໜ້າຮ້ານ</span>
              </button>
            </div>
          </div>

          {/* Search Box */}
          <div className="md:col-span-4 space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-400 flex items-center gap-1.5">
              <Search size={13} className="text-cyan-400" />
              Search Filter
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Search Barcode, Name, Location..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            </div>
          </div>
        </div>

        {/* Statistical Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <button
            onClick={() => setFilterType('all_issues')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'all_issues'
                ? 'bg-rose-950/40 border-rose-500 ring-1 ring-rose-500'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-400 uppercase">ລວມທີ່ຜິດປົກກະຕິ</div>
            <div className="text-xl font-bold text-rose-400 mt-1">{stats.issuesTotal}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">ຕ້ອງໄດ້ກວດສອບ</div>
          </button>

          <button
            onClick={() => setFilterType('new_item')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'new_item'
                ? 'bg-sky-950/50 border-sky-400 ring-1 ring-sky-400'
                : 'bg-slate-900 border-slate-800 hover:border-sky-700/70'
            }`}
          >
            <div className="text-[10px] font-mono text-sky-300 uppercase flex items-center gap-1">
              <Sparkles size={11} />
              <span>New Item / N/A</span>
            </div>
            <div className="text-xl font-bold text-sky-400 mt-1">{stats.newItemCount}</div>
            <div className="text-[10px] text-slate-400 mt-0.5">ແກ້ຊື່ຈາກ mr_kim_catalog</div>
          </button>

          <button
            onClick={() => setFilterType('not_13')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'not_13'
                ? 'bg-amber-950/40 border-amber-500 ring-1 ring-amber-500'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-400 uppercase">ບໍ່ຄົບ 13 ຫຼັກ</div>
            <div className="text-xl font-bold text-amber-400 mt-1">{stats.not13Count}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">ສັ້ນ ຫຼື ຍາວເກີນໄປ</div>
          </button>

          <button
            onClick={() => setFilterType('contains_non_digits')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'contains_non_digits'
                ? 'bg-purple-950/40 border-purple-500 ring-1 ring-purple-500'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-400 uppercase">ມີຕົວອັກສອນປົນ</div>
            <div className="text-xl font-bold text-purple-400 mt-1">{stats.nonNumericCount}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">ມີຕົວໜັງສື/ສັນຍາລັກ</div>
          </button>

          <button
            onClick={() => setFilterType('empty')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'empty'
                ? 'bg-red-950/40 border-red-500 ring-1 ring-red-500'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-400 uppercase">ບໍ່ມີບາໂຄ້ດ</div>
            <div className="text-xl font-bold text-red-400 mt-1">{stats.emptyCount}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">ຄ່າວ່າງເປົ່າ (Null)</div>
          </button>

          <button
            onClick={() => setFilterType('valid')}
            className={`p-3 rounded-xl border text-left transition-all ${
              filterType === 'valid'
                ? 'bg-emerald-950/40 border-emerald-500 ring-1 ring-emerald-500'
                : 'bg-slate-900 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-400 uppercase">ຖືກຕ້ອງ 13 ຫຼັກ</div>
            <div className="text-xl font-bold text-emerald-400 mt-1">{stats.validCount}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">ມາດຕະຖານ EAN-13</div>
          </button>

          <div className="p-3 rounded-xl border bg-slate-900 border-slate-800">
            <div className="text-[10px] font-mono text-slate-400 uppercase">Total Inspected</div>
            <div className="text-xl font-bold text-slate-200 mt-1">{stats.total}</div>
            <div className="text-[10px] text-slate-500 mt-0.5">Rows in {selectedBranch}</div>
          </div>
        </div>

        {/* New Item / N/A Auto-Fix Bar (mr_kim_catalog ONLY: Lao -> Eng, fill empty Cat1/Cat2 only) */}
        {filterType === 'new_item' && (
          <div className="p-4 rounded-xl bg-gradient-to-r from-sky-950/70 via-slate-900 to-indigo-950/70 border border-sky-500/40 flex flex-wrap items-center justify-between gap-4 shadow-lg">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
                <Sparkles size={16} className="text-sky-400" />
                <span>ແກ້ໄຂຊື່ "New Item / N/A" ຈາກ mr_kim_catalog (ລາວ → ອັງກິດ)</span>
              </div>
              <p className="text-xs text-slate-400">
                ຄົ້ນຫາຈາກ <code className="text-cyan-300">mr_kim_catalog</code> (ໃຊ້ <code className="text-emerald-300">item_name_lao</code> ກ່ອນ, ຖ້າວ່າງໃຊ້ <code className="text-amber-300">item_name_eng</code>) + ເຕີມ Category 1/2 ສະເພາະຊ່ອງທີ່ຍັງວ່າງເທົ່ານັ້ນ (ບໍ່ທັບຄ່າເດີມ)
              </p>
              {hasSearchedNames && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono">
                  <span className="px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700/60">
                    🇱🇦 ຊື່ລາວ: {nameMatchStats.fromLao} ແຖວ
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/60">
                    🇬🇧 ຊື່ອັງກິດ: {nameMatchStats.fromEng} ແຖວ
                  </span>
                  <span className="px-2 py-0.5 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-700/60">
                    📂 ເຕີມ Cat ວ່າງ: {nameMatchStats.catFillCount} ແຖວ
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    ❌ ບໍ່ພົບ: {nameMatchStats.unmatched} ແຖວ
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleLookupNewItemNames}
                disabled={isLookingUpNames || isUpdatingNames || newItemRows.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow transition cursor-pointer disabled:opacity-50"
              >
                {isLookingUpNames ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                <span>{isLookingUpNames ? 'ກຳລັງຄົ້ນຫາ...' : '1. ຄົ້ນຫາຊື່ຈາກ mr_kim_catalog'}</span>
              </button>

              {hasSearchedNames && nameMatchStats.updatableRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => applyNameUpdates(nameMatchStats.updatableRows)}
                  disabled={isUpdatingNames || isLookingUpNames}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow transition cursor-pointer disabled:opacity-50"
                >
                  {isUpdatingNames ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>
                    {isUpdatingNames
                      ? `ກຳລັງອັບເດດ ${updateProgress.done}/${updateProgress.total}...`
                      : `2. ອັບເດດທັງໝົດ (${nameMatchStats.updatableRows.length} ແຖວ)`}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Results Table */}
        <div className="flex-1 rounded-xl bg-slate-900 border border-slate-800 overflow-hidden flex flex-col shadow-lg">
          {/* Table Header Controls */}
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <span>Showing</span>
              <span className="font-mono font-bold text-white">{filteredList.length}</span>
              <span>items</span>
              {filterType !== 'all_issues' && (
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300">
                  Filter: {filterType}
                </span>
              )}
              {selectedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmTarget({ mode: 'bulk', items: selectedItems })}
                  disabled={isBulkDeleting}
                  className="ml-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isBulkDeleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  <span>ລຶບທີ່ເລືອກ ({selectedItems.length})</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {statusToast && (
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    statusToast.type === 'success'
                      ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                      : 'bg-rose-950/70 text-rose-300 border-rose-700/60'
                  }`}
                >
                  {statusToast.text}
                </span>
              )}

              <button
                type="button"
                onClick={fetchData}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={handleCopyBarcodes}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
              >
                {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copied ? 'Copied!' : 'Copy List'}</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowTableExportMenu(v => !v)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md transition-colors cursor-pointer"
                >
                  <Download size={13} />
                  <span>Export Excel</span>
                  <ChevronDown size={13} />
                </button>

                {showTableExportMenu && (
                  <div
                    className="absolute right-0 mt-2 w-80 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1.5 z-50"
                    onMouseLeave={() => setShowTableExportMenu(false)}
                  >
                    <div className="px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-800">
                      ເລືອກ Template Export
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTableExportMenu(false);
                        handleExportStoreRecheck30Days();
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-800 transition-colors cursor-pointer space-y-0.5"
                    >
                      <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                        <Store size={13} />
                        <span>ໃບແຈ້ງໜ້າຮ້ານກວດຄືນ (≤ 30 ມື້)</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        ສະເພາະຂໍ້ມູນບໍ່ເກີນ 1 ເດືອນ · ບອກຜູ້ເພີ່ມ, ວັນທີ, ກີ່ມື້ແລ້ວ, ຈຳນວນ + ຊ່ອງຢືນຢັນລຶບ/ເພີ່ມໃໝ່
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowTableExportMenu(false);
                        handleExportExcel();
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-800 transition-colors cursor-pointer border-t border-slate-800/80 space-y-0.5"
                    >
                      <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                        <FileSpreadsheet size={13} />
                        <span>ໃບແຈ້ງໜ້າຮ້ານກວດຄືນ (ທັງໝົດ)</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        ຮູບແບບດຽວກັນ · Export ທຸກລາຍການທີ່ກຳລັງສະແດງ ({filteredList.length} ແຖວ)
                      </div>
                    </button>
                  </div>
                )}
              </div>

              <div className="hidden sm:block text-[11px] font-mono text-slate-500">
                Auto-Audit Protocol active
              </div>
            </div>
          </div>

          {/* Table Body */}
          <div className="flex-1 overflow-auto max-h-[600px]">
            {loading ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 text-slate-400">
                <RefreshCw size={24} className="animate-spin text-cyan-400" />
                <p className="text-sm font-mono">Auditing database records for {selectedBranch}...</p>
              </div>
            ) : filteredList.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center gap-2 text-slate-500">
                <CheckCircle2 size={32} className="text-emerald-500/80" />
                <p className="text-sm font-medium text-slate-300">No matching barcode anomalies found.</p>
                <p className="text-xs">All records under current criteria passed validation.</p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-slate-400 font-mono z-10">
                  <tr>
                    <th className="py-3 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-900 accent-rose-500 cursor-pointer"
                        title="Select all visible"
                      />
                    </th>
                    <th className="py-3 px-4 w-12 text-center">#</th>
                    <th className="py-3 px-4 w-28">Source</th>
                    <th className="py-3 px-4 w-44">Barcode</th>
                    <th className="py-3 px-4 w-20 text-center">ຫຼັກ</th>
                    <th className="py-3 px-4 w-56">ລາຍລະອຽດທີ່ຜິດປົກກະຕິ (Detected Anomaly)</th>
                    <th className="py-3 px-4 min-w-[160px]">ຊື່ສິນຄ້າ (Item Description)</th>
                    <th className="py-3 px-3 w-24 text-center">ຈັດການ (Delete)</th>
                    <th className="py-3 px-4 w-28">ພິກັດ (Location)</th>
                    <th className="py-3 px-4 w-28">Tag (ໜ້າຮ້ານ)</th>
                    <th className="py-3 px-4 w-20 text-center">Max Qty</th>
                    <th className="py-3 px-4 w-20 text-right">ຈຳນວນ</th>
                    <th className="py-3 px-4 w-36">ແກ້ໄຂລ່າສຸດໂດຍ (Updated By)</th>
                    <th className="py-3 px-4 w-48">ເວລາເພີ່ມ / ອາຍຸ (Added Time)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-sans">
                  {filteredList.slice(0, displayLimit).map((item, idx) => {
                    const rowKey = getRowKey(item);
                    const isSelected = selectedKeys.has(rowKey);
                    const isRowDeleting = deletingKey === rowKey;
                    return (
                    <tr
                      key={rowKey}
                      className={`hover:bg-slate-800/50 transition-colors group ${isSelected ? 'bg-rose-950/20' : ''}`}
                    >
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(item)}
                          className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-900 accent-rose-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono text-slate-500">
                        {idx + 1}
                      </td>

                      {/* Source badge */}
                      <td className="py-2.5 px-4 font-mono">
                        {item.source === 'warehouse' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-cyan-950/60 text-cyan-300 border border-cyan-800/50">
                            <Warehouse size={11} />
                            <span>ສາງ</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] bg-amber-950/60 text-amber-300 border border-amber-800/50">
                            <Store size={11} />
                            <span>ໜ້າຮ້ານ</span>
                          </span>
                        )}
                      </td>

                      {/* Barcode */}
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-200">
                        {item.barcode ? (
                          <span className={item.isValid ? 'text-slate-300' : 'text-rose-300 bg-rose-950/40 px-1.5 py-0.5 rounded border border-rose-800/40'}>
                            {item.barcode}
                          </span>
                        ) : (
                          <span className="text-red-400 italic font-mono">(ຫວ່າງເປົ່າ / Null)</span>
                        )}
                      </td>

                      {/* Length */}
                      <td className="py-2.5 px-4 text-center font-mono">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                          item.barcode.length === 13
                            ? 'text-slate-400'
                            : 'text-amber-400 bg-amber-950/60 font-bold'
                        }`}>
                          {item.barcode.length}
                        </span>
                      </td>

                      {/* Detected Issues */}
                      <td className="py-2.5 px-4">
                        {item.isValid ? (
                          <span className="text-emerald-400 flex items-center gap-1 text-[11px]">
                            <CheckCircle2 size={12} />
                            <span>
                              {item.isInMasterData
                                ? 'ພົບໃນ Master Data (ຜ່ານອັດຕະໂນມັດ)'
                                : item.isWhitelisted && (item.barcode.length !== 13 || /\D/.test(item.barcode))
                                  ? 'ສິນຄ້າມີຊື່ແທ້ (ບາໂຄ້ດສະເພາະ)'
                                  : 'ປົກກະຕິ (ຖືກຕ້ອງ 13 ຫຼັກ)'}
                            </span>
                          </span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {item.issues.map((iss, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 text-[11px] text-rose-300"
                              >
                                <AlertTriangle size={11} className="text-rose-400 shrink-0" />
                                <span>{iss.label}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      {/* Item Name + Auto-Resolved Preview */}
                      <td className="py-2.5 px-4 text-slate-200 max-w-[320px]">
                        {(() => {
                          const match = item.isPlaceholderName && item.barcode ? nameLookupMap[item.barcode] : null;
                          if (match?.newName) {
                            const fillCat1 = isEmptyCategory(item.cat1) && !isEmptyCategory(match.cat1) ? match.cat1 : '';
                            const fillCat2 = isEmptyCategory(item.cat2) && !isEmptyCategory(match.cat2) ? match.cat2 : '';
                            return (
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[10px] text-slate-500 line-through">{item.itemName}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                                      match.lang === 'LAO'
                                        ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                                        : 'bg-amber-950/70 text-amber-300 border-amber-700/60'
                                    }`}
                                  >
                                    📚 mr_kim ({match.lang})
                                  </span>
                                </div>
                                <div className="text-emerald-300 font-semibold truncate" title={match.newName}>
                                  → {match.newName}
                                </div>
                                {(fillCat1 || fillCat2) && (
                                  <div className="text-[10px] font-mono text-cyan-300/90 truncate">
                                    +{[fillCat1, fillCat2].filter(Boolean).join(' / ')}
                                  </div>
                                )}
                              </div>
                            );
                          }
                          if (filterType === 'new_item' && hasSearchedNames && item.isPlaceholderName) {
                            return (
                              <div className="flex flex-col gap-0.5">
                                <span className="text-slate-300">{item.itemName}</span>
                                <span className="text-[10px] text-slate-500">❌ ບໍ່ພົບໃນ mr_kim_catalog</span>
                              </div>
                            );
                          }
                          return (
                            <div className="truncate" title={item.itemName}>
                              {item.itemName}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Actions (Update Name + Delete) */}
                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {item.isPlaceholderName && item.barcode && nameLookupMap[item.barcode]?.newName && (
                            <button
                              type="button"
                              onClick={() =>
                                applyNameUpdates(
                                  [{ row: item, match: nameLookupMap[item.barcode] }],
                                  rowKey
                                )
                              }
                              disabled={updatingRowKey === rowKey || isUpdatingNames}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-700/60 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50"
                              title={`ອັບເດດຊື່ເປັນ: ${nameLookupMap[item.barcode].newName}`}
                            >
                              {updatingRowKey === rowKey ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Check size={12} />
                              )}
                              <span>ອັບເດດ</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmTarget({ mode: 'single', item })}
                            disabled={isRowDeleting || isBulkDeleting}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/60 hover:border-rose-500 text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50"
                            title={`ລຶບລາຍການນີ້ອອກຈາກ ${item.source === 'warehouse' ? 'location_inventory' : 'store_inventory'}`}
                          >
                            {isRowDeleting ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Trash2 size={12} />
                            )}
                            <span>ລຶບ</span>
                          </button>
                        </div>
                      </td>

                      {/* Location */}
                      <td className="py-2.5 px-4 font-mono text-cyan-300">
                        {item.location}
                      </td>

                      {/* Product Tag */}
                      <td className="py-2.5 px-4">
                        {item.productTag && item.productTag !== '-' ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-950/60 text-purple-300 border border-purple-800/40">
                            {item.productTag}
                          </span>
                        ) : (
                          <span className="text-slate-600 font-mono text-[11px]">-</span>
                        )}
                      </td>

                      {/* Max Qty */}
                      <td className="py-2.5 px-4 text-center font-mono text-slate-300">
                        {item.maxQty !== '-' ? (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 text-[11px]">
                            {item.maxQty}
                          </span>
                        ) : (
                          <span className="text-slate-600 text-[11px]">-</span>
                        )}
                      </td>

                      {/* Qty */}
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-200">
                        {item.qty}
                      </td>

                      {/* Updated By */}
                      <td className="py-2.5 px-4">
                        {item.updatedBy && item.updatedBy !== '-' ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-200 border border-slate-700 font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
                            {item.updatedBy}
                          </span>
                        ) : (
                          <span className="text-slate-600 font-mono text-[11px]">-</span>
                        )}
                      </td>

                      {/* Added Time & Age (Days since added/updated) */}
                      <td className="py-2.5 px-4">
                        {(() => {
                          const timeInfo = formatAddedTimeAndAge(item.updatedAt);
                          if (!timeInfo) {
                            return <span className="text-slate-600 font-mono text-[11px]">-</span>;
                          }
                          const ageBadgeClass =
                            timeInfo.diffDays === 0
                              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
                              : timeInfo.diffDays <= 7
                                ? 'bg-amber-950/70 text-amber-300 border-amber-700/60'
                                : 'bg-rose-950/70 text-rose-300 border-rose-700/60';
                          return (
                            <div className="flex flex-col gap-1">
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300">
                                <Clock size={11} className="text-cyan-400 shrink-0" />
                                {timeInfo.dateTimeText}
                              </span>
                              <span className={`inline-flex items-center w-fit px-2 py-0.5 rounded text-[10px] font-bold border ${ageBadgeClass}`}>
                                {timeInfo.ageLabel}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {!loading && filteredList.length > displayLimit && (
              <div className="p-3 border-t border-slate-800 bg-slate-950/60 flex items-center justify-center gap-3 text-xs">
                <span className="text-slate-400">
                  ສະແດງ {displayLimit} / {filteredList.length} ແຖວ
                </span>
                <button
                  type="button"
                  onClick={() => setDisplayLimit(prev => prev + 300)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold transition cursor-pointer"
                >
                  ໂຫຼດເພີ່ມ +300
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayLimit(filteredList.length)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition cursor-pointer"
                >
                  ສະແດງທັງໝົດ
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isBulkDeleting && !deletingKey && setConfirmTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-rose-500/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-rose-950/30">
              <div className="flex items-center gap-2.5 text-rose-300">
                <Trash2 size={18} className="text-rose-400" />
                <h3 className="text-sm font-bold">ຢືນຢັນການລຶບຂໍ້ມູນ (Confirm Delete)</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={isBulkDeleting || !!deletingKey}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-300">
              {confirmTarget.mode === 'single' ? (
                <>
                  <p className="text-slate-200 font-medium">
                    ທ່ານຕ້ອງການລຶບລາຍການນີ້ອອກຈາກຖານຂໍ້ມູນແທ້ບໍ?
                  </p>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 font-mono">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Barcode:</span>
                      <span className="text-rose-300 font-bold break-all text-right">
                        {confirmTarget.item.barcode || '(ຫວ່າງເປົ່າ / Null)'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Location:</span>
                      <span className="text-cyan-300">{confirmTarget.item.location}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Source:</span>
                      <span className="text-amber-300">{confirmTarget.item.sourceLabel}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Qty:</span>
                      <span className="text-slate-200">{confirmTarget.item.qty}</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-slate-200 font-medium">
                    ທ່ານຕ້ອງການລຶບທັງໝົດ{' '}
                    <span className="text-rose-400 font-bold">{confirmTarget.items.length} ລາຍການ</span>{' '}
                    ທີ່ເລືອກໄວ້ອອກຈາກຖານຂໍ້ມູນແທ້ບໍ?
                  </p>
                  <div className="max-h-36 overflow-y-auto p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1 font-mono text-[11px]">
                    {confirmTarget.items.map(it => (
                      <div key={getRowKey(it)} className="flex justify-between gap-2 text-slate-300">
                        <span className="text-rose-300 truncate">{it.barcode || '(Empty)'}</span>
                        <span className="text-cyan-300 shrink-0">{it.location}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <p className="text-[11px] text-rose-400/90">
                ⚠️ ການລຶບນີ້ຈະລຶບອອກຈາກ Supabase ຖາວອນ (ບໍ່ສາມາດກູ້ຄືນໄດ້)
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={isBulkDeleting || !!deletingKey}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="button"
                onClick={executeDelete}
                disabled={isBulkDeleting || !!deletingKey}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow transition cursor-pointer disabled:opacity-50"
              >
                {(isBulkDeleting || !!deletingKey) ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Trash2 size={14} />
                )}
                <span>ຢືນຢັນລຶບ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
