import React, { useState, useRef, useEffect, useMemo, useCallback, useDeferredValue } from 'react';
import { createPortal } from 'react-dom';
import {
    ChevronLeft, ChevronRight, Search, Download,
    Loader2, X, AlertTriangle, Database, MapPin,
    Edit2, Save, Filter, ChevronDown, CheckCircle,
    UploadCloud, FileSpreadsheet, Info, History, Clock,
    ArrowUpDown, FilterX, HelpCircle, Package, Calendar, User, RotateCw, Plus, Eye, EyeOff, ClipboardList, Sparkles, ScanLine, ZoomIn, CheckCircle2, Tag, Layers, Store, Boxes, Trash2, ShieldCheck
} from 'lucide-react';
import ExcelJS from 'exceljs';
import JoahLogo from '../../../assets/Joah.jpeg';
import { supabase } from '../../../utils/supabaseClient';
import { syncLocationResultsToSupabase, syncMasterDataToSupabase, fetchMasterFromSupabase, logInventoryHistory, logStoreInventoryHistory } from '../../../utils/supabaseSync';
import { readExcelFromUrl, sheetToJSON, readExcelFile } from '../../../utils/excelProcessor';
import databaseUrl from '../../../assets/DataBaseJoah.xlsx';
import { useToast } from '../../ui/ToastProvider';
import { useLanguage } from '../../../contexts/LanguageContext';
import AuditLogModal from '../../ui/AuditLogModal';
import BarcodeScannerModal from '../../ui/BarcodeScannerModal';
import LanguageWarningModal from '../../ui/LanguageWarningModal';
import { CATEGORY_RACK_RULES, getRackSuggestions, BRANCH_RACK_RULES, getBranchCategories, resolveBranchId } from '../../../utils/rackUtils';
import { isPhonthongStyleBranch } from '../../../utils/phonthongRackRules';
import { getCrossBranchShortCode, getCrossBranchTargetBranch } from '../../../utils/crossBranchRequest';
import barcodeNotCorrectSound from '../../../assets/Sound/Barcodenotcorrect.wav';
import { useLowStock } from '../../../contexts/LowStockContext';
import { buildImageUrl } from '../../../utils/productImageUtils';

// Feature Components
import StoreEditPanel from './StoreEditPanel';
import DiagnosticPanel from '../inventory/DiagnosticPanel';
import StoreQuickAddPanel from './StoreQuickAddPanel';
import StoreSalesLogModal from './StoreSalesLogModal';
import LocationInspector from '../inventory/LocationInspector';
import DeleteLocationRequestModal from './DeleteLocationRequestModal';
import DeleteRequestApprovalModal from '../../Tools/DeleteRequestApprovalModal';

const StoreResultTable = ({
    results, allResults = [], locationFilter, onLocationFilterChange, masterData, rawFile, locationSheetName, filterStatus,
    onFilterChange, dbSource, onRefresh, onUpdateRowQty, currentUser, currentBranch, onAddNewProduct, refreshTrigger,
    roCountsRefreshTrigger = 0, onOrderCountsSync, crossBranchStatusMap = {}, crossBranchTargetBranch
}) => {
    const { t } = useLanguage();
    const isPhonthong = isPhonthongStyleBranch(currentBranch) || isPhonthongStyleBranch(locationSheetName);
    const crossTargetName = crossBranchTargetBranch || getCrossBranchTargetBranch(currentBranch || locationSheetName);
    const crossTargetShort = getCrossBranchShortCode(crossTargetName);
    const { success, error: showError } = useToast();
    const { updateLowStock } = useLowStock();
    const [currentPage, setCurrentPage] = useState(1);
    const [searchTerm, setSearchTerm] = useState('');
    const [isExporting, setIsExporting] = useState(false);
    const [isSavingToCloud, setIsSavingToCloud] = useState(false);
    const [selectedRow, setSelectedRow] = useState(null);
    const [isUpdating, setIsUpdating] = useState(false);
    const [editQty, setEditQty] = useState('');
    const [editLocation, setEditLocation] = useState('');
    const [editCat1, setEditCat1] = useState('');
    const [editCat2, setEditCat2] = useState('');
    const [editReason, setEditReason] = useState('');
    const [editTag, setEditTag] = useState('');
    const [editMaxQty, setEditMaxQty] = useState('');
    const [mergeAmount, setMergeAmount] = useState(''); // New state for pending merge amount
    const [employeeName, setEmployeeName] = useState(localStorage.getItem('joah_employee_name') || '');
    const [showExportDropdown, setShowExportDropdown] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [historyData, setHistoryData] = useState([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    const [diagnosticRow, setDiagnosticRow] = useState(null);
    const [showQuickAdd, setShowQuickAdd] = useState(false);
    const [isSavingQuickAdd, setIsSavingQuickAdd] = useState(false);
    const isSavingQuickAddRef = useRef(false);
    const [showScanner, setShowScanner] = useState(false);
    const [showLanguageWarning, setShowLanguageWarning] = useState(false);
    const [showLocationFilter, setShowLocationFilter] = useState(false);
    const [locationSearchTerm, setLocationSearchTerm] = useState('');
    const locationFilterRef = useRef(null);
    const searchInputRef = useRef(null); // 🆕 Ref for the main search/barcode input

    // Quick Price / Product Inspector Modal State
    const [quickPriceProduct, setQuickPriceProduct] = useState(null);
    const [isLoadingQuickPrice, setIsLoadingQuickPrice] = useState(false);
    const [zoomImage, setZoomImage] = useState(false);

    // 🆕 State for Physical Count (ນັບຈິງ) & Variance (ສ່ວນຕ່າງ)
    const [editingPhysicalBarcode, setEditingPhysicalBarcode] = useState(null);
    const [physicalCounts, setPhysicalCounts] = useState({}); // { [barcode]: number }

    // 🆕 State for Order Qty (ຈຳນວນສັ່ງ Double-click) & Manual RO Clear Modal
    const [editingOrderBarcode, setEditingOrderBarcode] = useState(null);
    const [orderCounts, setOrderCounts] = useState({}); // { [barcode]: number }
    const [showResetRoModal, setShowResetRoModal] = useState(false);
    const [isResettingRo, setIsResettingRo] = useState(false);

    // 🆕 Location Delete Request & Admin Approval Queue States
    const isAdminUser = typeof currentUser === 'object' && (currentUser?.role === 'HQ' || currentUser?.role === 'admin');
    const [deleteReportTarget, setDeleteReportTarget] = useState(null);
    const [showDeleteApprovalModal, setShowDeleteApprovalModal] = useState(false);
    const [pendingDeleteRowIds, setPendingDeleteRowIds] = useState(() => new Set());
    const [pendingDeleteTotalCount, setPendingDeleteTotalCount] = useState(0);

    const activeDeleteRequester = useMemo(() => {
        if (currentUser && typeof currentUser === 'object') {
            return currentUser.id
                ? `${currentUser.name || 'Store Staff'} (${currentUser.id})`
                : (currentUser.name || 'Store Staff');
        }
        return employeeName || localStorage.getItem('joah_employee_name') || 'Store Staff';
    }, [currentUser, employeeName]);

    // ── 🆕 Load persistent store_ro_counts from Supabase for Phonthong ──
    const targetBranch = currentBranch || locationSheetName || 'ໂພນຕ້ອງ';

    // ── 🆕 Sync Pending Location Delete Requests (Live Badge + Duplicate Prevention) ──
    const fetchPendingDeleteRequests = useCallback(async () => {
        if (dbSource !== 'supabase') return;
        try {
            const { data, error } = await supabase
                .from('location_delete_requests')
                .select('target_row_id, branch_id')
                .eq('source_table', 'store_inventory')
                .eq('status', 'pending');

            if (error) {
                // Ignore cleanly if SQL table hasn't been created yet
                return;
            }

            const rows = data || [];
            setPendingDeleteTotalCount(rows.length);
            const branchIds = new Set();
            rows.forEach((item) => {
                if (!targetBranch || item.branch_id === targetBranch) {
                    branchIds.add(String(item.target_row_id));
                }
            });
            setPendingDeleteRowIds(branchIds);
        } catch {
            // Silent fail if table not ready
        }
    }, [dbSource, targetBranch]);

    useEffect(() => {
        if (dbSource !== 'supabase') return;
        fetchPendingDeleteRequests();

        const channel = supabase
            .channel(`store_del_req_badge_${targetBranch || 'all'}`)
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'location_delete_requests' },
                () => {
                    fetchPendingDeleteRequests();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [dbSource, targetBranch, fetchPendingDeleteRequests]);

    useEffect(() => {
        if (!isPhonthong) return;

        const loadRoCounts = async () => {
            try {
                const { data, error } = await supabase
                    .from('store_ro_counts')
                    .select('barcode_no, physical_count, order_qty')
                    .eq('branch_id', targetBranch);

                if (error) {
                    console.error('Error fetching store_ro_counts:', error);
                    return;
                }

                if (data) {
                    const physMap = {};
                    const orderMap = {};
                    data.forEach(item => {
                        const bc = String(item.barcode_no || '').trim();
                        if (bc) {
                            if (item.physical_count !== null && item.physical_count !== undefined) {
                                physMap[bc] = Number(item.physical_count);
                            }
                            if (item.order_qty !== null && item.order_qty !== undefined) {
                                orderMap[bc] = Number(item.order_qty);
                            }
                        }
                    });
                    setPhysicalCounts(physMap);
                    setOrderCounts(orderMap);
                }
            } catch (err) {
                console.error('loadRoCounts error:', err);
            }
        };

        loadRoCounts();
    }, [isPhonthong, targetBranch, refreshTrigger, roCountsRefreshTrigger]);

    useEffect(() => {
        if (typeof onOrderCountsSync === 'function') {
            onOrderCountsSync(orderCounts);
        }
    }, [orderCounts, onOrderCountsSync]);

    const roPopulatedStats = useMemo(() => {
        const physicalKeys = Object.keys(physicalCounts).filter(
            (bc) => physicalCounts[bc] !== undefined && physicalCounts[bc] !== null && physicalCounts[bc] !== ''
        );
        const orderKeys = Object.keys(orderCounts).filter(
            (bc) => orderCounts[bc] !== undefined && orderCounts[bc] !== null && orderCounts[bc] !== ''
        );
        const unique = new Set([...physicalKeys, ...orderKeys]);
        return {
            physicalCountTotal: physicalKeys.length,
            orderCountTotal: orderKeys.length,
            totalUnique: unique.size,
        };
    }, [physicalCounts, orderCounts]);

    const resolveRoActor = () => (
        employeeName ||
        (typeof currentUser === 'string' ? currentUser : currentUser?.name) ||
        `${targetBranch} Staff`
    );

    const saveRoCountField = async ({ field, setState, barcode, valStr, errorMsg }) => {
        const trimmed = valStr !== undefined && valStr !== null ? String(valStr).trim() : '';
        const numVal = trimmed === '' ? null : Number(trimmed);

        setState(prev => {
            const next = { ...prev };
            if (numVal === null) {
                delete next[barcode];
            } else {
                next[barcode] = numVal;
            }
            return next;
        });

        try {
            const payload = {
                branch_id: targetBranch,
                barcode_no: barcode,
                [field]: numVal,
                updated_by: resolveRoActor(),
                last_updated: new Date().toISOString()
            };

            const { error } = await supabase
                .from('store_ro_counts')
                .upsert(payload, { onConflict: 'branch_id, barcode_no' });

            if (error) {
                console.error(`Failed to upsert ${field}:`, error);
                showError(errorMsg);
            }
        } catch (err) {
            console.error(`Upsert ${field} error:`, err);
        }
    };

    // ── 🆕 Upsert Physical Count into Supabase (null if blank/empty) ──
    const handleSavePhysicalCount = (barcode, valStr) =>
        saveRoCountField({
            field: 'physical_count',
            setState: setPhysicalCounts,
            barcode,
            valStr,
            errorMsg: 'ບັນທຶກຄ່ານັບຕົວຈິງບໍ່ສຳເລັດ',
        });

    // ── 🆕 Upsert Order Qty into Supabase (null if blank/empty) ──
    const handleSaveOrderCount = (barcode, valStr) =>
        saveRoCountField({
            field: 'order_qty',
            setState: setOrderCounts,
            barcode,
            valStr,
            errorMsg: 'ບັນທຶກຈຳນວນສັ່ງບໍ່ສຳເລັດ',
        });

    const handleResetRoCounts = async (mode) => {
        if (!targetBranch) return;
        setIsResettingRo(true);
        try {
            const now = new Date().toISOString();
            const updateMap = {
                order: { order_qty: null },
                physical: { physical_count: null },
                both: { physical_count: null, order_qty: null },
            };
            const fields = updateMap[mode] || updateMap.both;

            let q = supabase
                .from('store_ro_counts')
                .update({ ...fields, updated_by: resolveRoActor(), last_updated: now })
                .eq('branch_id', targetBranch);

            if (mode === 'order') q = q.not('order_qty', 'is', null);
            else if (mode === 'physical') q = q.not('physical_count', 'is', null);
            else q = q.or('physical_count.not.is.null,order_qty.not.is.null');

            const { error } = await q;
            if (error) throw error;

            if (mode === 'order' || mode === 'both') setOrderCounts({});
            if (mode === 'physical' || mode === 'both') setPhysicalCounts({});

            const labelMap = {
                order: 'ຈຳນວນສັ່ງ',
                physical: 'ຄ່ານັບຕົວຈິງ ແລະ ສ່ວນຕ່າງ',
                both: 'ຄ່ານັບຕົວຈິງ, ສ່ວນຕ່າງ ແລະ ຈຳນວນສັ່ງທັງໝົດ',
            };
            success(`✅ ລ້າງ${labelMap[mode] || labelMap.both} ສຳເລັດ!`);
            setShowResetRoModal(false);
        } catch (err) {
            console.error('Reset RO counts error:', err);
            showError('ລ້າງຄ່າ RO ບໍ່ສຳເລັດ: ' + err.message);
        } finally {
            setIsResettingRo(false);
        }
    };

    // --- Quick Price & Product Inspector ---
    const handleOpenQuickPrice = async (row) => {
        if (!row || !row.barcode) return;
        setIsLoadingQuickPrice(true);
        const barcode = String(row.barcode).trim();

        // 1. Initial data from store row
        let productInfo = {
            barcode: barcode,
            product_name: row.itemName || row.masterItemName || 'ສິນຄ້າບໍ່ມີຊື່',
            price: row.price || row.list_price || 0,
            image_url: buildImageUrl(barcode),
            rackLocation: row.racks && row.racks.length > 0 ? row.racks.map(r => r.rackLocation).join(', ') : (row.rackLocation || '-'),
            category1: row.category1 || '-',
            category2: row.category2 || '-',
            qty: row.qty ?? 0,
            shopQty: barcodeTotals ? (barcodeTotals[barcode] || 0) : (row.qty || 0),
            warehouseQty: row.warehouseQty ?? 0,
            dcQty: row.dcQty ?? 0
        };

        setQuickPriceProduct(productInfo);

        // 2. Fetch realtime data from Supabase price_checker table
        try {
            const { data } = await supabase
                .from('price_checker')
                .select('barcode, product_name, price, image_url, updated_at')
                .eq('barcode', barcode)
                .maybeSingle();

            if (data) {
                setQuickPriceProduct(prev => ({
                    ...prev,
                    product_name: data.product_name || prev.product_name,
                    price: data.price !== undefined && data.price !== null ? data.price : prev.price,
                    image_url: data.image_url || prev.image_url,
                    updated_at: data.updated_at
                }));
            }
        } catch (err) {
            console.warn('Failed to fetch from price_checker:', err);
        } finally {
            setIsLoadingQuickPrice(false);
        }
    };

    const formatLaoPrice = (price) => {
        if (price === undefined || price === null) return '0';
        return new Intl.NumberFormat('lo-LA', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(price);
    };

    // 🆕 Auto-select search term when Quick Add panel closes
    useEffect(() => {
        if (!showQuickAdd && searchInputRef.current && searchInputRef.current.value) {
            // Wait a tiny bit for the panel to transition out
            setTimeout(() => {
                if (searchInputRef.current) {
                    searchInputRef.current.focus();
                    searchInputRef.current.select(); // ⚡ SPEEDRUN: Highlight existing barcode
                }
            }, 100);
        }
    }, [showQuickAdd]);

    // --- Helper: Extract & Filter Locations ---
    const uniqueLocations = useMemo(() => {
        if (!allResults) return [];

        // 1. Get all unique locations
        const locs = Array.from(new Set(allResults.map(r => r.rackLocation).filter(Boolean)));

        // 2. Filter by search term inside dropdown
        return locs
            .filter(loc => loc.toLowerCase().includes(locationSearchTerm.toLowerCase()))
            .sort();
    }, [allResults, locationSearchTerm]);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (locationFilterRef.current && !locationFilterRef.current.contains(event.target)) {
                setShowLocationFilter(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const [isRefreshing, setIsRefreshing] = useState(false); // State for skeleton loading

    // ─── SkeletonLoader (defined outside to avoid re-mount on every render) ──────
    const SkeletonLoader = () => (
        <div className="w-full space-y-4 animate-pulse px-2">
            {[...Array(6)].map((_, i) => (
                <div key={i} className="flex items-center gap-4 p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                    <div className="w-12 h-12 bg-slate-200 dark:bg-slate-800 rounded-xl"></div>
                    <div className="flex-1 space-y-3">
                        <div className="flex gap-4">
                            <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded-md w-1/4"></div>
                            <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded-md w-1/4"></div>
                        </div>
                        <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded-md w-1/2"></div>
                    </div>
                    <div className="w-24 h-10 bg-slate-200 dark:bg-slate-800 rounded-xl"></div>
                </div>
            ))}
        </div>
    );

    // --- Refresh Cooldown & Single Row Refresh Logic ---
    const [cooldownRemaining, setCooldownRemaining] = useState(0);
    const [refreshingRowId, setRefreshingRowId] = useState(null);

    useEffect(() => {
        if (cooldownRemaining > 0) {
            const timer = setInterval(() => setCooldownRemaining(prev => Math.max(0, prev - 1)), 1000);
            return () => clearInterval(timer);
        }
    }, [cooldownRemaining]);

    const handleManualRefresh = async () => {
        if (cooldownRemaining > 0) return;

        setIsRefreshing(true);
        await new Promise(r => setTimeout(r, 600)); // UX delay

        if (onRefresh) {
            await onRefresh({ skipMaster: true, silent: true }); // Avoid downloading Master if we can
        }

        setCooldownRemaining(3); // 3 seconds cooldown
        setIsRefreshing(false);
    };

    const refreshSingleRow = async (row) => {
        if (!row.barcode) return;
        setRefreshingRowId(row.id || row.barcode);
        try {
            await new Promise(r => setTimeout(r, 600)); // Add UX delay so the spin animation is clearly visible

            const branchToSave = currentBranch || currentUser?.branch_id || localStorage.getItem('joah_branch_id');
            let query = supabase.from('location_inventory')
                .select('id, barcode_no, qty, rack_location, category_1_actual, category_2_actual, uploaded_by, branch_id, updated_at')
                .eq('barcode_no', row.barcode);

            if (row.rackLocation) {
                query = query.eq('rack_location', row.rackLocation);
            }
            if (branchToSave && branchToSave !== 'All Branches') {
                query = query.eq('branch_id', branchToSave);
            }

            const { data, error } = await query.limit(1).maybeSingle();
            if (error) throw error;

            if (data && onUpdateRowQty) {
                onUpdateRowQty(row.rowIndex, { qty: data.qty || 0 });
                toast.success(`ອັບເດດ ${row.barcode} ສຳເລັດ!`);
            } else {
                toast.info(`ບໍ່ພົບການປ່ຽນແປງສຳລັບ ${row.barcode} ໃນฐานข้อมูล`);
            }
        } catch (err) {
            toast.error('ດຶງຂໍ້ມູນเฉพาะจุดผิດພາດ: ' + err.message);
        } finally {
            setRefreshingRowId(null);
        }
    };

    const [isFoundInMaster, setIsFoundInMaster] = useState(false);
    const [quickAddForm, setQuickAddForm] = useState({
        barcode_no: '',
        item_name: '',
        rack_location: localStorage.getItem('joah_last_rack_location') || '',
        category_1_actual: '',
        category_2_actual: '',
        qty: 0,
        max_qty: 0,
        product_tag: '',
        remarks: ''
    });
    // Ref to always access latest quickAddForm inside async callbacks (fixes stale closure)
    const quickAddFormRef = useRef(quickAddForm);
    useEffect(() => { quickAddFormRef.current = quickAddForm; }, [quickAddForm]);
    const [sortConfig, setSortConfig] = useState({ key: null, direction: 'asc' }); // New sort state
    const [optimisticItems, setOptimisticItems] = useState([]); // Optimistic UI for added items
    const [showSalesLogModal, setShowSalesLogModal] = useState(false); // Sales Movement Log Modal



    // --- Smart Automation Rules (Mapdata.MD - NEW FORMAT with Section Numbers) ---
    // Each location now has format: ZONE-LEVEL-SECTION (e.g., G01-L1-1, G01-L1-2, ...)


    const currentBranchRules = BRANCH_RACK_RULES[resolveBranchId(currentBranch)] || CATEGORY_RACK_RULES;
    const ALL_DISTINCT_ZONES = useMemo(() =>
        Array.from(new Set(Object.values(currentBranchRules).flatMap(group => group.flatMap(rule => rule.zones))))
        , [currentBranchRules]);

    // Auto-fill from Master Data when Barcode changes
    // Listen for external refresh trigger (Navbar Refresh)
    useEffect(() => {
        if (refreshTrigger) {
            setIsRefreshing(true);
            setTimeout(() => setIsRefreshing(false), 1000); // Show skeleton for at least 1s
        }
    }, [refreshTrigger]);

    // Keep onRefresh ref updated to avoid re-subscribing loop
    const onRefreshRef = useRef(onRefresh);
    useEffect(() => { onRefreshRef.current = onRefresh; }, [onRefresh]);

    // ── 🆕 Realtime Listener for Massive Imports ──
    useEffect(() => {
        const channel = supabase.channel('app_sync_signals_store')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'app_sync_signals' }, (payload) => {
                if (payload.new && payload.new.signal_name === 'massive_import_done') {
                    success('มีการนำเข้าข้อมูลขนาดใหญ่ ระบบกำลังรีเฟรชข้อมูลล่าสุด...');
                    setIsRefreshing(true);
                    if (onRefreshRef.current) onRefreshRef.current({ silent: false, delta: true });
                    setTimeout(() => setIsRefreshing(false), 1500);
                }
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, []);

    const itemsPerPage = 50;
    const rowRefs = useRef({}); // Store refs for each barcode row
    const deferredSearchTerm = useDeferredValue(searchTerm);

    // Track md breakpoint (>= 768px) so desktop never mounts hidden mobile cards and vice versa
    const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
        typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
    );
    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        const mq = window.matchMedia('(min-width: 768px)');
        const onChange = (e) => setIsDesktopViewport(e.matches);
        setIsDesktopViewport(mq.matches);
        mq.addEventListener?.('change', onChange);
        return () => mq.removeEventListener?.('change', onChange);
    }, []);

    // Combine real results with optimistically added items
    // Use Set to prevent duplicates if refresh happens but optimistic state is not cleared yet
    // Filter duplicates by checking barcode + rackLocation
    const combinedResults = useMemo(() => {
        const existingKeys = new Set(results.map(r => `${r.barcode}-${r.rackLocation}`));
        const newItems = optimisticItems.filter(item => !existingKeys.has(`${item.barcode}-${item.rackLocation}`));
        return [...newItems, ...results];
    }, [results, optimisticItems]);

    // Feed low stock data into global context whenever items change
    useEffect(() => {
        updateLowStock(combinedResults, currentBranch);
    }, [combinedResults, currentBranch, updateLowStock]);

    // 🆕 คำนวณยอดรวมหน้าร้านของแต่ละบาร์โค้ด (รวมทุก Rack ในสาขา)
    const barcodeTotals = useMemo(() => {
        const totals = {};
        combinedResults.forEach(item => {
            const bc = item.barcode;
            if (!totals[bc]) totals[bc] = 0;
            totals[bc] += Number(item.qty || 0);
        });
        return totals;
    }, [combinedResults]);

    const filteredResults = useMemo(() => {
        const lowerSearch = deferredSearchTerm.toLowerCase();
        const tempFiltered = combinedResults.filter(row => {
            const matchesSearch = !lowerSearch ||
                (row.barcode || '').toLowerCase().includes(lowerSearch) ||
                (row.rackLocation || '').toLowerCase().includes(lowerSearch) ||
                (row.itemName || row.masterItemName || '').toLowerCase().includes(lowerSearch) ||
                (row.itemName || '').toLowerCase().includes(lowerSearch);
            const matchesFilter =
                filterStatus === 'all' ||
                (filterStatus === 'odooDiff' && row.odooQty !== undefined && row.odooQty !== null && Number(row.qty) !== Number(row.odooQty)) ||
                row.status === filterStatus ||
                (filterStatus === 'missing' && row.status === 'incomplete') ||
                (filterStatus === 'zero' && parseFloat(row.qty) === 0) ||
                (filterStatus === 'hasQty' && parseFloat(row.qty) > 0);
            return matchesSearch && matchesFilter;
        });

        const map = new Map();
        tempFiltered.forEach(row => {
            if (!map.has(row.barcode)) {
                map.set(row.barcode, {
                    ...row,
                    racks: []
                });
            }
            map.get(row.barcode).racks.push({
                rackLocation: row.rackLocation,
                qty: row.qty,
                maxQty: row.maxQty,
                id: row.id,
                rowIndex: row.rowIndex,
                status: row.status,
                originalRow: row
            });
        });

        return Array.from(map.values()).sort((a, b) => {
            if (!sortConfig.key) return 0;
            let valA = a[sortConfig.key];
            let valB = b[sortConfig.key];

            if (sortConfig.key === 'qty') {
                valA = barcodeTotals[a.barcode] || 0;
                valB = barcodeTotals[b.barcode] || 0;
            } else if (sortConfig.key === 'sivilayWarehouseQty') {
                valA = Number(a.sivilayWarehouseQty || 0);
                valB = Number(b.sivilayWarehouseQty || 0);
            } else {
                valA = String(valA || '').toLowerCase();
                valB = String(valB || '').toLowerCase();
            }

            if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
            if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
    }, [combinedResults, deferredSearchTerm, filterStatus, sortConfig, barcodeTotals]);

    const handleSort = useCallback((key) => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
        }));
        setCurrentPage(1);
    }, []);

    // Auto-scroll logic when searching for an exact barcode
    useEffect(() => {
        if (searchTerm && searchTerm.length >= 4) {
            const exactMatch = results.find(r => r.barcode === searchTerm);
            if (exactMatch && rowRefs.current[exactMatch.barcode]) {

                rowRefs.current[exactMatch.barcode].scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            }
        }
    }, [searchTerm, results]);

    const totalPages = Math.ceil(filteredResults.length / itemsPerPage);
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    const currentResults = useMemo(
        () => filteredResults.slice(startIndex, endIndex),
        [filteredResults, startIndex, endIndex]
    );

    const getStatusHint = (row) => {
        if (!row) return null;
        const { status, category1, category2, masterCategory1, masterCategory2, reason } = row;

        switch (status) {
            case 'passed':
                return {
                    title: 'ຂໍ້ມູນຖືກຕ້ອງສົມບູນ',
                    reason: 'ທຸກຢ່າງກົງກັນ 100% ທັງໝວດໝູ່ ແລະ ສະຖານທີ່ວາງເຄື່ອງ.',
                    action: 'ຂໍ້ມູນນີ້ສົມບູນແລ້ວ, ບໍ່ຕ້ອງມີການແກ້ໄຂເພີ່ມເຕີມ.',
                    color: 'text-emerald-500',
                    bg: 'bg-emerald-500',
                    icon: <CheckCircle size={24} />
                };
            case 'mismatch':
                const isRackError = reason?.includes('ວາງຜິດ Rack');
                const isCat1Error = reason?.includes('Cat-1 ບໍ່ກົງ');
                const isCat2Error = reason?.includes('Cat-2 ບໍ່ກົງ');

                return {
                    title: 'ພົບຂໍ້ຜິດພາດ (Mismatch)',
                    reason: reason || 'ຂໍ້ມູນບໍ່ກົງກັບຖານຂໍ້ມູນ Master',
                    action: 'ກະລຸນາແກ້ໄຂຂໍ້ມູນ ຫຼື ຍ້າຍສິນຄ້າໄປວາງໃຫ້ຖືກຕ້ອງຕາມທີ່ລະບົບແນະນຳ.',
                    fixSteps: [
                        isCat1Error && `ປ່ຽນ ໝວດໝູ່ 1 ເປັນ: "${masterCategory1}"`,
                        isCat2Error && `ປ່ຽນ ໝວດໝູ່ 2 ເປັນ: "${masterCategory2}"`,
                        isRackError && `ຍ້າຍສິນຄ້າໄປວາງຢູ່ Rack: ${reason.split('ຄວນແມ່ນ ')[1]?.split(')')[0] || 'ໂຊนທີ່ຖືກຕ້ອງ'}`
                    ].filter(Boolean),
                    color: 'text-rose-500',
                    bg: 'bg-rose-500',
                    icon: <AlertTriangle size={24} />
                };
            case 'missing':
                return {
                    title: 'ບໍ່ພົບໃນລະບົບ Master',
                    reason: `ບາໂຄ້ດ [${row.barcode}] ນີ້ ບໍ່ມີຢູ່ໃນຖານຂໍ້ມູນສິນຄ້າຫຼັກ.`,
                    action: 'ກະລຸນາກວດສອບບາໂຄ້ດຄືນ ຫຼື ເພີ່ມສິນຄ້ານີ້ເຂົ້າໃນລະບົບ "ຈັດການສິນຄ້າ" ກ່ອນ.',
                    color: 'text-sky-500',
                    bg: 'bg-sky-500',
                    icon: <Search size={24} />
                };
            default:
                return {
                    title: 'ຂໍ້ມູນ Master ບໍ່ສົມບູນ',
                    reason: 'ພົບບາໂຄ້ດໃນລະບົບ ແຕ່ຂໍ້ມູນໃນ Master ຍັງບໍ່ທັນຄົບຖ້ວນ.',
                    action: 'ກະລຸນາໄປທີ່ໜ້າ "ຈັດການສິນຄ້າ" ເພື່ອອັບເດດຂໍ້ມູນໝວດໝູ່ໃຫ້ຄົບຖ້ວນ.',
                    color: 'text-amber-500',
                    bg: 'bg-amber-500',
                    icon: <Info size={24} />
                };
        }
    };

    const fetchHistory = async (barcode) => {
        setIsLoadingHistory(true);
        setShowHistory(true);
        try {
            // 1. Fetch Store History
            let storeQuery = supabase
                .from('store_inventory_history')
                .select('*')
                .eq('barcode_no', barcode);
            if (currentBranch) storeQuery = storeQuery.eq('branch_id', currentBranch);

            // 2. Fetch Warehouse History
            let whQuery = supabase
                .from('inventory_history')
                .select('*')
                .eq('barcode', barcode);
            if (currentBranch) whQuery = whQuery.eq('branch_id', currentBranch);

            const [storeRes, whRes] = await Promise.all([storeQuery, whQuery]);

            if (storeRes.error) console.error('Store History Error:', storeRes.error);
            if (whRes.error) console.error('Warehouse History Error:', whRes.error);

            // Combine and tag sources
            const storeData = (storeRes.data || []).map(log => ({ ...log, source: 'store' }));
            const whData = (whRes.data || []).map(log => ({ ...log, source: 'warehouse' }));

            // Sort by updated_at descending
            const combinedData = [...storeData, ...whData].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

            setHistoryData(combinedData);
        } catch (err) {
            console.error('History Fetch Error:', err);
        } finally {
            setIsLoadingHistory(false);
        }
    };

    const handleQuickUpdate = async (row, newQty, reason) => {
        const activeUser = currentUser ? `${currentUser.name} (${currentUser.id})` : (localStorage.getItem('joah_employee_name') || 'Unknown Staff');
        const now = new Date().toISOString();
        const oldQty = row.qty || 0;

        // Update local state
        if (onUpdateRowQty) {
            onUpdateRowQty(row.rowIndex, {
                qty: newQty,
                updatedAt: now,
                updatedBy: activeUser,
                manualReason: reason
            });
        }

        try {
            if (dbSource === 'supabase') {
                if (!row.id) throw new Error("Missing ID");
                const { error } = await supabase
                    .from('store_inventory')
                    .update({
                        store_qty: newQty,
                        updated_by: activeUser
                    })
                    .eq('id', row.id);
                if (error) throw error;

                await logStoreInventoryHistory({
                    actionType: 'edited',
                    barcode: row.barcode,
                    itemName: row.itemName || row.masterItemName,
                    oldQty: oldQty,
                    newQty: newQty,
                    oldLocation: row.rackLocation,
                    newLocation: row.rackLocation,
                    updatedBy: activeUser,
                    reason: reason,
                    branchId: currentBranch || row.branch_id || currentUser?.branch_id || localStorage.getItem('joah_branch_id')
                });
            }
            success(t('results.saveSuccess'));
        } catch (err) {
            showError("Update failed: " + err.message);
        }
    };

    const handleUpdateMasterQty = async () => {
        if (!selectedRow || editQty === '') return;
        const activeUser = currentUser
            ? (currentUser.id ? `${currentUser.name} (${currentUser.id})` : currentUser.name)
            : (localStorage.getItem('joah_employee_name') || 'Unknown Staff');

        if (dbSource === 'supabase' && !activeUser) {
            showError('Error: User not identified. Please login again.');
            return;
        }

        setIsUpdating(true);
        const now = new Date().toISOString();
        // Calculate the final quantity: current edited qty + the pending merge amount
        const newQtyValue = Number(editQty) + (Number(mergeAmount) || 0);
        const oldQtyValue = selectedRow.qty || 0;

        if (onUpdateRowQty) {
            onUpdateRowQty(selectedRow.rowIndex, {
                qty: newQtyValue,
                rackLocation: editLocation || selectedRow.rackLocation,
                category1: editCat1 || selectedRow.category1,
                category2: editCat2 || selectedRow.category2,
                updatedAt: now,
                updatedBy: activeUser,
                uploadedBy: activeUser,
                manualReason: editReason // Store the user's manual reason separately
            });
        }

        try {
            if (dbSource === 'supabase') {
                if (!selectedRow.id) throw new Error("ບໍ່ພົບ Record ID ໃນຖານຂໍ້ມູນ.");

                // Validate Reason if changes detected
                const hasRackChangedCheck = editLocation !== selectedRow.rackLocation;
                const hasCatChangedCheck = (editCat1 !== selectedRow.category1) || (editCat2 !== selectedRow.category2);
                const hasQtyChangedCheck = newQtyValue !== (selectedRow.qty || 0);

                if ((hasRackChangedCheck || hasCatChangedCheck || hasQtyChangedCheck) && !editReason.trim()) {
                    showError(t('results.reasonRequired'));
                    setIsUpdating(false);
                    return;
                }

                const updatePayload = {
                    store_qty: newQtyValue,
                    shelf_location: editLocation || selectedRow.rackLocation,
                    category_1_actual: editCat1 || selectedRow.category1,
                    category_2_actual: editCat2 || selectedRow.category2,
                    updated_by: activeUser
                };
                if (editTag !== '') updatePayload.product_tag = editTag;
                if (editMaxQty !== '') updatePayload.max_qty = Number(editMaxQty);

                const { error: locError } = await supabase
                    .from('store_inventory')
                    .update(updatePayload)
                    .eq('id', selectedRow.id);
                if (locError) throw locError;

                // Log History
                // Log History with detailed tracking
                const hasRackChanged = editLocation !== selectedRow.rackLocation;
                const hasCatChanged = (editCat1 !== selectedRow.category1) || (editCat2 !== selectedRow.category2);
                const hasQtyChanged = newQtyValue !== oldQtyValue;

                let detailedReason = '';
                if (hasRackChanged && hasCatChanged) {
                    detailedReason = 'ແກ້ໄຂຜັງ Rack ແລະ ໝວດໝູ່';
                } else if (hasRackChanged) {
                    detailedReason = `ຍ້າຍຈາກ ${selectedRow.rackLocation || 'N/A'} ໄປ ${editLocation || 'N/A'}`;
                } else if (hasCatChanged) {
                    detailedReason = 'ແກ້ໄຂໝວດໝູ່ສິນຄ້າ (Category Update)';
                } else if (hasQtyChanged) {
                    detailedReason = 'ປັບປຸງຈຳນວນສິນຄ້າ (Qty Update)';
                } else {
                    detailedReason = 'Manual Update';
                }

                // Append user manual reason
                if (editReason.trim()) {
                    detailedReason += `: ${editReason.trim()}`;
                }

                console.log('📝 [ResultTable] Logging history with:', {
                    barcode: selectedRow.barcode,
                    oldRack: selectedRow.rackLocation,
                    newRack: editLocation,
                    hasRackChanged,
                    hasCatChanged,
                    hasQtyChanged,
                    reason: detailedReason
                });

                await logStoreInventoryHistory({
                    actionType: 'edited',
                    barcode: selectedRow.barcode,
                    itemName: selectedRow.itemName || selectedRow.masterItemName,
                    oldQty: oldQtyValue,
                    newQty: newQtyValue,
                    oldLocation: selectedRow.rackLocation || null,
                    newLocation: editLocation || null,
                    oldTag: selectedRow.productTag || null,
                    newTag: editTag || selectedRow.productTag || null,
                    oldMaxQty: selectedRow.maxQty || null,
                    newMaxQty: editMaxQty !== '' ? Number(editMaxQty) : (selectedRow.maxQty || null),
                    updatedBy: activeUser,
                    reason: detailedReason,
                    branchId: currentBranch || currentUser?.branch_id || localStorage.getItem('joah_branch_id')
                });
            }
            success(t('results.saveSuccess'));
            setSelectedRow(null);
            setEditReason('');
            setEditTag('');
            setEditMaxQty('');
            setMergeAmount('');

            // UI is updated via Realtime Payload Patching or Optimistic UI
            console.log('✅ Update finished. Skipping manual refresh.');
        } catch (err) {
            showError(t('results.saveError') + ': ' + err.message);
        } finally {
            setIsUpdating(false);
        }
    };

    // 🆕 Clone: เพิ่มแถวใหม่จาก SKU เดิมโดยไม่ตัดจำนวนต้นฉบับ
    const handleCloneMasterQty = async (cloneAmount, newRackLocation, cloneReason) => {
        if (!selectedRow || !cloneAmount || !newRackLocation) {
            showError('ກະລຸນາໃສ່ຈຳນວນ ແລະ ເລືອກ Rack ທີ່ຕ້ອງການ');
            return;
        }
        if (!cloneReason || !cloneReason.trim()) {
            showError('ກະລຸນາລະບຸເຫດຜົນ (Reason required)');
            return;
        }
        if (newRackLocation === selectedRow?.rackLocation) {
            showError('ບໍ່ສາມາດໂຄນໄປ Rack ເດີມໄດ້ (ຕ້ອງເລືອກ Rack ໃໝ່)');
            return;
        }
        const cloneQtyNum = Number(cloneAmount);
        if (cloneQtyNum <= 0) {
            showError('ຈຳນວນໂຄລນຕ້ອງຫຼາຍກວ່າ 0');
            return;
        }

        const activeUser = currentUser
            ? (currentUser.id ? `${currentUser.name} (${currentUser.id})` : currentUser.name)
            : (localStorage.getItem('joah_employee_name') || 'Unknown Staff');
        const branchToSave = currentBranch || currentUser?.branch_id || localStorage.getItem('joah_branch_id');

        setIsUpdating(true);
        try {
            if (dbSource === 'supabase') {
                // 1. Insert clone row (does NOT touch original row qty)
                const clonePayload = {
                    barcode_no: selectedRow.barcode,
                    item_name: selectedRow.itemName || selectedRow.masterItemName,
                    shelf_location: newRackLocation,
                    category_1_actual: selectedRow.category1 || '',
                    category_2_actual: selectedRow.category2 || '',
                    store_qty: cloneQtyNum,
                    product_tag: selectedRow.productTag || null,
                    max_qty: selectedRow.maxQty || null,
                    updated_by: activeUser,
                    branch_id: branchToSave
                };
                const { error: cloneErr } = await supabase.from('store_inventory').insert([clonePayload]);
                if (cloneErr) throw cloneErr;

                // 2. Log History for the new cloned record
                await logStoreInventoryHistory({
                    actionType: 'added',
                    barcode: selectedRow.barcode,
                    itemName: selectedRow.itemName || selectedRow.masterItemName,
                    oldQty: 0,
                    newQty: cloneQtyNum,
                    oldLocation: null,
                    newLocation: newRackLocation,
                    updatedBy: activeUser,
                    reason: `ໂຄລນ SKU ຈາກ Rack ${selectedRow.rackLocation || 'N/A'} ໄປ Rack ${newRackLocation} ຈຳນວນ ${cloneQtyNum} : ${cloneReason}`,
                    branchId: branchToSave
                });
            }

            // Optimistic UI: add clone as new item in local state
            const newOptimisticItem = {
                id: `temp-clone-${Date.now()}`,
                barcode: selectedRow.barcode,
                itemName: selectedRow.itemName || selectedRow.masterItemName,
                qty: cloneQtyNum,
                rackLocation: newRackLocation,
                category1: selectedRow.category1,
                category2: selectedRow.category2,
                masterItemName: selectedRow.masterItemName,
                odooQty: selectedRow.odooQty,
                status: selectedRow.status,
                rowIndex: results.length + optimisticItems.length + 1
            };
            setOptimisticItems(prev => [newOptimisticItem, ...prev]);

            success('ໂຄລນ SKU ສຳເລັດ! ✅');
            setSelectedRow(null);
            setEditReason('');
            setMergeAmount('');

            // UI is updated via Realtime Payload Patching or Optimistic UI
            console.log('✅ Clone finished. Skipping manual refresh.');
        } catch (err) {
            showError(t('results.saveError') + ': ' + err.message);
        } finally {
            setIsUpdating(false);
        }
    };

    const handleSplitMasterQty = async (splitAmount, newRackLocation, splitReason) => {
        // Validate early with proper error messages instead of silent return
        if (!selectedRow) return;
        if (!splitAmount || Number(splitAmount) <= 0) {
            showError('ກະລຸນາໃສ່ຈຳນວນທີ່ຕ້ອງການແບ່ງ (ຫຼາຍກວ່າ 0)');
            return;
        }
        if (!newRackLocation) {
            showError('ກະລຸນາເລືອກ Rack ປາຍທາງທີ່ຕ້ອງການແບ່ງໄປ');
            return;
        }
        if (newRackLocation === selectedRow?.rackLocation) {
            showError('ບໍ່ສາມາດແບ່ງໄປ Rack ເດີມໄດ້ — ກະລຸນາເລືອກ Rack ໃໝ່');
            return;
        }
        if (!splitReason || !splitReason.trim()) {
            showError('ກະລຸນາລະບຸເຫດຜົນ (Reason required)');
            return;
        }

        const activeUser = currentUser
            ? (currentUser.id ? `${currentUser.name} (${currentUser.id})` : currentUser.name)
            : (localStorage.getItem('joah_employee_name') || 'Unknown Staff');

        if (dbSource === 'supabase' && !activeUser) {
            showError('Error: User not identified. Please login again.');
            return;
        }

        setIsUpdating(true);
        const branchToSave = currentBranch || currentUser?.branch_id || localStorage.getItem('joah_branch_id');

        try {
            const splitQtyNum = Number(splitAmount);
            const oldQtyNum = Number(selectedRow.qty || 0);

            if (splitQtyNum > oldQtyNum) {
                throw new Error(`ຈຳນວນແບ່ງ (${splitQtyNum}) ຫຼາຍກວ່າສິນຄ້າທີ່ມີຢູ່ (${oldQtyNum}) — ບໍ່ສາມາດແບ່ງໄດ້`);
            }

            const remainingQty = oldQtyNum - splitQtyNum;

            if (dbSource === 'supabase') {
                if (!selectedRow.id) throw new Error("ບໍ່ພົບ Record ID ໃນຖານຂໍ້ມູນ.");

                // 1. Update old record logic
                const { error: updateError } = await supabase
                    .from('store_inventory')
                    .update({
                        store_qty: remainingQty,
                        updated_by: activeUser
                    })
                    .eq('id', selectedRow.id);
                if (updateError) throw updateError;

                // 2. Insert new record logic
                const newPayload = {
                    barcode_no: selectedRow.barcode,
                    item_name: selectedRow.itemName || selectedRow.masterItemName,
                    shelf_location: newRackLocation,
                    category_1_actual: selectedRow.category1 || '',
                    category_2_actual: selectedRow.category2 || '',
                    store_qty: splitQtyNum,
                    product_tag: selectedRow.productTag || null,
                    max_qty: selectedRow.maxQty || null,
                    updated_by: activeUser,
                    branch_id: branchToSave
                };

                const { error: insertError } = await supabase.from('store_inventory').insert([newPayload]);
                if (insertError) throw insertError;

                // 3. Log History for Old Record Deduct
                await logStoreInventoryHistory({
                    actionType: 'edited',
                    barcode: selectedRow.barcode,
                    itemName: selectedRow.itemName || selectedRow.masterItemName,
                    oldQty: oldQtyNum,
                    newQty: remainingQty,
                    oldLocation: selectedRow.rackLocation,
                    newLocation: selectedRow.rackLocation,
                    updatedBy: activeUser,
                    reason: `ແບ່ງເຄື່ອງອອກໄປ Rack ${newRackLocation} ຈຳນວນ ${splitQtyNum} : ${splitReason}`,
                    branchId: branchToSave
                });

                // 4. Log History for New Record Add
                await logStoreInventoryHistory({
                    actionType: 'added',
                    barcode: selectedRow.barcode,
                    itemName: selectedRow.itemName || selectedRow.masterItemName,
                    oldQty: 0,
                    newQty: splitQtyNum,
                    oldLocation: null, // New rack insertion
                    newLocation: newRackLocation,
                    updatedBy: activeUser,
                    reason: `ຮັບເຄື່ອງມາແບ່ງຈາກ Rack ${selectedRow.rackLocation} ຈຳນວນ ${splitQtyNum} : ${splitReason}`,
                    branchId: branchToSave
                });
            }

            // Local state optimistic update
            if (onUpdateRowQty) {
                onUpdateRowQty(selectedRow.rowIndex, {
                    qty: remainingQty,
                    updatedBy: activeUser,
                    updatedAt: new Date().toISOString()
                });

                // Insert optimistic new item
                const newOptimisticItem = {
                    id: `temp-split-${Date.now()}`,
                    barcode: selectedRow.barcode,
                    itemName: selectedRow.itemName || selectedRow.masterItemName,
                    qty: splitQtyNum,
                    rackLocation: newRackLocation,
                    category1: selectedRow.category1,
                    category2: selectedRow.category2,
                    masterItemName: selectedRow.masterItemName,
                    odooQty: selectedRow.odooQty, // Not quite accurate for split, but close
                    status: selectedRow.status,
                    rowIndex: results.length + optimisticItems.length + 1
                };
                setOptimisticItems(prev => [newOptimisticItem, ...prev]);
            }

            success(t('results.saveSuccess'));
            setSelectedRow(null);
            // UI is updated via Realtime Payload Patching + Optimistic UI. No manual refetch needed.

        } catch (err) {
            showError(t('results.saveError') + ': ' + err.message);
        } finally {
            setIsUpdating(false);
        }
    };

    const handleQuickAddSave = async () => {
        const form = quickAddFormRef.current;
        if (!form.barcode_no || !form.rack_location || !form.remarks) {
            alert(t('results.fillRequired'));
            return;
        }

        setIsSavingQuickAdd(true);
        try {
            const activeUser = currentUser
                ? (currentUser.id ? `${currentUser.name} (${currentUser.id})` : currentUser.name)
                : (localStorage.getItem('joah_employee_name') || 'Unknown Staff');

            const finalPayload = {
                ...form,
                rack_location: form.rack_location,
                uploaded_by: activeUser
            };

            const branchToSave = currentBranch || currentUser?.branch_id || localStorage.getItem('joah_branch_id') || 'ຕະຫຼາດລາວ';

            const payload = {
                barcode_no: form.barcode_no,
                item_name: form.item_name,
                shelf_location: form.rack_location,
                category_1_actual: form.category_1_actual || '',
                category_2_actual: form.category_2_actual || '',
                store_qty: Number(form.qty) || 0,
                max_qty: Number(form.max_qty) || null,
                product_tag: form.product_tag || null,
                updated_by: activeUser,
                branch_id: branchToSave,
            };

            const { error: insertErr } = await supabase.from('store_inventory').insert([payload]);

            if (!insertErr) {
                // ── Determine if this is from Inbox flow ─────────────
                const inboxBatchId = form._inboxBatchId || null;
                const inboxItemId = form._inboxItemId || null;

                // Log History for New Item — include billId if from Inbox
                await logStoreInventoryHistory({
                    actionType: 'added',
                    barcode: form.barcode_no,
                    itemName: form.item_name,
                    oldQty: 0,
                    newQty: Number(form.qty),
                    oldLocation: null,
                    newLocation: form.rack_location,
                    oldTag: null,
                    newTag: form.product_tag,
                    oldMaxQty: null,
                    newMaxQty: Number(form.max_qty) || null,
                    reason: form.remarks || 'Direct Addition to Store Inventory',
                    branchId: branchToSave,
                    updatedBy: activeUser,
                    // ── Batch/Bill fields (only when from Inbox) ──
                    billId: inboxBatchId,
                    batchStartedAt: inboxBatchId ? new Date().toISOString() : null,
                    batchEndedAt: inboxBatchId ? new Date().toISOString() : null,
                    batchTotalSeconds: null,
                });

                // ── 🆕 Deduct DC stock if "New Stock In" ─────────────
                // Use multi-language matching: covers both lo & en translations
                const isNewStockRemark = form.remarks && (
                    form.remarks === t('reasons.newStock') ||
                    form.remarks.includes('New Stock In') ||
                    form.remarks.includes('ສິນຄ້າເຂົ້າໃໝ່')
                );

                // 🔍 DEBUG — remove after fix confirmed
                console.group('%c[DC Deduct] Debug Info', 'color: #f59e0b; font-weight: bold');
                console.log('form.remarks:', JSON.stringify(form.remarks));
                console.log('form.barcode_no:', form.barcode_no);
                console.log('form.qty:', form.qty);
                console.log('branchToSave:', branchToSave);
                console.log('t(reasons.newStock):', t('reasons.newStock'));
                console.log('isNewStockRemark:', isNewStockRemark);
                console.groupEnd();

                if (isNewStockRemark && Number(form.qty) > 0) {
                    try {
                        const deductAmt = Number(form.qty);
                        const { data: dcData, error: dcSelectErr } = await supabase
                            .from('table_dc_stock')
                            .select('qty')
                            .eq('barcode', form.barcode_no)
                            .eq('branch_id', branchToSave)
                            .maybeSingle();

                        // 🔍 DEBUG
                        console.log('[DC Deduct] Query result:', { dcData, dcSelectErr, barcode: form.barcode_no, branch_id: branchToSave });

                        if (dcData) {
                            const newDcQty = Math.max(0, (dcData.qty || 0) - deductAmt);
                            console.log('[DC Deduct] Updating DC qty:', dcData.qty, '→', newDcQty);
                            await supabase
                                .from('table_dc_stock')
                                .update({ qty: newDcQty, updated_at: new Date().toISOString() })
                                .eq('barcode', form.barcode_no)
                                .eq('branch_id', branchToSave);
                        } else {
                            console.warn('[DC Deduct] No DC record found for barcode:', form.barcode_no, 'branch:', branchToSave);
                        }
                    } catch (dcErr) {
                        console.error("Failed to deduct from DC Stock", dcErr);
                    }
                }

                // ── If from Inbox: mark the request as confirmed ──────
                if (inboxItemId) {
                    await supabase
                        .from('store_requests')
                        .update({
                            store_confirmed_at: new Date().toISOString(),
                            store_confirmed_by: activeUser
                        })
                        .eq('id', inboxItemId);
                }

                // Optimistic UI Update
                const newOptimisticItem = {
                    id: `temp-${Date.now()}`,
                    barcode: form.barcode_no,
                    itemName: form.item_name,
                    qty: Number(form.qty),
                    rackLocation: finalPayload.rack_location,
                    category1: form.category_1_actual,
                    category2: form.category_2_actual,
                    masterItemName: form.item_name,
                    odooQty: 0,
                    status: 'passed',
                    rowIndex: results.length + optimisticItems.length + 1
                };

                setOptimisticItems(prev => [newOptimisticItem, ...prev]);
                setSearchTerm(form.barcode_no);

                // 💾 Persist last used rack so next item pre-fills it
                if (form.rack_location) {
                    localStorage.setItem('joah_last_rack_location', form.rack_location);
                }

                success(t('results.saveSuccess'));
                setShowQuickAdd(false);
            } else {
                alert('❌ ເພີ່ມບໍ່ສຳເລັດ: ' + insertErr.message);
            }
        } catch (error) {
            alert('Error: ' + error.message);
        } finally {
            setIsSavingQuickAdd(false);
        }
    };

    const handleExportWithColor = async (template = 'standard') => {
        setIsExporting(true);
        setShowExportDropdown(false);
        const sanitize = (value) => {
            if (value === null || value === undefined) return '';
            if (typeof value === 'string') {
                return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
            }
            return value;
        };

        try {
            const workbook = new ExcelJS.Workbook();
            const dataToExport = template === 'audit' ? results.filter(res => res.status !== 'passed') : [...results];

            if (dbSource === 'supabase') {
                let logoId = null;
                try {
                    const response = await fetch(JoahLogo);
                    const buffer = await response.arrayBuffer();
                    logoId = workbook.addImage({
                        buffer: buffer,
                        extension: 'jpeg',
                    });
                } catch (err) {
                    console.warn("Could not load JoahLogo for export", err);
                }

                const addLogoToSheet = (sheet, title) => {
                    if (logoId !== null) {
                        sheet.getRow(1).height = 60;
                        sheet.getRow(2).height = 10;
                        sheet.addImage(logoId, {
                            tl: { col: 0, row: 0 },
                            ext: { width: 140, height: 60 }
                        });
                        sheet.mergeCells('B1:F1');
                        const titleCell = sheet.getCell('B1');
                        titleCell.value = title;
                        titleCell.font = { name: 'Phetsarath OT', size: 16, bold: true, color: { argb: 'FFEA580C' } };
                        titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
                        sheet.addRow([]); // Adds row 2
                    }
                };

                // Shared History Fetch for ALL templates (Audit, Standard, etc.)
                const reasonMap = {};
                let histQuery = supabase
                    .from('inventory_history')
                    .select('barcode, change_reason, details, updated_at')
                    .order('updated_at', { ascending: false })
                    .limit(5000); // Increased limit for broader coverage

                if (currentBranch) {
                    histQuery = histQuery.eq('branch_id', currentBranch);
                }

                const { data: histRows, error: histError } = await histQuery;

                if (!histError && histRows) {
                    histRows.forEach(row => {
                        const key = String(row.barcode || '').trim();
                        if (!reasonMap[key]) {
                            // Priority: details -> change_reason (same as HistoryLog.jsx line 60)
                            const reason = row.details || row.change_reason;
                            if (reason) reasonMap[key] = reason;
                        }
                    });
                } else if (histError) {
                    console.warn('History fetch skipped:', histError.message);
                }

                if (template === 'audit') {
                    // --- SPLIT SHEET LOGIC FOR AUDIT ---


                    // Step 2: Mismatch Sheet
                    const mismatchData = results.filter(res => res.status === 'mismatch');
                    const sheetMismatch = workbook.addWorksheet('Mismatch Focus');
                    addLogoToSheet(sheetMismatch, 'ລາຍງານ Mismatch Focus');
                    const headersAudit = ['Barcode No.', 'Item Name', 'Rack Location', 'Status', 'Status Reason', 'User Reason', 'Last Update', 'Verifier'];

                    const hRow1 = sheetMismatch.addRow(headersAudit);
                    hRow1.eachCell((cell) => {
                        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE11D48' } }; // Rose-600
                    });

                    mismatchData.forEach(res => {
                        const bKey = String(res.barcode || '').trim();
                        const rowData = [
                            sanitize(res.barcode),
                            sanitize(res.itemName || res.masterItemName || ''),
                            sanitize(res.rackLocation || ''),
                            'Mismatch',
                            sanitize(res.reason || ''),
                            sanitize(reasonMap[bKey] || ''),
                            res.updatedAt ? new String(new Date(res.updatedAt).toLocaleDateString()).toString() : '',
                            sanitize(res.uploadedBy || res.updatedBy || '')
                        ];
                        const row = sheetMismatch.addRow(rowData);
                        row.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    });
                    sheetMismatch.columns = [{ width: 15 }, { width: 30 }, { width: 15 }, { width: 12 }, { width: 35 }, { width: 30 }, { width: 15 }, { width: 20 }];

                    // Step 3: Missing Sheet
                    const missingData = results.filter(res => res.status === 'missing');
                    const sheetMissing = workbook.addWorksheet('Missing Items');
                    addLogoToSheet(sheetMissing, 'ລາຍງານ Missing Items');

                    const hRow2 = sheetMissing.addRow(headersAudit);
                    hRow2.eachCell((cell) => {
                        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF475569' } }; // Slate-600
                    });

                    missingData.forEach(res => {
                        const bKey = String(res.barcode || '').trim();
                        const rowData = [
                            sanitize(res.barcode),
                            sanitize(res.itemName || res.masterItemName || ''),
                            sanitize(res.rackLocation || ''),
                            'Missing',
                            sanitize(res.reason || 'Not found in inventory'),
                            sanitize(reasonMap[bKey] || ''),
                            res.updatedAt ? new String(new Date(res.updatedAt).toLocaleDateString()).toString() : '',
                            sanitize(res.uploadedBy || res.updatedBy || '')
                        ];
                        const row = sheetMissing.addRow(rowData);
                        row.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
                    });
                    sheetMissing.columns = [{ width: 15 }, { width: 30 }, { width: 15 }, { width: 12 }, { width: 35 }, { width: 30 }, { width: 15 }, { width: 20 }];

                } else if (template === 'odoo-adjustment') {
                    // --- ODOO ADJUSTMENT SHEET LOGIC ---
                    const adjData = results.filter(res => {
                        const actual = Number(res.qty || 0);
                        const odoo = Number(res.odooQty || 0);
                        return (res.odooQty !== undefined && res.odooQty !== null) && (actual !== odoo);
                    });

                    const sheetAdj = workbook.addWorksheet('Odoo Adjustment');
                    addLogoToSheet(sheetAdj, 'ລາຍງານ Odoo Adjustment');
                    const headersAdj = [
                        'Barcode', 'Product Name', 'Odoo Qty (System)', 'Actual Count', 'Diff (+/-)', 'Status', 'Note'
                    ];

                    const hRow = sheetAdj.addRow(headersAdj);
                    hRow.eachCell((cell) => {
                        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } }; // Purple-600
                        cell.alignment = { horizontal: 'center' };
                    });

                    adjData.forEach(res => {
                        const actual = Number(res.qty || 0);
                        const odoo = Number(res.odooQty || 0);
                        const diff = actual - odoo;

                        const rowData = [
                            sanitize(res.barcode),
                            sanitize(res.itemName || res.masterItemName || ''),
                            isNaN(odoo) ? 0 : odoo,
                            isNaN(actual) ? 0 : actual,
                            isNaN(diff) ? 0 : diff,
                            sanitize(diff < 0 ? 'Loss (Missing)' : 'Gain (Found)'),
                            ''
                        ];

                        const row = sheetAdj.addRow(rowData);

                        // Set number format for numeric columns
                        row.getCell(3).numFmt = '0';
                        row.getCell(4).numFmt = '0';
                        row.getCell(5).numFmt = '0';

                        // Alignment
                        row.getCell(3).alignment = { horizontal: 'center' };
                        row.getCell(4).alignment = { horizontal: 'center' };
                        row.getCell(5).alignment = { horizontal: 'center' };

                        // Color for diff column
                        if (diff < 0) {
                            row.getCell(5).font = { bold: true, color: { argb: 'FFDC2626' } };
                        } else if (diff > 0) {
                            row.getCell(5).font = { bold: true, color: { argb: 'FF16A34A' } };
                        }
                    });

                    sheetAdj.columns = [
                        { width: 16 }, { width: 40 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 20 }, { width: 30 }
                    ];

                } else if (template === 'auto-fix') {
                    // --- AUTO-FIX: เหมือน Standard Report เป๊ะ แต่ทุกอย่างเป็น Passed ---
                    // ⚠️ ไม่มีผลกับ Database! Preview เท่านั้น
                    const headersStd = [
                        'Barcode No.', 'Item Name', 'Rack Location', 'Category-1', 'Category-2',
                        'Actual QTY', 'System QTY', 'Status', 'Status Reason',
                        'Last Update', 'Verifier', 'Employee ID', 'Manual Change Reason'
                    ];

                    const fixRow = (res) => {
                        const rawVerifier = res.uploadedBy || res.updatedBy || '';
                        let vName = rawVerifier;
                        let vId = '';
                        const idMatch = rawVerifier.match(/^(.*?)\s*\((.*?)\)$/);
                        if (idMatch) { vName = idMatch[1].trim(); vId = idMatch[2].trim(); }

                        // Force all to Passed: ใช้ Master Category แทน actual ถ้ามี
                        const cat1 = res.masterCategory1 || res.category1 || '';
                        const cat2 = res.masterCategory2 || res.category2 || '';

                        return [
                            sanitize(res.barcode),
                            sanitize(res.itemName || res.masterItemName || ''),
                            sanitize(res.rackLocation || ''),
                            sanitize(cat1),
                            sanitize(cat2),
                            isNaN(Number(res.qty)) ? 0 : Number(res.qty),
                            isNaN(Number(res.masterQty)) ? 0 : Number(res.masterQty),
                            'Passed',  // ← Force ทุกอันเป็น Passed
                            '',        // ← ไม่มี Reason เพราะ Passed หมด
                            res.updatedAt ? new Date(res.updatedAt).toLocaleDateString() : '',
                            sanitize(vName),
                            sanitize(vId),
                            sanitize(reasonMap[String(res.barcode || '').trim()] || '')
                        ];
                    };

                    const addHeaderRow = (sheet) => {
                        const hRow = sheet.addRow(headersStd);
                        hRow.eachCell((cell) => {
                            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } }; // Emerald
                        });
                    };

                    const setStdColWidths = (sheet) => {
                        sheet.columns = [
                            { width: 15 }, { width: 30 }, { width: 15 }, { width: 15 }, { width: 15 },
                            { width: 12 }, { width: 12 }, { width: 12 }, { width: 25 }, { width: 15 }, { width: 20 }, { width: 15 }, { width: 30 }
                        ];
                    };

                    // Sheet: All Data (Fixed)
                    const allSheet = workbook.addWorksheet('All Data (Auto-Fixed)');
                    addLogoToSheet(allSheet, 'ລາຍງານ All Data (Auto-Fixed)');
                    addHeaderRow(allSheet);
                    results.forEach(res => {
                        const row = allSheet.addRow(fixRow(res));
                        row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }; // Green
                    });
                    setStdColWidths(allSheet);

                } else {
                    // --- STANDARD / SIMPLE LOGIC ---
                    const sheetName = template === 'simple' ? 'Inventory Summary' : 'Location Inventory';
                    // --- FUNCTION TO POPULATE A SHEET ---
                    let headers;
                    if (template === 'simple') {
                        headers = ['Barcode No.', 'Item Name', 'Rack Location', 'Actual QTY', 'Verifier', 'Employee ID'];
                    } else {
                        headers = [
                            'Barcode No.', 'Item Name', 'Rack Location', 'Category-1', 'Category-2',
                            'Actual QTY', 'System QTY', 'Status', 'Status Reason',
                            'Last Update', 'Verifier', 'Employee ID', 'Manual Change Reason'
                        ];
                    }

                    const populateSheet = (sheet, dataList, title) => {
                        addLogoToSheet(sheet, title || 'ລາຍງານຂໍ້ມູນສິນຄ້າ / Inventory Report');
                        const hRow = sheet.addRow(headers);
                        hRow.eachCell((cell) => {
                            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                            let headerColor = 'FFEA580C';
                            if (template === 'simple') headerColor = 'FF0284C7';
                            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerColor } };
                        });

                        dataList.forEach(res => {
                            const rawVerifier = res.uploadedBy || res.updatedBy || '';
                            let vName = rawVerifier;
                            let vId = '';
                            const idMatch = rawVerifier.match(/^(.*?)\s*\((.*?)\)$/);
                            if (idMatch) {
                                vName = idMatch[1].trim();
                                vId = idMatch[2].trim();
                            }

                            let rowData;
                            if (template === 'simple') {
                                rowData = [
                                    sanitize(res.barcode),
                                    sanitize(res.masterItemName || res.itemName || ''),
                                    sanitize(res.rackLocation || ''),
                                    isNaN(Number(res.qty)) ? 0 : Number(res.qty),
                                    sanitize(vName),
                                    sanitize(vId)
                                ];
                            } else {
                                rowData = [
                                    sanitize(res.barcode),
                                    sanitize(res.masterItemName || res.itemName || ''),
                                    sanitize(res.rackLocation || ''),
                                    sanitize(res.category1 || ''),
                                    sanitize(res.category2 || ''),
                                    isNaN(Number(res.qty)) ? 0 : Number(res.qty),
                                    isNaN(Number(res.masterQty)) ? 0 : Number(res.masterQty),
                                    sanitize(res.status === 'passed' ? 'Passed' : res.status === 'mismatch' ? 'Mismatch' : (res.status === 'missing' ? 'Missing' : 'Incomplete')),
                                    sanitize(res.reason || ''),
                                    res.updatedAt ? new String(new Date(res.updatedAt).toLocaleDateString()).toString() : '',
                                    sanitize(vName),
                                    sanitize(vId),
                                    sanitize(reasonMap[String(res.barcode || '').trim()] || res.manualReason || (res.editReason && res.editReason !== '' ? res.editReason : ''))
                                ];
                            }
                            const row = sheet.addRow(rowData);

                            if (template !== 'simple') {
                                const statusCol = 8;
                                const statusCell = row.getCell(statusCol);
                                let bgColor = '';
                                if (res.status === 'passed') bgColor = 'FFDCFCE7';
                                else if (res.status === 'mismatch') bgColor = 'FFFEE2E2';
                                else if (res.status === 'missing' || res.status === 'incomplete') bgColor = 'FFE0F2FE';
                                if (bgColor) statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgColor } };
                            }
                        });

                        // Set Columns width
                        if (template === 'simple') {
                            sheet.columns = [{ width: 15 }, { width: 35 }, { width: 15 }, { width: 12 }, { width: 20 }, { width: 15 }];
                        } else {
                            sheet.columns = [
                                { width: 15 }, { width: 30 }, { width: 15 }, { width: 15 }, { width: 15 },
                                { width: 12 }, { width: 12 }, { width: 12 }, { width: 25 }, { width: 15 }, { width: 20 }, { width: 15 }, { width: 30 }
                            ];
                        }
                    };

                    if (template === 'ro-svl') {
                        // --- RO ORDER BILL: เอาเฉพาะสถานะ "ອາໂອ done" (สางปลายทางมีพอสั่ง) ---
                        const roSheet = workbook.addWorksheet(`RO ${crossTargetShort} Bill`);
                        addLogoToSheet(roSheet, `ໃບບິນສັ່ງສິນຄ້າ RO ຈາກສາຂາ ${crossTargetName} (${crossTargetShort}) (ສະເພາະສິນຄ້າທີ່ ອາໂອ done)`);

                        const roHeaders = [
                            '#',
                            'ບາໂຄ້ດ (Barcode)',
                            'ຊື່ສິນຄ້າ (Product Name)',
                            'ຈຳນວນສັ່ງ (Order Qty)',
                            `ໂລເຄຊັ່ນ ສາງ ${crossTargetShort} (${crossTargetShort} Warehouse Rack)`,
                            `ຍອດສາງ ${crossTargetShort} (${crossTargetShort} WH Qty)`,
                            'ສະຖານະ RO (Status)'
                        ];

                        const hRow = roSheet.addRow(roHeaders);
                        hRow.eachCell((cell) => {
                            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Phetsarath OT', size: 11 };
                            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } }; // Emerald-600
                            cell.alignment = { vertical: 'middle', horizontal: 'center' };
                        });

                        // กรองเฉพาะแถวที่สั่ง > 0 และสาง SVL > 5 และพอ (svlWhQty > 5 && svlWhQty >= orderVal -> "ອາໂອ done")
                        const roFiltered = results.filter(res => {
                            const val = orderCounts[res.barcode];
                            if (val === undefined || val === null || val === '' || Number(val) <= 0) return false;
                            const orderVal = Number(val);
                            const svlWhQty = Number(res.sivilayWarehouseQty || 0);
                            return svlWhQty > 5 && svlWhQty >= orderVal;
                        });

                        roFiltered.forEach((res, i) => {
                            const orderVal = Number(orderCounts[res.barcode]);
                            const svlWhQty = Number(res.sivilayWarehouseQty || 0);
                            
                            const whRacks = res.sivilayWhLocations && res.sivilayWhLocations.length > 0
                                ? res.sivilayWhLocations.map(l => `${l.rack}  📦${l.qty}`).join(', ')
                                : (svlWhQty > 0 ? `ບໍ່ມີໂລສາງ  📦${svlWhQty}` : '—');

                            const rowData = [
                                i + 1,
                                sanitize(res.barcode),
                                sanitize(res.masterItemName || res.itemName || ''),
                                orderVal,
                                whRacks,
                                svlWhQty,
                                'ອາໂອ done'
                            ];

                            const excelRow = roSheet.addRow(rowData);
                            excelRow.getCell(1).alignment = { horizontal: 'center' };
                            excelRow.getCell(2).alignment = { horizontal: 'center' };
                            excelRow.getCell(4).alignment = { horizontal: 'center' };
                            excelRow.getCell(4).font = { bold: true, color: { argb: 'FF047857' } }; // Emerald-700
                            excelRow.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
                            excelRow.getCell(6).alignment = { horizontal: 'center' };
                            excelRow.getCell(7).alignment = { horizontal: 'center' };
                            excelRow.getCell(7).font = { bold: true, color: { argb: 'FF059669' } };
                            excelRow.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
                        });

                        roSheet.columns = [
                            { width: 6 },
                            { width: 18 },
                            { width: 38 },
                            { width: 18 },
                            { width: 30 },
                            { width: 18 },
                            { width: 20 }
                        ];

                    } else if (template === 'ro-dc') {
                        // --- RO DC ORDER BILL: เอาเฉพาะสถานะ "ຕ້ອງການ ອາໂອ DC" (สาง SVL ไม่พอสั่ง) ---
                        const dcSheet = workbook.addWorksheet('RO DC Bill');
                        addLogoToSheet(dcSheet, 'ໃບບິນສັ່ງສິນຄ້າ RO ຈາກສາງໃຫຍ່ DC (ສະເພາະ ຕ້ອງການ ອາໂອ DC)');

                        const dcHeaders = [
                            '#',
                            'ບາໂຄ້ດ (Barcode)',
                            'ຊື່ສິນຄ້າ (Product Name)',
                            'ຈຳນວນສັ່ງ DC (Order Qty From DC)',
                            'ຍອດສັ່ງລວມ (Total Order)',
                            `ສາງ ${crossTargetShort} ມີ (${crossTargetShort} WH)`,
                            'ສະຖານະ (Status)'
                        ];

                        const hRow = dcSheet.addRow(dcHeaders);
                        hRow.eachCell((cell) => {
                            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Phetsarath OT', size: 11 };
                            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } }; // Violet-600
                            cell.alignment = { vertical: 'middle', horizontal: 'center' };
                        });

                        // กรองเฉพาะแถวที่สั่ง > 0 และสาง SVL <= 5 หรือไม่พอสั่ง (svlWhQty <= 5 || svlWhQty < orderVal -> "ຕ້ອງການ ອາໂອ DC")
                        const roFiltered = results.filter(res => {
                            const val = orderCounts[res.barcode];
                            if (val === undefined || val === null || val === '' || Number(val) <= 0) return false;
                            const orderVal = Number(val);
                            const svlWhQty = Number(res.sivilayWarehouseQty || 0);
                            return svlWhQty <= 5 || svlWhQty < orderVal;
                        });

                        roFiltered.forEach((res, i) => {
                            const totalOrder = Number(orderCounts[res.barcode]);
                            const svlWhQty = Number(res.sivilayWarehouseQty || 0);
                            const usableSvlQty = svlWhQty > 5 ? svlWhQty : 0;
                            const orderFromDc = Math.max(0, totalOrder - usableSvlQty); // ส่วนต่างที่ต้องสั่งจาก DC (ถ้า SVL <= 5 ให้เอาจาก DC ทั้งหมด)

                            const rowData = [
                                i + 1,
                                sanitize(res.barcode),
                                sanitize(res.masterItemName || res.itemName || ''),
                                orderFromDc,
                                totalOrder,
                                svlWhQty,
                                'ຕ້ອງການ ອາໂອ DC'
                            ];

                            const excelRow = dcSheet.addRow(rowData);
                            excelRow.getCell(1).alignment = { horizontal: 'center' };
                            excelRow.getCell(2).alignment = { horizontal: 'center' };
                            excelRow.getCell(4).alignment = { horizontal: 'center' };
                            excelRow.getCell(4).font = { bold: true, color: { argb: 'FF6D28D9' } };
                            excelRow.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE9FE' } }; // Violet-100 bg
                            excelRow.getCell(5).alignment = { horizontal: 'center' };
                            excelRow.getCell(6).alignment = { horizontal: 'center' };
                            excelRow.getCell(7).alignment = { horizontal: 'center' };
                            excelRow.getCell(7).font = { bold: true, color: { argb: 'FFE11D48' } };
                            excelRow.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
                        });

                        dcSheet.columns = [
                            { width: 6 },
                            { width: 20 },
                            { width: 42 },
                            { width: 24 },
                            { width: 18 },
                            { width: 16 },
                            { width: 22 }
                        ];

                    } else if (template === 'simple') {
                        // SIMPLE mode only has one sheet
                        const simpleSheet = workbook.addWorksheet('Inventory Summary');
                        populateSheet(simpleSheet, dataToExport, 'ລາຍງານ Inventory Summary');
                    } else if (template === 'store') {
                        // --- STORE INVENTORY STANDARD REPORT ---
                        const storeSheet = workbook.addWorksheet('Store Inventory');
                        addLogoToSheet(storeSheet, 'ລາຍງານມາດຕະຖານ Store Inventory');

                        const storeHeaders = [
                            '#',
                            'ບາໂຄ້ດ (Barcode)',
                            'ຊື່ສິນຄ້າ (Item Name)',
                            'ໂລເຄຊັ້ນ (Location)',
                            'ໝວດໝູ່ 1 (Category 1)',
                            'ໝວດໝູ່ 2 (Category 2)',
                            'ປະເພດ (Tag)',
                            'ຄວາມຈຸ (Max QTY)',
                            'QTY ໜ້າຮ້ານ (Store)',
                            'QTY ຫຼັງສາງ (Warehouse)',
                            'QTY DC (DC Stock)',
                            'QTY ຍອດຂາຍ (Sales)',
                            'ສະຖານະ (Status)'
                        ];

                        const hRow = storeSheet.addRow(storeHeaders);
                        hRow.eachCell((cell) => {
                            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Phetsarath OT', size: 11 };
                            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF059669' } }; // Emerald
                            cell.alignment = { vertical: 'middle', horizontal: 'center' };
                        });

                        const statusLabel = (s) => {
                            if (s === 'passed') return 'ຜ່ານ (Passed)';
                            if (s === 'mismatch') return 'ບໍ່ຖືກ (Mismatch)';
                            if (s === 'missing') return 'ຂາດ (Missing)';
                            if (s === 'incomplete') return 'ບໍ່ຄົບ (Incomplete)';
                            return s || '';
                        };

                        const statusBg = (s) => {
                            if (s === 'passed') return 'FFDCFCE7';
                            if (s === 'mismatch') return 'FFFEE2E2';
                            if (s === 'missing') return 'FFE0F2FE';
                            if (s === 'incomplete') return 'FFFFF7ED';
                            return null;
                        };

                        dataToExport.forEach((res, i) => {
                            const rowData = [
                                i + 1,
                                sanitize(res.barcode),
                                sanitize(res.masterItemName || res.itemName || ''),
                                sanitize(res.rackLocation || '—'),
                                sanitize(res.category1 || ''),
                                sanitize(res.category2 || ''),
                                sanitize(res.productTag || ''),
                                res.maxQty != null ? Number(res.maxQty) : '',
                                isNaN(Number(res.qty)) ? 0 : Number(res.qty),
                                isNaN(Number(res.warehouseQty)) ? 0 : Number(res.warehouseQty),
                                isNaN(Number(res.dcQty)) ? 0 : Number(res.dcQty),
                                res.salesQty != null ? Number(res.salesQty) : 0,
                                statusLabel(res.status)
                            ];
                            const excelRow = storeSheet.addRow(rowData);
                            const bg = statusBg(res.status);
                            if (bg) {
                                excelRow.getCell(13).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
                            }
                            excelRow.getCell(1).alignment = { horizontal: 'center' };
                        });

                        storeSheet.columns = [
                            { width: 6 }, { width: 17 }, { width: 35 }, { width: 15 },
                            { width: 18 }, { width: 18 }, { width: 14 }, { width: 12 },
                            { width: 14 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 18 }
                        ];

                    } else if (template === 'standard') {
                        // STANDARD mode breaks data into multiple detailed sheets
                        const allSheet = workbook.addWorksheet('All Data');
                        const correctSheet = workbook.addWorksheet('Passed');
                        const mismatchSheet = workbook.addWorksheet('Mismatch');
                        const missingSheet = workbook.addWorksheet('Missing or Incomplete');
                        const zeroQtySheet = workbook.addWorksheet('Zero QTY');

                        populateSheet(allSheet, dataToExport, 'ລາຍງານ All Data');
                        populateSheet(correctSheet, dataToExport.filter(r => r.status === 'passed'), 'ລາຍງານ Passed');
                        populateSheet(mismatchSheet, dataToExport.filter(r => r.status === 'mismatch'), 'ລາຍງານ Mismatch');
                        populateSheet(missingSheet, dataToExport.filter(r => r.status === 'missing' || r.status === 'incomplete'), 'ລາຍງານ Missing or Incomplete');
                        populateSheet(zeroQtySheet, dataToExport.filter(r => Number(r.qty || 0) === 0), 'ລາຍງານ Zero QTY');

                        // Fetch and populate Master Data Reference sheet
                        const dataSheet = workbook.addWorksheet('Master Data Reference');
                        addLogoToSheet(dataSheet, 'Master Data Reference');
                        const cloudMaster = await fetchMasterFromSupabase();
                        if (cloudMaster && cloudMaster.length > 0) {
                            const mhRow = dataSheet.addRow(['Barcode', 'Item Name', 'Category 1', 'Category 2', 'Qty']);
                            mhRow.eachCell((cell) => {
                                cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
                            });
                            cloudMaster.forEach(mRow => {
                                dataSheet.addRow([
                                    sanitize(mRow.barcode || ''),
                                    sanitize(mRow.item_name || mRow.product_name_la || ''),
                                    sanitize(mRow.category_1 || ''),
                                    sanitize(mRow.category_2 || ''),
                                    isNaN(Number(mRow.qty)) ? 0 : Number(mRow.qty)
                                ]);
                            });
                            dataSheet.columns = [{ width: 15 }, { width: 30 }, { width: 15 }, { width: 15 }, { width: 12 }];
                        }
                    }
                }
            } else {
                if (!rawFile || !locationSheetName) return;
                const arrayBuffer = await rawFile.arrayBuffer();
                await workbook.xlsx.load(arrayBuffer);
                const worksheet = workbook.getWorksheet(locationSheetName);
                if (worksheet) {
                    const cols = { qty: 7, sys: 8, status: 9, remark: 10, date: 11, user: 12 };
                    const header = worksheet.getRow(1);
                    header.getCell(cols.qty).value = 'Actual QTY';
                    header.getCell(cols.sys).value = 'System QTY';
                    header.getCell(cols.status).value = 'Status';
                    header.getCell(cols.remark).value = 'Remarks';
                    header.getCell(cols.date).value = 'Update Date';
                    header.getCell(cols.user).value = 'Verifier';
                    [cols.qty, cols.sys, cols.status, cols.remark, cols.date, cols.user].forEach(col => {
                        header.getCell(col).font = { bold: true };
                    });
                    dataToExport.forEach(res => {
                        const excelRowNumber = res.rowIndex + 1;
                        const row = worksheet.getRow(excelRowNumber);
                        if (!row) return;
                        row.getCell(cols.qty).value = Number(res.qty || 0);
                        row.getCell(cols.sys).value = Number(res.masterQty || 0);
                        row.getCell(cols.status).value = res.status === 'passed' ? 'Passed' : res.status === 'mismatch' ? 'Mismatch' : 'Missing';
                        row.getCell(cols.remark).value = sanitize(res.status === 'passed' ? 'Complete' : (res.reason || '-'));
                        row.getCell(cols.date).value = res.updatedAt ? new Date(res.updatedAt).toLocaleDateString() : '';
                        row.getCell(cols.user).value = sanitize(res.updatedBy || '');
                    });
                }
            }

            // Set default font + dark borders to all cells + auto column width
            workbook.eachSheet((sheet) => {
                // Track max char widths per column for auto-fit
                const colWidths = {};
                sheet.eachRow((row) => {
                    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
                        const currentFont = cell.font || {};
                        cell.font = {
                            ...currentFont,
                            name: 'Phetsarath OT',
                            size: currentFont.size || 11
                        };
                        // Dark black border on every data cell
                        if (cell.value !== null && cell.value !== '') {
                            cell.border = {
                                top: { style: 'thin', color: { argb: 'FF000000' } },
                                left: { style: 'thin', color: { argb: 'FF000000' } },
                                bottom: { style: 'thin', color: { argb: 'FF000000' } },
                                right: { style: 'thin', color: { argb: 'FF000000' } }
                            };
                        }
                        // Track max text width for auto-fit
                        const textLen = String(cell.value ?? '').length;
                        if (!colWidths[colNumber] || textLen > colWidths[colNumber]) {
                            colWidths[colNumber] = textLen;
                        }
                    });
                });
                // Apply auto column widths (min 10, max 50)
                sheet.columns.forEach((col, i) => {
                    const measured = (colWidths[i + 1] || 0) + 4; // +4 padding
                    const existing = col.width || 0;
                    col.width = Math.min(50, Math.max(10, measured, existing));
                });
            });

            const buffer = await workbook.xlsx.writeBuffer();
            const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const branchStr = currentBranch ? `${currentBranch.toUpperCase()}_` : '';
            a.download = `JoahTools_${branchStr}${template.toUpperCase()}_${new Date().toISOString().split('T')[0]}.xlsx`;
            a.click();
        } catch (e) {
            console.error('Export Error:', e);
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <>
            <LanguageWarningModal
                isOpen={showLanguageWarning}
                onClose={() => setShowLanguageWarning(false)}
            />

            <div className="space-y-6 animate-fade-in-up">
                {/* Action Bar */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-[3rem] p-3 sm:p-6 xl:p-8 flex flex-col xl:flex-row gap-3 sm:gap-8 items-stretch xl:items-center border-[1.5px] border-slate-200/80 dark:border-slate-800 shadow-lg relative z-50">
                    <div className="flex-1 w-full grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-6">
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-6 flex items-center pointer-events-none">
                                <Search className="text-slate-400 group-focus-within:text-emerald-500 transition-colors drop-shadow-sm" size={20} strokeWidth={2.5} />
                            </div>
                            <input
                                ref={searchInputRef}
                                type="text" placeholder="ຄົ້ນຫາບາໂຄ້ດ, ສິນຄ້າ ຫຼື ໂລເຄຊັ້ນ..."
                                className={`w-full bg-slate-50/60 dark:bg-slate-800/60 pl-12 sm:pl-16 pr-10 sm:pr-14 py-3 sm:py-4 rounded-2xl sm:rounded-[2rem] text-xs sm:text-sm font-black tracking-wide text-slate-700 dark:text-white border-2 focus:bg-white dark:focus:bg-slate-800 focus:outline-none transition-all placeholder:text-slate-400/70 shadow-inner ${searchTerm.length > 0 && filteredResults.length > 0 && !filteredResults.some(r => r.barcode === searchTerm)
                                    ? 'border-red-500 ring-4 ring-red-500/20 animate-pulse'
                                    : 'border-slate-200/60 dark:border-slate-700/50 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-400/10'
                                    }`}
                                value={searchTerm}
                                onChange={(e) => {
                                    setSearchTerm(e.target.value.replace(/\s+/g, ''));
                                    setCurrentPage(1);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === ' ') e.preventDefault();
                                    if (e.key === 'Enter' && searchTerm.length >= 5) {
                                        // 💡 NEW LOGIC: Check for Thai/Lao characters or no numbers (Language forgot to switch)
                                        const hasThaiLao = /[\u0E00-\u0E7F\u0E80-\u0EFF]/.test(searchTerm);
                                        const hasNoNumbers = !/\d/.test(searchTerm);

                                        if (hasThaiLao || hasNoNumbers) {
                                            const audio = new Audio(barcodeNotCorrectSound);
                                            audio.play().catch(err => console.error("Error playing sound:", err));
                                            setShowLanguageWarning(true);
                                            return;
                                        }

                                        // 💡 NEW LOGIC: Check if exact barcode exists in filtered results
                                        const exactMatch = filteredResults.find(r => r.barcode === searchTerm);

                                        // If no exact match is found, prompt to Quick Add
                                        if (!exactMatch) {
                                            if (dbSource !== 'supabase') {
                                                alert('⚠️ Please connect to Cloud first.');
                                                return;
                                            }

                                            if (window.confirm(`ສິນຄ້ານີ້ບໍ່ມີໃນ Store_Inventory ຫຼື ຍັງບໍ່ໄດ້ສະແກນໃນໂລເຄຊັ້ນນີ້, ຕ້ອງການເພີ່ມໃໝ່ເລີຍບໍ່? (Barcode: ${searchTerm})`)) {
                                                setQuickAddForm({
                                                    barcode_no: searchTerm,
                                                    item_name: '',
                                                    rack_location: localStorage.getItem('joah_last_rack_location') || '',
                                                    category_1_actual: '',
                                                    category_2_actual: '',
                                                    qty: 0,
                                                    remarks: ''
                                                });
                                                setShowQuickAdd(true);
                                            }
                                        }
                                    }
                                }}
                            />
                            <button
                                onClick={() => setShowScanner(true)}
                                className="absolute right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-2xl bg-white dark:bg-slate-700 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 shadow-sm border border-slate-200 dark:border-slate-600 hover:border-emerald-200 dark:hover:bg-emerald-900/30 transition-all hover:-translate-y-0.5 hover:shadow-md active:translate-y-0"
                                title="Scan Barcode"
                            >
                                <ScanLine size={18} strokeWidth={2.5} />
                            </button>
                        </div>
                        <div className="relative group">
                            <div className="absolute inset-y-0 left-6 flex items-center pointer-events-none">
                                <Filter className="text-slate-400 group-focus-within:text-emerald-500 transition-colors drop-shadow-sm" size={20} strokeWidth={2.5} />
                            </div>
                            <select
                                className="w-full bg-slate-50/60 dark:bg-slate-800/60 pl-12 sm:pl-16 pr-10 sm:pr-14 py-3 sm:py-4 rounded-2xl sm:rounded-[2rem] text-xs sm:text-sm font-black tracking-wide text-slate-700 dark:text-white border-2 border-slate-200/60 dark:border-slate-700/50 focus:bg-white dark:focus:bg-slate-800 focus:border-emerald-400 focus:ring-4 focus:ring-emerald-400/10 outline-none transition-all appearance-none cursor-pointer shadow-inner"
                                value={filterStatus} onChange={(e) => { onFilterChange(e.target.value); setCurrentPage(1); }}
                            >
                                <option value="all">{t('results.filterAll')}</option>
                                <option value="passed">{t('results.filterPassed')}</option>
                                <option value="mismatch">{t('results.filterMismatch')}</option>
                                <option value="missing">{t('results.filterIncomplete')}</option>
                                <option value="zero">{t('results.filterZero')}</option>
                                <option value="hasQty">{t('results.filterHasQty')}</option>
                                <option value="odooDiff">{t('results.filterOdooDiff')}</option>
                            </select>
                            <ChevronDown className="absolute right-6 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18} strokeWidth={2.5} />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 w-full xl:w-auto xl:border-l-2 border-slate-100 dark:border-slate-800 pt-2 sm:pt-6 xl:pt-0 xl:pl-8">
                        <div className="relative">
                            <button
                                onClick={() => setShowExportDropdown(!showExportDropdown)}
                                disabled={isExporting}
                                className="bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-500 hover:from-emerald-400 hover:via-teal-400 hover:to-teal-400 text-white shadow-[0_10px_20px_-5px_rgba(16,185,129,0.5)] transition-all hover:-translate-y-1 py-3 sm:py-4 px-5 sm:px-8 rounded-2xl sm:rounded-[2rem] text-[10px] sm:text-xs flex items-center justify-center gap-2 sm:gap-3 font-black tracking-widest uppercase active:translate-y-0"
                            >
                                {isExporting ? <Loader2 className="animate-spin" size={16} /> : <Download size={16} />}
                                <span>{t('results.exportExcel')}</span>
                                <ChevronDown size={14} className={`transition-transform duration-300 ${showExportDropdown ? 'rotate-180' : ''}`} />
                            </button>

                            {/* Export Dropdown Menu */}
                            {showExportDropdown && (
                                <div className="absolute top-full right-0 mt-3 w-72 bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl border-2 border-slate-100 dark:border-slate-800 overflow-hidden z-[100] animate-fade-in-up">
                                    <div className="p-4 bg-slate-50/50 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
                                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{t('results.exportTemplate')}</p>
                                    </div>
                                    <div className="p-2">
                                        {/* RO SVL Option */}
                                        <button
                                            onClick={() => handleExportWithColor('ro-svl')}
                                            className="w-full p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800/70 transition-all flex items-center gap-3.5 group text-left mb-2"
                                        >
                                            <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 group-hover:scale-110 transition-transform shrink-0">
                                                <FileSpreadsheet size={18} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <p className="text-xs font-black text-indigo-950 dark:text-indigo-100 uppercase truncate">ອອກບິນ RO ຈາກສາຂາ {crossTargetShort}</p>
                                                    <span className="text-[8px] px-1.5 py-0.5 rounded font-black bg-indigo-600 text-white shrink-0">{crossTargetShort}</span>
                                                </div>
                                                <p className="text-[9px] font-bold text-indigo-600/80 dark:text-indigo-400/80 mt-0.5 truncate">ກອງສະເພາະສິນຄ້າທີ່ "ອາໂອ done" (ສາງ {crossTargetShort} ພໍສັ່ງ)</p>
                                            </div>
                                        </button>

                                        {/* RO DC Option */}
                                        <button
                                            onClick={() => handleExportWithColor('ro-dc')}
                                            className="w-full p-3.5 rounded-2xl bg-violet-50/70 dark:bg-violet-950/40 hover:bg-violet-100/80 dark:hover:bg-violet-900/50 border border-violet-200/70 dark:border-violet-800/70 transition-all flex items-center gap-3.5 group text-left mb-2"
                                        >
                                            <div className="p-2.5 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 group-hover:scale-110 transition-transform shrink-0">
                                                <FileSpreadsheet size={18} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <p className="text-xs font-black text-violet-950 dark:text-violet-100 uppercase truncate">ອອກບິນ RO ຈາກ DC</p>
                                                    <span className="text-[8px] px-1.5 py-0.5 rounded font-black bg-violet-600 text-white shrink-0">DC</span>
                                                </div>
                                                <p className="text-[9px] font-bold text-violet-600/80 dark:text-violet-400/80 mt-0.5 truncate">ກອງສະເພາະສິນຄ້າທີ່ "ຕ້ອງການ ອາໂອ DC" (ສາງ {crossTargetShort} ບໍ່ພໍ)</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('store')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 group-hover:scale-110 transition-transform">
                                                <Database size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">ລາຍງານໜ້າຮ້ານ (Store Report)</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">QTY ໜ້າຮ້ານ + ຫຼັງສາງ + DC + ຍອດຂາຍ</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('standard')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-500 group-hover:scale-110 transition-transform">
                                                <FileSpreadsheet size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">{t('results.stdReport')}</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">{t('results.stdReportDesc')}</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('audit')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-500 group-hover:scale-110 transition-transform">
                                                <AlertTriangle size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">{t('results.auditFocus')}</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">{t('results.auditFocusDesc')}</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('simple')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-500 group-hover:scale-110 transition-transform">
                                                <ClipboardList size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">{t('results.simpleSum')}</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">{t('results.simpleSumDesc')}</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('odoo-adjustment')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-600 group-hover:scale-110 transition-transform">
                                                <RotateCw size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">{t('results.odooAdj')}</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">{t('results.odooAdjDesc')}</p>
                                            </div>
                                        </button>

                                        <button
                                            onClick={() => handleExportWithColor('auto-fix')}
                                            className="w-full p-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all flex items-center gap-4 group text-left"
                                        >
                                            <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-600 group-hover:scale-110 transition-transform">
                                                <Sparkles size={18} />
                                            </div>
                                            <div className="flex-1">
                                                <p className="text-xs font-black text-slate-800 dark:text-white uppercase">Auto-Fix Preview</p>
                                                <p className="text-[9px] font-bold text-slate-400 mt-0.5">ແປງ Mismatch ທັງໝົດໃຫ້ຕົງ Master (Preview ເທົ່ານັ້ນ)</p>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        {onRefresh && (
                            <button onClick={handleManualRefresh} disabled={isRefreshing || cooldownRemaining > 0} className={`bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 hover:border-emerald-300 dark:hover:border-emerald-700 text-slate-600 dark:text-slate-300 hover:text-emerald-600 py-3 sm:py-4 px-5 sm:px-8 rounded-2xl sm:rounded-[2rem] text-[10px] sm:text-xs font-black shadow-sm hover:shadow-[0_10px_20px_-5px_rgba(16,185,129,0.15)] transition-all hover:-translate-y-1 flex items-center justify-center gap-2 sm:gap-3 uppercase tracking-widest active:translate-y-0 ${cooldownRemaining > 0 ? 'opacity-50 cursor-not-allowed' : ''}`}>
                                <RotateCw size={18} strokeWidth={2.5} className={isRefreshing ? 'animate-spin' : ''} />
                                <span className="hidden sm:inline">{isRefreshing ? t('results.loading') : cooldownRemaining > 0 ? `ລໍຖ້າ ${Math.floor(cooldownRemaining / 60)}:${(cooldownRemaining % 60).toString().padStart(2, '0')}` : t('navbar.refresh')}</span>
                            </button>
                        )}
                        <button
                            onClick={() => setShowSalesLogModal(true)}
                            className="bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 hover:border-teal-300 dark:hover:border-teal-700 text-slate-600 dark:text-slate-300 hover:text-teal-600 py-3 sm:py-4 px-5 sm:px-8 rounded-2xl sm:rounded-[2rem] text-[10px] sm:text-xs font-black shadow-sm hover:shadow-[0_10px_20px_-5px_rgba(20,184,166,0.15)] transition-all hover:-translate-y-1 flex items-center justify-center gap-2 sm:gap-3 uppercase tracking-widest active:translate-y-0"
                            title="Sales Movement Log"
                        >
                            <History size={18} strokeWidth={2.5} />
                            <span className="hidden sm:inline">Movement Log</span>
                        </button>
                        {isAdminUser && dbSource === 'supabase' && (
                            <button
                                onClick={() => setShowDeleteApprovalModal(true)}
                                className={`relative bg-white dark:bg-slate-800 border-2 py-3 sm:py-4 px-4 sm:px-6 rounded-2xl sm:rounded-[2rem] text-[10px] sm:text-xs font-black shadow-sm transition-all hover:-translate-y-1 active:translate-y-0 flex items-center justify-center gap-2 uppercase tracking-widest ${
                                    pendingDeleteTotalCount > 0
                                        ? 'border-rose-400 dark:border-rose-600 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300 dark:hover:border-rose-700 hover:text-rose-600'
                                }`}
                                title="ກວດສອບ ແລະ ອະນຸມັດຄຳຂໍແຈ້ງລຶບໂລເຄຊັ້ນ"
                            >
                                <ShieldCheck size={17} strokeWidth={2.5} />
                                <span className="hidden sm:inline">ຄຳຂໍແຈ້ງລຶບ</span>
                                {pendingDeleteTotalCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none">
                                        {pendingDeleteTotalCount}
                                    </span>
                                )}
                            </button>
                        )}
                        {isPhonthong && (
                            <button
                                onClick={() => setShowResetRoModal(true)}
                                disabled={roPopulatedStats.totalUnique === 0}
                                className={`bg-white dark:bg-slate-800 border-2 py-3 sm:py-4 px-4 sm:px-6 rounded-2xl sm:rounded-[2rem] text-[10px] sm:text-xs font-black shadow-sm transition-all flex items-center justify-center gap-2 uppercase tracking-widest ${
                                    roPopulatedStats.totalUnique > 0
                                        ? 'border-rose-200 dark:border-rose-800/70 hover:border-rose-400 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:-translate-y-1 active:translate-y-0 cursor-pointer'
                                        : 'border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                }`}
                                title="ລ້າງຄ່ານັບຕົວຈິງ / ຈຳນວນສັ່ງ RO"
                            >
                                <Trash2 size={16} strokeWidth={2.5} />
                                <span className="hidden sm:inline">ລ້າງຄ່າ RO</span>
                                {roPopulatedStats.totalUnique > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-[10px] font-black">
                                        {roPopulatedStats.totalUnique}
                                    </span>
                                )}
                            </button>
                        )}
                    </div>
                </div>

                {/* Table Area (Conditionally mounted by viewport — halves DOM nodes) */}
                <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200/80 dark:border-slate-800 shadow-xl shadow-slate-200/50 dark:shadow-black/20 overflow-hidden mt-6">
                    {isDesktopViewport ? (
                    <div className="overflow-x-auto custom-scrollbar">
                        <table className="w-full text-left border-collapse min-w-[1000px] whitespace-nowrap">
                            <thead>
                                <tr className="bg-slate-100/80 dark:bg-slate-800/80">
                                    <th className="px-8 py-6 text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">#</th>
                                    <th className="px-6 py-6 text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.barcode')} / {t('results.itemName')}</th>
                                    <th className="px-6 py-6 text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.location')}</th>
                                    <th className="px-6 py-6 text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.category1')} & {t('results.category2')}</th>
                                    <th className="px-6 py-6 text-left text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.productTagCol')}</th>
                                    {/* ລວມທັງໝົດ = ໜ້າຮ້ານ + ຫຼັງສາງ */}
                                    {!isPhonthong && (
                                        <th className="px-6 py-6 text-center text-xs font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-amber-50/50 dark:bg-amber-900/10">
                                            <span>ລວມທັງໝົດຂອງສາຂາ</span>
                                        </th>
                                    )}
                                    <th
                                        onClick={() => handleSort('qty')}
                                        className="px-6 py-6 text-center text-sm font-black text-emerald-600 dark:text-emerald-400 border-b-2 border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors group/head tracking-wider"
                                    >
                                        <div className="flex items-center justify-center gap-2">
                                            {t('results.shopQty')}
                                            <div className={`transition-all duration-300 ${sortConfig.key === 'qty' ? 'text-emerald-500 scale-110' : 'text-emerald-300 group-hover/head:text-emerald-500'}`}>
                                                {sortConfig.key === 'qty' ? (
                                                    sortConfig.direction === 'asc' ? <ChevronDown size={16} strokeWidth={3} /> : <ChevronDown size={16} className="rotate-180" strokeWidth={3} />
                                                ) : <ArrowUpDown size={16} strokeWidth={3} />}
                                            </div>
                                        </div>
                                    </th>
                                    {/* 🆕 สต็อกสาขาปลายทาง (ສະເພາະສາງ) */}
                                    {isPhonthong && (
                                        <th
                                            onClick={() => handleSort('sivilayWarehouseQty')}
                                            className="px-6 py-6 text-center text-xs font-black text-sky-600 dark:text-sky-300 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-sky-50/50 dark:bg-sky-950/20 cursor-pointer hover:bg-sky-100/50 dark:hover:bg-sky-900/30 transition-colors group/sivilayhead tracking-wider"
                                            title={`ຄລິກເພື່ອລຽງລຳດັບ: ຈຳນວນສາງ ${crossTargetName}`}
                                        >
                                            <div className="flex items-center justify-center gap-1.5">
                                                <div className="flex flex-col items-center">
                                                    <span>ຈຳນວນ {crossTargetName}</span>
                                                    <span className="text-[9px] text-sky-500/70 dark:text-sky-400/70 font-bold lowercase">(ສະເພາະສາງ)</span>
                                                </div>
                                                <div className={`transition-all duration-300 ${sortConfig.key === 'sivilayWarehouseQty' ? 'text-sky-500 scale-110' : 'text-sky-300 group-hover/sivilayhead:text-sky-500'}`}>
                                                    {sortConfig.key === 'sivilayWarehouseQty' ? (
                                                        sortConfig.direction === 'asc' ? <ChevronDown size={16} strokeWidth={3} /> : <ChevronDown size={16} className="rotate-180" strokeWidth={3} />
                                                    ) : <ArrowUpDown size={16} strokeWidth={3} />}
                                                </div>
                                            </div>
                                        </th>
                                    )}
                                    {/* 🆕 ສາຂາ ໂພນຕ້ອງ: ເພີ່ມ 5 ຫ້ອງໃໝ່ (Placeholder) */}
                                    {isPhonthong && (
                                        <>
                                            {/* 1. ຈຳນວນຍັງເຫຼືອ ຕົວຈິງ */}
                                            <th className="px-6 py-6 text-center text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-emerald-50/30 dark:bg-emerald-950/20" title="Double click ເພື່ອໃສ່ຄ່ານັບຕົວຈິງ">
                                                <div className="flex flex-col items-center">
                                                    <span>ຈຳນວນຍັງເຫຼືອຕົວຈິງ</span>
                                                    <span className="text-[9px] text-emerald-500 font-bold lowercase"> (Double-click)</span>
                                                </div>
                                            </th>

                                            {/* 🆕 1.1 ສ່ວນຕ່າງ (Diff) */}
                                            <th className="px-6 py-6 text-center text-xs font-black text-rose-600 dark:text-rose-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-rose-50/30 dark:bg-rose-950/20">
                                                <div className="flex flex-col items-center">
                                                    <span>ສ່ວນຕ່າງ</span>
                                                    <span className="text-[9px] text-rose-500 font-bold lowercase">(Variance)</span>
                                                </div>
                                            </th>

                                            {/* 2. ຈຳນວນສັ່ງ */}
                                            <th className="px-6 py-6 text-center text-xs font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-amber-50/30 dark:bg-amber-950/20" title="Double click ເພື່ອກອກຈຳນວນສັ່ງ">
                                                <div className="flex flex-col items-center">
                                                    <span>ຈຳນວນສັ່ງ</span>
                                                    <span className="text-[9px] text-amber-500/80 font-bold lowercase">(Double-click)</span>
                                                </div>
                                            </th>

                                            {/* 3. ໂລເຄຊັ່ນ ສາງປາຍທາງ (ສະເພາະສາງ) */}
                                            <th className="px-5 py-6 text-center text-xs font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-indigo-50/30 dark:bg-indigo-950/20 min-w-[200px]">
                                                <div className="flex flex-col items-center gap-0.5">
                                                    <span>ໂລເຄຊັ່ນ {crossTargetShort}</span>
                                                    <span className="text-[9px] text-indigo-500/80 font-bold lowercase">(ສະເພາະສາງ {crossTargetShort})</span>
                                                </div>
                                            </th>

                                            {/* 4. ສັ່ງຈາກ Dc */}
                                            <th className="px-6 py-6 text-center text-xs font-black text-violet-600 dark:text-violet-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-violet-50/30 dark:bg-violet-950/20">
                                                <div className="flex flex-col items-center">
                                                    <span>ສັ່ງຈາກ DC</span>
                                                    <span className="text-[9px] text-violet-500/80 font-bold lowercase">(Order - {crossTargetShort})</span>
                                                </div>
                                            </th>

                                            {/* 5. ສະຖານະ RO (Status) */}
                                            <th className="px-6 py-6 text-center text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700 bg-emerald-50/30 dark:bg-emerald-950/20 min-w-[160px]">
                                                <div className="flex flex-col items-center">
                                                    <span>ສະຖານະ RO</span>
                                                    <span className="text-[9px] text-emerald-500 font-bold lowercase">(Status)</span>
                                                </div>
                                            </th>
                                        </>
                                    )}
                                    {!isPhonthong && (
                                        <th className="px-6 py-6 text-center text-xs font-black text-sky-600 dark:text-sky-400 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700">
                                            {t('results.actualQty')}<br /><span className="text-[10px] opacity-80 font-bold">{t('results.masterQty')}</span>
                                        </th>
                                    )}
                                    {!isPhonthong && (
                                        <th className="px-6 py-6 text-center text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700">
                                            {t('results.dcQty')}<br /><span className="text-[10px] opacity-70 font-bold">{t('results.dcQtySub')}</span>
                                        </th>
                                    )}
                                    <th className="px-6 py-6 text-center text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700">
                                        {t('results.salesQty')}<br /><span className="text-[10px] opacity-70 font-bold">{t('results.salesQtySub')}</span>
                                    </th>
                                    {!isPhonthong && (
                                        <th className="px-6 py-6 text-center text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider border-b-2 border-slate-200 dark:border-slate-700">
                                            {t('results.scrapQty')}<br /><span className="text-[10px] opacity-70 font-bold">{t('results.scrapQtySub')}</span>
                                        </th>
                                    )}
                                    <th className="px-6 py-6 text-center text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.status')}</th>
                                    <th className="px-8 py-6 text-right text-sm font-black text-slate-800 dark:text-slate-200 border-b-2 border-slate-200 dark:border-slate-700 tracking-wider">{t('results.actions')}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                                {isRefreshing ? (
                                    [...Array(5)].map((_, i) => (
                                        <tr key={`skeleton-${i}`} className="animate-pulse bg-white/5">
                                            <td colSpan={isPhonthong ? "11" : "13"} className="px-8 py-6 h-20 bg-slate-100/50"></td>
                                        </tr>
                                    ))
                                ) : currentResults.length > 0 ? (
                                    <>
                                        {/* INJECT PARTIAL MATCH WARNING ROW */}
                                        {searchTerm.length > 0 && !filteredResults.some(r => r.barcode === searchTerm) && (
                                            <tr className="bg-amber-50/50 dark:bg-amber-900/10 border-b-2 border-amber-200 dark:border-amber-800/50 relative z-20">
                                                <td colSpan={isPhonthong ? "11" : "13"} className="px-8 py-4">
                                                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                                                        <div className="flex items-center gap-3 text-amber-700 dark:text-amber-400">
                                                            <div className="p-2 bg-amber-100 dark:bg-amber-900/40 rounded-full">
                                                                <AlertTriangle size={20} strokeWidth={2.5} />
                                                            </div>
                                                            <div>
                                                                <p className="text-sm font-black uppercase tracking-wider">ບໍ່ພົບບາໂຄດທີ່ກົງກັນ 100%</p>
                                                                <p className="text-xs font-bold opacity-80 mt-0.5">ບາໂຄດ <span className="font-mono bg-amber-200 dark:bg-amber-800/50 px-1 rounded text-black dark:text-white">{searchTerm}</span> ຍັງບໍ່ມີໃນລະບົບ (ລຸ່ມນີ້ແມ່ນບາໂຄດທີ່ຄ້າຍຄືກັນ)</p>
                                                            </div>
                                                        </div>
                                                        <button
                                                            onClick={() => {
                                                                if (dbSource !== 'supabase') {
                                                                    alert('⚠️ Please connect to Cloud first.');
                                                                    return;
                                                                }
                                                                setQuickAddForm({
                                                                    barcode_no: searchTerm,
                                                                    item_name: '',
                                                                    rack_location: localStorage.getItem('joah_last_rack_location') || '',
                                                                    category_1_actual: '',
                                                                    category_2_actual: '',
                                                                    qty: 0,
                                                                    remarks: ''
                                                                });
                                                                setShowQuickAdd(true);
                                                            }}
                                                            className="bg-emerald-500 hover:bg-emerald-600 text-white py-2.5 px-6 rounded-xl shadow-lg shadow-emerald-500/20 whitespace-nowrap group hover:scale-105 active:scale-95 transition-all text-xs flex items-center gap-2"
                                                        >
                                                            <Plus size={16} className="group-hover:rotate-90 transition-transform" />
                                                            <span className="font-black">ເພີ່ມສິນຄ້ານີ້ເລີຍ</span>
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                        {currentResults.map((row) => (
                                            <tr
                                                key={row.rowIndex}
                                                className="group transition-all duration-500 hover:bg-emerald-500/[0.03] dark:hover:bg-emerald-500/[0.05]"
                                            >
                                                <td className="px-8 py-6 text-xs font-black text-slate-300 dark:text-slate-700">#{row.rowIndex}</td>
                                                <td className="px-6 py-6">
                                                    <div className="flex flex-col gap-2 min-w-[220px] py-1">
                                                        <div className="flex items-center gap-2">
                                                            <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-white dark:bg-slate-100 dark:text-slate-900 text-sm font-black font-mono tracking-wider shadow-sm">{row.barcode}</span>
                                                            <button
                                                                onClick={() => handleOpenQuickPrice(row)}
                                                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-500 text-emerald-600 hover:text-white dark:bg-emerald-950/40 dark:hover:bg-emerald-500 dark:text-emerald-300 dark:hover:text-white border border-emerald-200 dark:border-emerald-800/40 transition-all duration-200 shadow-sm hover:scale-110 active:scale-95 group/btn"
                                                                title="ເບິ່ງລາຍລະອຽດ & ລາຄາສິນຄ້າ (Quick Check Price)"
                                                            >
                                                                <ZoomIn size={14} className="group-hover/btn:rotate-12 transition-transform" />
                                                            </button>
                                                        </div>
                                                        <span className="text-xs font-extrabold text-slate-600 dark:text-slate-300 line-clamp-2 max-w-[280px] leading-relaxed">{row.itemName || row.masterItemName || <span className="opacity-50 italic">Unnamed Item</span>}</span>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-6">
                                                    <div className="flex flex-wrap gap-2 max-w-[200px]">
                                                        {row.racks.map((r, i) => (
                                                            <div key={i} className="group/rack inline-flex flex-col items-start gap-0.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 shadow-sm transition-all font-mono whitespace-nowrap overflow-hidden hover:border-emerald-500/50">
                                                                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                                                    <MapPin size={11} className="text-emerald-500 shrink-0" />
                                                                    <span className="font-black text-slate-700 dark:text-slate-200 tracking-wide uppercase">{r.rackLocation}</span>
                                                                </div>
                                                                <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 pl-4 h-0 opacity-0 group-hover/rack:h-4 group-hover/rack:opacity-100 transition-all duration-300 delay-100 group-hover/rack:delay-[3000ms]">
                                                                    {r.qty} ຊິ້ນ
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-6">
                                                    <div className="flex flex-col gap-2 max-w-[180px]">
                                                        <div className="inline-flex w-fit items-center px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/30 shadow-sm">
                                                            <span className="text-[10px] font-extrabold uppercase tracking-widest truncate">{row.category1 || '-'}</span>
                                                        </div>
                                                        <div className="inline-flex w-fit items-center px-2 py-1 rounded-md bg-slate-50 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 border border-slate-100 dark:border-slate-700/50 shadow-sm">
                                                            <span className="text-[10px] font-bold uppercase tracking-widest truncate">{row.category2 || '-'}</span>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-6">
                                                    <div className="flex flex-col items-stretch gap-2 w-28">
                                                        {row.productTag && (
                                                            <div className={`inline-flex w-full items-center justify-center gap-1.5 px-2.5 py-1 rounded-md shadow-sm border ${row.productTag === 'hook' ? 'bg-violet-50 dark:bg-violet-900/20 text-violet-600 dark:text-violet-400 border-violet-200 dark:border-violet-800/50' : 'bg-sky-50 dark:bg-sky-900/20 text-sky-600 dark:text-sky-400 border-sky-200 dark:border-sky-800/50'}`}>
                                                                <span>{row.productTag === 'hook' ? '🪝' : '📦'}</span>
                                                                <span className="text-[10px] font-extrabold uppercase tracking-widest">{row.productTag}</span>
                                                            </div>
                                                        )}
                                                        {row.maxQty && (
                                                            <div className="inline-flex w-full items-center justify-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shadow-sm">
                                                                <span className="text-[10px] font-bold uppercase tracking-widest">{t('results.maxQtyLabel')} {row.maxQty}</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>
                                                {/* ລວມທັງໝົດ = ໜ້າຮ້ານ(รวมทุกชั้น) + ຫຼັງສາງ + DC */}
                                                {!isPhonthong && (
                                                    <td className="px-6 py-6 text-center bg-amber-50/30 dark:bg-amber-900/10 group/total">
                                                        <div className="flex flex-col items-center relative">
                                                            <span className={`text-2xl font-black leading-none ${((barcodeTotals[row.barcode] || 0) + (row.warehouseQty || 0) + (row.dcQty || 0)) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                {(barcodeTotals[row.barcode] || 0) + (row.warehouseQty || 0) + (row.dcQty || 0)}
                                                            </span>

                                                            {/* Hover Tooltip Breakdown: Q = F + T + D */}
                                                            <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 opacity-0 group-hover/total:opacity-100 transition-opacity pointer-events-none z-20">
                                                                <div className="bg-slate-900 text-white text-[10px] py-2 px-3 rounded-xl shadow-xl whitespace-nowrap border border-slate-700">
                                                                    <div className="flex flex-col gap-1">
                                                                        <div className="flex justify-between gap-4"><span className="text-emerald-300">ຊັ້ນນີ້ (Rack Qty):</span> <span className="font-mono text-emerald-300">{row.qty || 0}</span></div>
                                                                        <div className="border-t border-white/20 my-0.5"></div>
                                                                        <div className="flex justify-between gap-4"><span>ທັງສາຂາ (All Racks F):</span> <span className="font-mono">{barcodeTotals[row.barcode] || 0}</span></div>
                                                                        <div className="flex justify-between gap-4"><span>ຫຼັງສາງ (T):</span> <span className="font-mono">{row.warehouseQty || 0}</span></div>
                                                                        <div className="flex justify-between gap-4"><span>DC (D):</span> <span className="font-mono">{row.dcQty || 0}</span></div>
                                                                        <div className="border-t border-white/20 my-0.5"></div>
                                                                        <div className="flex justify-between gap-4 text-amber-300 font-bold"><span>Q = F(All)+T+D:</span> <span className="font-mono">{(barcodeTotals[row.barcode] || 0) + (row.warehouseQty || 0) + (row.dcQty || 0)}</span></div>
                                                                    </div>
                                                                </div>
                                                                <div className="w-2 h-2 bg-slate-900 rotate-45 mx-auto -mt-1 border-r border-b border-slate-700"></div>
                                                            </div>

                                                            <div className="text-[9px] font-black text-amber-500 uppercase tracking-widest mt-1">
                                                                Q (TOTAL)
                                                            </div>
                                                        </div>
                                                    </td>
                                                )}
                                                <td className="px-6 py-6">
                                                    <div className="flex flex-col items-center gap-1">
                                                        <div className="flex flex-col items-center px-3 py-1.5 bg-emerald-50 dark:bg-emerald-900/20 rounded-lg border border-emerald-100 dark:border-emerald-800/50 min-w-[70px]">
                                                            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 leading-none">{barcodeTotals[row.barcode] || 0}</span>
                                                            <div className="text-[9px] font-black text-emerald-600/70 dark:text-emerald-400/70 uppercase tracking-widest mt-1">ລວມໜ້າຮ້ານ</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                {/* 🆕 สต็อกสาขา ສີວິໄລ (ສະເພາະສາຂາ ໂພນຕ້ອງ - ສະເພາະສາງ SVL) */}
                                                {isPhonthong && (
                                                    <td className="px-6 py-6 text-center bg-sky-50/20 dark:bg-sky-950/10">
                                                        <div className="flex flex-col items-center">
                                                            <div className={`flex flex-col items-center px-3 py-1.5 rounded-lg border min-w-[70px] ${(row.sivilayWarehouseQty || 0) > 0 ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800 text-sky-600 dark:text-sky-300' : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'}`}>
                                                                <span className="text-2xl font-black leading-none">
                                                                    {row.sivilayWarehouseQty || 0}
                                                                </span>
                                                                <div className="text-[9px] font-black uppercase tracking-widest mt-1 opacity-80">
                                                                    ສາງ {crossTargetShort}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                )}
                                                {/* 🆕 ສາຂາ ໂພນຕ້ອງ: ເພີ່ມ 5 ຫ້ອງໃໝ່ (Placeholder) */}
                                                {isPhonthong && (
                                                    <>
                                                        {/* 1. ຈຳນວນຍັງເຫຼືອ ຕົວຈິງ (Double-click to edit, default null) */}
                                                        {(() => {
                                                            const storeTotal = barcodeTotals[row.barcode] || 0;
                                                            const hasCustomCount = physicalCounts[row.barcode] !== undefined && physicalCounts[row.barcode] !== null && physicalCounts[row.barcode] !== '';
                                                            const physicalValue = hasCustomCount ? Number(physicalCounts[row.barcode]) : null;
                                                            const diff = hasCustomCount ? (physicalValue - storeTotal) : null;
                                                            const isEditing = editingPhysicalBarcode === row.barcode;

                                                            return (
                                                                <>
                                                                    <td
                                                                        onDoubleClick={() => setEditingPhysicalBarcode(row.barcode)}
                                                                        className="relative px-6 py-6 text-center bg-emerald-50/10 dark:bg-emerald-950/5 cursor-pointer hover:bg-emerald-100/30 dark:hover:bg-emerald-900/20 transition-colors group/phys"
                                                                        title="Double click ເພື່ອກອກຄ່ານັບຕົວຈິງ"
                                                                    >
                                                                        {hasCustomCount && !isEditing && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    handleSavePhysicalCount(row.barcode, '');
                                                                                }}
                                                                                className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 hover:bg-rose-500 hover:text-white opacity-0 group-hover/phys:opacity-100 transition-all flex items-center justify-center shadow-xs"
                                                                                title="ລ້າງຄ່ານັບຕົວຈິງ"
                                                                            >
                                                                                <X size={11} strokeWidth={3} />
                                                                            </button>
                                                                        )}
                                                                        <div className="flex flex-col items-center">
                                                                            {isEditing ? (
                                                                                <input
                                                                                    type="number"
                                                                                    autoFocus
                                                                                    defaultValue={hasCustomCount ? physicalValue : ''}
                                                                                    placeholder="0"
                                                                                    className="w-20 px-2 py-1 text-center font-black text-xl text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-800 border-2 border-emerald-500 rounded-lg shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-400"
                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                    onKeyDown={(e) => {
                                                                                        if (e.key === 'Enter') {
                                                                                            handleSavePhysicalCount(row.barcode, e.target.value);
                                                                                            setEditingPhysicalBarcode(null);
                                                                                        } else if (e.key === 'Escape') {
                                                                                            setEditingPhysicalBarcode(null);
                                                                                        }
                                                                                    }}
                                                                                    onBlur={(e) => {
                                                                                        handleSavePhysicalCount(row.barcode, e.target.value);
                                                                                        setEditingPhysicalBarcode(null);
                                                                                    }}
                                                                                />
                                                                            ) : (
                                                                                <span className={`text-2xl font-black leading-none group-hover/phys:scale-110 transition-transform ${hasCustomCount ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-600'
                                                                                    }`}>
                                                                                    {hasCustomCount ? physicalValue : '—'}
                                                                                </span>
                                                                            )}
                                                                            <div className="text-[9px] font-bold text-emerald-500/70 uppercase tracking-widest mt-1">
                                                                                {hasCustomCount ? 'ນັບຕົວຈິງ' : 'ຍັງບໍ່ໄດ້ນັບ'}
                                                                            </div>
                                                                        </div>
                                                                    </td>

                                                                    {/* 🆕 1.1 ສ່ວນຕ່າງ (Diff) */}
                                                                    <td className="px-6 py-6 text-center bg-rose-50/10 dark:bg-rose-950/5">
                                                                        <div className="flex flex-col items-center">
                                                                            {diff !== null ? (
                                                                                <>
                                                                                    <span className={`text-2xl font-black leading-none ${diff < 0
                                                                                        ? 'text-rose-600 dark:text-rose-400'
                                                                                        : diff > 0
                                                                                            ? 'text-sky-600 dark:text-sky-400'
                                                                                            : 'text-slate-400 dark:text-slate-500'
                                                                                        }`}>
                                                                                        {diff > 0 ? `+${diff}` : diff}
                                                                                    </span>
                                                                                    <div className={`text-[9px] font-black uppercase tracking-widest mt-1 ${diff < 0 ? 'text-rose-500' : diff > 0 ? 'text-sky-500' : 'text-slate-400'
                                                                                        }`}>
                                                                                        {diff < 0 ? 'ຂາດ' : diff > 0 ? 'ເກີນ' : 'ພໍດີ'}
                                                                                    </div>
                                                                                </>
                                                                            ) : (
                                                                                <>
                                                                                    <span className="text-xl font-bold text-slate-300 dark:text-slate-600 leading-none">
                                                                                        —
                                                                                    </span>
                                                                                    <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-1">
                                                                                        ລໍຖ້າຄ່ານັບ
                                                                                    </div>
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </>
                                                            );
                                                        })()}

                                                        {/* 2. ຈຳນວນສັ່ງ (Double-click to edit, default null) */}
                                                        {(() => {
                                                            const hasCustomOrder = orderCounts[row.barcode] !== undefined && orderCounts[row.barcode] !== null && orderCounts[row.barcode] !== '';
                                                            const orderValue = hasCustomOrder ? Number(orderCounts[row.barcode]) : null;
                                                            const isEditingOrder = editingOrderBarcode === row.barcode;

                                                            return (
                                                                <td
                                                                    onDoubleClick={() => setEditingOrderBarcode(row.barcode)}
                                                                    className="relative px-6 py-6 text-center bg-amber-50/10 dark:bg-amber-950/5 cursor-pointer hover:bg-amber-100/30 dark:hover:bg-amber-900/20 transition-colors group/order"
                                                                    title="Double click ເພື່ອກອກຈຳນວນສັ່ງ"
                                                                >
                                                                    {hasCustomOrder && !isEditingOrder && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                handleSaveOrderCount(row.barcode, '');
                                                                            }}
                                                                            className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300 hover:bg-rose-500 hover:text-white opacity-0 group-hover/order:opacity-100 transition-all flex items-center justify-center shadow-xs"
                                                                            title="ລ້າງຈຳນວນສັ່ງ"
                                                                        >
                                                                            <X size={11} strokeWidth={3} />
                                                                        </button>
                                                                    )}
                                                                    <div className="flex flex-col items-center">
                                                                        {isEditingOrder ? (
                                                                            <input
                                                                                type="number"
                                                                                autoFocus
                                                                                defaultValue={hasCustomOrder ? orderValue : ''}
                                                                                placeholder="0"
                                                                                className="w-20 px-2 py-1 text-center font-black text-xl text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-800 border-2 border-amber-500 rounded-lg shadow-md focus:outline-none focus:ring-2 focus:ring-amber-400"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                onKeyDown={(e) => {
                                                                                    if (e.key === 'Enter') {
                                                                                        handleSaveOrderCount(row.barcode, e.target.value);
                                                                                        setEditingOrderBarcode(null);
                                                                                    } else if (e.key === 'Escape') {
                                                                                        setEditingOrderBarcode(null);
                                                                                    }
                                                                                }}
                                                                                onBlur={(e) => {
                                                                                    handleSaveOrderCount(row.barcode, e.target.value);
                                                                                    setEditingOrderBarcode(null);
                                                                                }}
                                                                            />
                                                                        ) : (
                                                                            <span className={`text-2xl font-black leading-none group-hover/order:scale-110 transition-transform ${hasCustomOrder ? 'text-amber-600 dark:text-amber-400' : 'text-slate-300 dark:text-slate-600'
                                                                                }`}>
                                                                                {hasCustomOrder ? orderValue : '—'}
                                                                            </span>
                                                                        )}
                                                                        <div className="text-[9px] font-bold text-amber-500/70 uppercase tracking-widest mt-1">
                                                                            {hasCustomOrder ? 'ຈຳນວນສັ່ງ' : 'ຍັງບໍ່ໄດ້ສັ່ງ'}
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                            );
                                                        })()}

                                                        {/* 3. ໂລເຄຊັ່ນ SVL (ສະເພາະສາງ SVL) */}
                                                        <td className="px-4 py-4 text-center bg-indigo-50/10 dark:bg-indigo-950/5 min-w-[200px]">
                                                            <div className="flex flex-col gap-2 text-left">
                                                                {/* ສະເພາະສາງ SVL (Warehouse Only) */}
                                                                <div className="bg-white/80 dark:bg-slate-900/70 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/40 shadow-xs">
                                                                    <div className="flex items-center justify-between text-[10px] font-bold text-amber-600 dark:text-amber-400 mb-1.5">
                                                                        <span className="flex items-center gap-1">
                                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                                                            ສາງ {crossTargetShort}
                                                                        </span>
                                                                        <span className="font-mono text-slate-700 dark:text-slate-200 font-extrabold text-[12px]">
                                                                            {Number(row.sivilayWarehouseQty || 0).toLocaleString()} <span className="text-[9px] font-normal text-slate-400">ອັນ</span>
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex flex-wrap gap-1.5 items-center">
                                                                        {row.sivilayWhLocations && row.sivilayWhLocations.length > 0 ? (
                                                                            row.sivilayWhLocations.map((loc, lIdx) => (
                                                                                <span key={lIdx} className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-black font-mono bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800 rounded-md shadow-2xs">
                                                                                    <span>{loc.rack}</span>
                                                                                    <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">📦{loc.qty}</span>
                                                                                </span>
                                                                            ))
                                                                        ) : (
                                                                            <span className="text-[11px] text-slate-400 italic">ບໍ່ມີໂລສາງ</span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </td>

                                                        {/* 4. ສັ່ງຈາກ DC & 5. ສະຖານະ RO (Status) คำนวณแบบ Dynamic */}
                                                        {(() => {
                                                            const hasCustomOrder = orderCounts[row.barcode] !== undefined && orderCounts[row.barcode] !== null && orderCounts[row.barcode] !== '';
                                                            const orderQty = hasCustomOrder ? Number(orderCounts[row.barcode]) : null;
                                                            const svlWhQty = Number(row.sivilayWarehouseQty || 0);
                                                            const isSvlBelowMin = svlWhQty <= 5;
                                                            const usableSvlQty = isSvlBelowMin ? 0 : svlWhQty;

                                                            // คำนวณยอดที่ต้องสั่งจาก DC: ถ้าสาง SVL <= 5 ห้ามเบิก SVL ให้ไปเอาจาก DC ทั้งหมด
                                                            let orderFromDc = 0;
                                                            if (orderQty !== null && orderQty > 0) {
                                                                orderFromDc = Math.max(0, orderQty - usableSvlQty);
                                                            }

                                                            // คำนวณสถานะ RO: แสดงผลเฉพาะเมื่อผู้ใช้มีการสั่ง/คำนวณ (orderQty > 0)
                                                            let statusBadge = null;
                                                            if (orderQty !== null && orderQty > 0) {
                                                                if (!isSvlBelowMin && svlWhQty >= orderQty) {
                                                                    // สต็อกสาง SVL > 5 และมีพอ
                                                                    statusBadge = (
                                                                        <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-sm">
                                                                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                                                            ອາໂອ done
                                                                        </span>
                                                                    );
                                                                } else {
                                                                    // สต็อกสาง SVL <= 5 หรือไม่พอ -> ต้องสั่ง DC แทน
                                                                    statusBadge = (
                                                                        <div className="flex flex-col items-center gap-1">
                                                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-black rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 shadow-sm">
                                                                                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                                                                                ຕ້ອງການ ອາໂອ DC
                                                                            </span>
                                                                            {isSvlBelowMin && svlWhQty > 0 && (
                                                                                <span className="text-[10px] font-black text-violet-600 dark:text-violet-300">
                                                                                    {crossTargetShort} ≤ 5 · ໄປເອົາຢູ່ DC ແທນ
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                }
                                                            } else {
                                                                statusBadge = (
                                                                    <div className="flex flex-col items-center">
                                                                        <span className="text-lg font-bold text-slate-300 dark:text-slate-600 leading-none">—</span>
                                                                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-600 mt-1 uppercase tracking-widest">ລໍຖ້າຄຳນວນ</span>
                                                                    </div>
                                                                );
                                                            }

                                                            return (
                                                                <>
                                                                    {/* 4. ສັ່ງຈາກ DC */}
                                                                    <td className="px-6 py-6 text-center bg-violet-50/10 dark:bg-violet-950/5">
                                                                        <div className="flex flex-col items-center gap-1">
                                                                            <span className={`text-2xl font-black leading-none ${orderFromDc > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                                                                {hasCustomOrder ? orderFromDc : 0}
                                                                            </span>
                                                                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 font-bold">
                                                                                DC Stock
                                                                            </span>
                                                                        </div>
                                                                    </td>

                                                                    {/* 5. ສະຖານະ RO (Status) */}
                                                                    <td className="px-6 py-6 text-center bg-emerald-50/10 dark:bg-emerald-950/5 min-w-[175px]">
                                                                        <div className="flex flex-col items-center justify-center gap-1.5">
                                                                            {statusBadge}
                                                                            {(() => {
                                                                                const xb = crossBranchStatusMap?.[row.barcode];
                                                                                if (xb?.hasPending) {
                                                                                    return (
                                                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                                                                            ⏳ ຂໍ {crossTargetShort} ແລ້ວ ({xb.pendingQty})
                                                                                        </span>
                                                                                    );
                                                                                }
                                                                                if (xb?.hasAcceptedUnconfirmed) {
                                                                                    return (
                                                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                                                                                            🚚 {crossTargetShort} ອະນຸມັດ ({xb.acceptedUnconfirmedQty})
                                                                                        </span>
                                                                                    );
                                                                                }
                                                                                return null;
                                                                            })()}
                                                                        </div>
                                                                    </td>
                                                                </>
                                                            );
                                                        })()}
                                                    </>
                                                )}
                                                {/* ຈຳນວນ ຫຼັງສາງ */}
                                                {!isPhonthong && (
                                                    <td className="px-6 py-6 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className={`text-2xl font-black leading-none ${row.warehouseQty > 0 ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'}`}>
                                                                {row.warehouseQty ?? 0}
                                                            </span>
                                                            <div className="text-[9px] font-black text-sky-400 uppercase tracking-widest mt-1">{t('results.masterQty')}</div>
                                                        </div>
                                                    </td>
                                                )}
                                                {/* QTY DC (Warehouse) */}
                                                {!isPhonthong && (
                                                    <td className="px-6 py-6 text-center">
                                                        <div className="flex flex-col items-center">
                                                            <span className={`text-2xl font-black leading-none ${(row.dcQty ?? 0) > 0 ? 'text-violet-600 dark:text-violet-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                {row.dcQty ?? 0}
                                                            </span>
                                                            <div className="text-[9px] font-black text-violet-400 uppercase tracking-widest mt-1">DC</div>
                                                        </div>
                                                    </td>
                                                )}
                                                <td className="px-6 py-6 text-center">
                                                    <div className="flex flex-col items-center">
                                                        {row.salesQty != null ? (
                                                            <span className="text-2xl font-black text-orange-500 dark:text-orange-400 leading-none">{Math.round(row.salesQty).toLocaleString()}</span>
                                                        ) : (
                                                            <span className="text-xl font-bold text-slate-300 dark:text-slate-600">-</span>
                                                        )}
                                                        <div className="text-[9px] font-black text-orange-400 uppercase tracking-widest mt-1">Sales</div>
                                                    </div>
                                                </td>
                                                {!isPhonthong && (
                                                    <td className="px-6 py-6 text-center"><span className="text-xl font-bold text-slate-300 dark:text-slate-600">-</span></td>
                                                )}
                                                <td className="px-6 py-6 text-center">
                                                    <button className={`status-badge hover:scale-105 transition-transform ${row.status === 'passed' ? 'badge-success' : row.status === 'mismatch' ? 'badge-error' : 'badge-warning'}`}>
                                                        {row.status === 'passed' ? 'Matched' : row.status === 'mismatch' ? 'Mismatch' : 'Missing'}
                                                    </button>
                                                </td>
                                                <td className="px-8 py-6 text-right">
                                                    <div className="flex flex-col items-end gap-1.5">
                                                        <button onClick={() => setDiagnosticRow(row)} className="p-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-sky-500 transition-all self-end mb-1" title="View Diagnostics">
                                                            <Info size={14} />
                                                        </button>
                                                        {row.racks.map((r, i) => {
                                                            const rowDbId = r.originalRow?.id ? String(r.originalRow.id) : null;
                                                            const isPendingDel = rowDbId && pendingDeleteRowIds.has(rowDbId);
                                                            return (
                                                            <div key={i} className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/50 pr-1 pl-2.5 py-1 rounded-lg border border-slate-100 dark:border-slate-700">
                                                                <span className="text-[10px] font-bold text-slate-500 uppercase font-mono">{r.rackLocation}</span>
                                                                <button
                                                                    onClick={() => {
                                                                        setSelectedRow(r.originalRow);
                                                                        setEditQty(r.qty || 0);
                                                                        setEditLocation(r.rackLocation || '');
                                                                        setEditCat1(row.category1 || '');
                                                                        setEditCat2(row.category2 || '');
                                                                        setEditReason('');
                                                                        setMergeAmount('');
                                                                    }}
                                                                    className="p-1.5 rounded-lg bg-white dark:bg-slate-700 text-slate-400 hover:text-emerald-500 hover:bg-emerald-50 shadow-sm transition-all flex items-center gap-1"
                                                                    title="ແກ້ໄຂຈຳນວນ"
                                                                >
                                                                    <Edit2 size={12} />
                                                                </button>
                                                                {dbSource === 'supabase' && rowDbId && (
                                                                    isPendingDel ? (
                                                                        <span
                                                                            className="px-1.5 py-1 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[9px] font-bold whitespace-nowrap"
                                                                            title="ສົ່ງຄຳຂໍແຈ້ງລຶບແລ້ວ ກຳລັງລໍຖ້າ Admin ອະນຸມັດ"
                                                                        >
                                                                            ⏳ ລໍຖ້າລຶບ
                                                                        </span>
                                                                    ) : (
                                                                        <button
                                                                            onClick={() => setDeleteReportTarget({
                                                                                rowId: rowDbId,
                                                                                branchId: r.originalRow?.branch_id || currentBranch || locationSheetName || localStorage.getItem('joah_branch_id') || 'ໂພນສີນວນ',
                                                                                barcode: row.barcode,
                                                                                itemName: row.itemName || row.masterItemName || '',
                                                                                locationCode: r.rackLocation || '-',
                                                                                qty: r.qty || 0,
                                                                            })}
                                                                            className="p-1.5 rounded-lg bg-white dark:bg-slate-700 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shadow-sm transition-all flex items-center gap-1"
                                                                            title="ແຈ້ງຂໍລຶບໂລເຄຊັ້ນນີ້"
                                                                        >
                                                                            <Trash2 size={12} />
                                                                        </button>
                                                                    )
                                                                )}
                                                            </div>
                                                            );
                                                        })}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </>
                                ) : (
                                    <tr>
                                        <td colSpan={isPhonthong ? "11" : "13"} className="py-24 text-center">
                                            <div className="flex flex-col items-center gap-6 text-slate-300 dark:text-slate-700 animate-fade-in">
                                                <div className="w-20 h-20 rounded-full bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center text-slate-300 shadow-inner">
                                                    <Package size={40} strokeWidth={1.5} />
                                                </div>
                                                <div className="space-y-2">
                                                    <p className="text-lg font-black text-slate-800 dark:text-white">ບໍ່ພົບຂໍ້ມູນໃນລາຍການ</p>
                                                    {searchTerm.length > 0 ? (
                                                        <div className="flex flex-col items-center gap-2">
                                                            <p className="text-sm font-bold text-slate-400">ບໍ່ພົບຜົນການຄົ້ນຫາສຳລັບ: <span className="text-emerald-500 font-mono underline decoration-2 underline-offset-4">{searchTerm}</span></p>
                                                            {filteredResults.length > 0 && (
                                                                <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl text-center max-w-sm">
                                                                    <p className="text-xs font-bold text-amber-700 dark:text-amber-400 mb-1">
                                                                        ⚠️ ພົບບາໂຄດທີ່ຄ້າຍຄືກັນ ແຕ່ບໍ່ກົງກັນ 100%
                                                                    </p>
                                                                    <p className="text-[10px] text-amber-600 dark:text-amber-500">
                                                                        ຖ້ານີ້ແມ່ນສິນຄ້າໃໝ່ ຫຼື ສິນຄ້າທີ່ຍັງບໍ່ເຄີຍສະແກນ, ກະລຸນາເພີ່ມເຂົ້າລະບົບ.
                                                                    </p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-bold text-slate-400 tracking-widest uppercase">ກະລຸນາລອງຄົ້ນຫາຄືນໃໝ່</p>
                                                    )}
                                                </div>
                                                {searchTerm.length >= 5 && (
                                                    <button
                                                        onClick={() => {
                                                            // Block if barcode has Lao/Thai chars or no numbers
                                                            const hasThaiLao = /[\u0E00-\u0E7F\u0E80-\u0EFF]/.test(searchTerm);
                                                            const hasNoNumbers = !/\d/.test(searchTerm);
                                                            if (hasThaiLao || hasNoNumbers) {
                                                                const audio = new Audio(barcodeNotCorrectSound);
                                                                audio.play().catch(() => { });
                                                                setShowLanguageWarning(true);
                                                                return;
                                                            }
                                                            if (dbSource !== 'supabase') {
                                                                alert('⚠️ Please connect to Cloud first.');
                                                                return;
                                                            }
                                                            setQuickAddForm({
                                                                barcode_no: searchTerm,
                                                                item_name: '',
                                                                rack_location: localStorage.getItem('joah_last_rack_location') || '',
                                                                category_1_actual: '',
                                                                category_2_actual: '',
                                                                qty: 0,
                                                                remarks: ''
                                                            });
                                                            setShowQuickAdd(true);
                                                        }}
                                                        className="bg-emerald-500 hover:bg-emerald-600 text-white py-4 px-10 rounded-2xl shadow-xl shadow-emerald-500/20 group transform hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-3"
                                                    >
                                                        <Plus size={20} className="group-hover:rotate-90 transition-transform duration-300" />
                                                        <span className="font-black">ເພີ່ມເຂົ້າ Inventory ໂດຍກົງ</span>
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    ) : (
                    /* ─── Mobile Card List (mounted only on mobile viewport) ─── */
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {isRefreshing ? (
                            Array.from({ length: 5 }).map((_, i) => (
                                <div key={`m-sk-${i}`} className="p-4 space-y-3 animate-pulse">
                                    <div className="flex justify-between">
                                        <div className="h-5 w-28 bg-slate-200 dark:bg-slate-700 rounded-lg" />
                                        <div className="h-5 w-16 bg-slate-200 dark:bg-slate-700 rounded-full" />
                                    </div>
                                    <div className="h-4 w-48 bg-slate-100 dark:bg-slate-800 rounded" />
                                    <div className="flex gap-2">
                                        <div className="h-4 w-20 bg-slate-100 dark:bg-slate-800 rounded" />
                                        <div className="h-4 w-20 bg-slate-100 dark:bg-slate-800 rounded" />
                                    </div>
                                </div>
                            ))
                        ) : currentResults.length === 0 ? (
                            <div className="py-20 flex flex-col items-center gap-4 text-slate-400">
                                <Package size={36} strokeWidth={1.5} />
                                <p className="font-black text-slate-800 dark:text-white">ບໍ່ພົບຂໍ້ມູນ</p>
                                {searchTerm.length >= 5 && (
                                    <button
                                        onClick={() => { setQuickAddForm({ barcode_no: searchTerm, item_name: '', rack_location: localStorage.getItem('joah_last_rack_location') || '', category_1_actual: '', category_2_actual: '', qty: 0, remarks: '' }); setShowQuickAdd(true); }}
                                        className="bg-emerald-500 text-white font-black text-sm px-6 py-3 rounded-2xl flex items-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition-transform"
                                    >
                                        <Plus size={16} /> ເພີ່ມເຂົ້າ Inventory
                                    </button>
                                )}
                            </div>
                        ) : (
                            currentResults.map((row) => {
                                const totalQty = (barcodeTotals[row.barcode] || 0) + (row.warehouseQty || 0) + (row.dcQty || 0);
                                const statusStyle = row.status === 'passed'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-400 dark:border-emerald-800/40'
                                    : row.status === 'mismatch'
                                        ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-400 dark:border-red-800/40'
                                        : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800/40';

                                return (
                                    <div key={row.rowIndex} className="px-4 py-4 space-y-3 active:bg-slate-50 dark:active:bg-slate-800/40 transition-colors">
                                        {/* Row 1: Barcode + Zoom Button + Status */}
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex flex-col gap-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-black font-mono tracking-wider w-fit">
                                                        {row.barcode}
                                                    </span>
                                                    <button
                                                        onClick={() => handleOpenQuickPrice(row)}
                                                        className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-500 text-emerald-600 hover:text-white dark:bg-emerald-950/40 dark:hover:bg-emerald-500 dark:text-emerald-300 dark:hover:text-white border border-emerald-200 dark:border-emerald-800/40 transition-all shadow-sm active:scale-95 flex items-center justify-center"
                                                        title="ເບິ່ງລາຍລະອຽດ & ລາຄາສິນຄ້າ (Quick Check Price)"
                                                    >
                                                        <ZoomIn size={14} />
                                                    </button>
                                                </div>
                                                <span className="text-sm font-bold text-slate-700 dark:text-slate-200 leading-snug line-clamp-2">
                                                    {row.itemName || row.masterItemName || <span className="italic opacity-40">Unnamed</span>}
                                                </span>
                                            </div>
                                            <span className={`shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full border uppercase tracking-wide ${statusStyle}`}>
                                                {row.status === 'passed' ? 'OK' : row.status === 'mismatch' ? 'Mismatch' : 'Missing'}
                                            </span>
                                        </div>

                                        {/* Row 2: Category & Tags */}
                                        <div className="flex flex-wrap gap-2">
                                            {row.category1 && (
                                                <div className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/30">
                                                    <span className="text-[10px] font-extrabold uppercase tracking-wider">{row.category1}</span>
                                                </div>
                                            )}
                                            {row.category2 && (
                                                <div className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-100 dark:border-slate-700">
                                                    <span className="text-[10px] font-bold uppercase tracking-wider">{row.category2}</span>
                                                </div>
                                            )}
                                        </div>

                                        {/* Row 3: QTY breakdown */}
                                        <div className={`grid ${isPhonthong ? 'grid-cols-3' : 'grid-cols-4'} gap-2`}>
                                            <div className="flex flex-col items-center py-2 rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/20">
                                                <span className="text-lg font-black text-amber-600 dark:text-amber-400 leading-none">{totalQty}</span>
                                                <span className="text-[9px] font-black text-amber-500 uppercase tracking-wider mt-0.5">Total</span>
                                            </div>
                                            <div className="flex flex-col items-center py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-800/20">
                                                <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 leading-none">{barcodeTotals[row.barcode] || 0}</span>
                                                <span className="text-[8px] font-black text-emerald-500 uppercase tracking-wider mt-0.5">ໜ້າຮ້ານລວມ</span>
                                            </div>
                                            {isPhonthong && (
                                                <div className="flex flex-col items-center py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/20 border border-sky-100 dark:border-sky-800/30">
                                                    <span className={`text-lg font-black leading-none ${(row.sivilayWarehouseQty || 0) > 0 ? 'text-sky-600 dark:text-sky-300' : 'text-slate-300 dark:text-slate-600'}`}>{row.sivilayWarehouseQty || 0}</span>
                                                    <span className="text-[8px] font-black text-sky-500 uppercase tracking-wider mt-0.5">ສາງ {crossTargetShort}</span>
                                                </div>
                                            )}
                                            {!isPhonthong && (
                                                <div className="flex flex-col items-center py-2 rounded-xl bg-sky-50 dark:bg-sky-900/10 border border-sky-100 dark:border-sky-800/20">
                                                    <span className={`text-lg font-black leading-none ${(row.warehouseQty || 0) > 0 ? 'text-sky-600 dark:text-sky-400' : 'text-slate-300 dark:text-slate-600'}`}>{row.warehouseQty ?? 0}</span>
                                                    <span className="text-[9px] font-black text-sky-400 uppercase tracking-wider mt-0.5">ສາງ</span>
                                                </div>
                                            )}
                                            {!isPhonthong && (
                                                <div className="flex flex-col items-center py-2 rounded-xl bg-violet-50 dark:bg-violet-900/10 border border-violet-100 dark:border-violet-800/20">
                                                    <span className={`text-lg font-black leading-none ${(row.dcQty || 0) > 0 ? 'text-violet-600 dark:text-violet-400' : 'text-slate-300 dark:text-slate-600'}`}>{row.dcQty ?? 0}</span>
                                                    <span className="text-[9px] font-black text-violet-400 uppercase tracking-wider mt-0.5">DC</span>
                                                </div>
                                            )}
                                        </div>

                                        {/* Row 4: Multiple Racks & Edit buttons */}
                                        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/50">
                                            {row.racks.map((r, i) => {
                                                const rowDbId = r.originalRow?.id ? String(r.originalRow.id) : null;
                                                const isPendingDel = rowDbId && pendingDeleteRowIds.has(rowDbId);
                                                return (
                                                <div key={i} className="group/rack flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/30 overflow-hidden hover:bg-slate-100 dark:hover:bg-slate-800/50 transition-colors">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <MapPin size={14} className="text-emerald-500 shrink-0" />
                                                        <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase truncate">{r.rackLocation}</span>
                                                        <span className="text-xs font-bold text-slate-400 opacity-0 group-hover/rack:opacity-100 group-active/rack:opacity-100 transition-opacity duration-300 delay-100 group-hover/rack:delay-[3000ms] group-active/rack:delay-[3000ms] shrink-0">
                                                            • {r.qty} ຊິ້ນ
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {dbSource === 'supabase' && rowDbId && (
                                                            isPendingDel ? (
                                                                <span className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                                                    ⏳ ລໍຖ້າລຶບ
                                                                </span>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setDeleteReportTarget({
                                                                        rowId: rowDbId,
                                                                        branchId: r.originalRow?.branch_id || currentBranch || locationSheetName || localStorage.getItem('joah_branch_id') || 'ໂພນສີນວນ',
                                                                        barcode: row.barcode,
                                                                        itemName: row.itemName || row.masterItemName || '',
                                                                        locationCode: r.rackLocation || '-',
                                                                        qty: r.qty || 0,
                                                                    })}
                                                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 active:bg-rose-100 transition-colors"
                                                                    title="ແຈ້ງຂໍລຶບໂລເຄຊັ້ນນີ້"
                                                                >
                                                                    <Trash2 size={12} /> ແຈ້ງລຶບ
                                                                </button>
                                                            )
                                                        )}
                                                        <button
                                                            onClick={() => {
                                                                setSelectedRow(r.originalRow);
                                                                setEditQty(r.qty || 0);
                                                                setEditLocation(r.rackLocation || '');
                                                                setEditCat1(row.category1 || '');
                                                                setEditCat2(row.category2 || '');
                                                                setEditReason('');
                                                                setMergeAmount('');
                                                            }}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-emerald-500 active:bg-emerald-600 transition-colors shadow-sm shadow-emerald-500/20"
                                                        >
                                                            <Edit2 size={12} /> ແກ້ໄຂ
                                                        </button>
                                                    </div>
                                                </div>
                                                );
                                            })}
                                            <div className="flex justify-end mt-1">
                                                <button
                                                    onClick={() => setDiagnosticRow(row)}
                                                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 active:bg-slate-200 dark:active:bg-slate-700 transition-colors"
                                                >
                                                    <Info size={14} /> Detail
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                    )}

                    {/* Pagination */}
                    <div className="p-6 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/50">
                        <p className="text-xs font-black text-slate-400 uppercase tracking-widest leading-none">Showing <span className="text-slate-700 dark:text-slate-300">{startIndex + 1}-{Math.min(endIndex, filteredResults.length)}</span> of <span className="text-slate-700 dark:text-slate-300">{filteredResults.length}</span> items</p>
                        <div className="flex gap-2">
                            <button onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))} disabled={currentPage === 1} className="btn-secondary !p-3 !rounded-xl disabled:opacity-30"><ChevronLeft size={18} /></button>
                            <div className="flex items-center px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black text-slate-700 dark:text-white">{currentPage} / {totalPages || 1}</div>
                            <button onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))} disabled={currentPage === totalPages || totalPages === 0} className="btn-secondary !p-3 !rounded-xl disabled:opacity-30"><ChevronRight size={18} /></button>
                        </div>
                    </div>
                </div>

                {/* --- Modals for Store --- */}
                <StoreQuickAddPanel
                    isOpen={showQuickAdd}
                    onClose={() => {
                        setShowQuickAdd(false);
                        setQuickAddForm(prev => ({
                            barcode_no: '', item_name: '', rack_location: prev.rack_location || localStorage.getItem('joah_last_rack_location') || '',
                            category_1_actual: '', category_2_actual: '',
                            qty: 0, max_qty: 0, product_tag: '',
                            remarks: ''
                        }));
                    }}
                    quickAddForm={quickAddForm}
                    setQuickAddForm={setQuickAddForm}
                    isFoundInMaster={isFoundInMaster}
                    setIsFoundInMaster={setIsFoundInMaster}
                    isSaving={isSavingQuickAdd}
                    onSave={async () => {
                        if (isSavingQuickAddRef.current || isSavingQuickAdd) return;
                        isSavingQuickAddRef.current = true;
                        setIsSavingQuickAdd(true);
                        try {
                            const latestForm = quickAddFormRef.current;
                            if (onAddNewProduct) {
                                await onAddNewProduct(latestForm);
                            }
                            setShowQuickAdd(false);
                            setQuickAddForm(prev => ({
                                barcode_no: '', item_name: '', rack_location: prev.rack_location || localStorage.getItem('joah_last_rack_location') || '',
                                category_1_actual: '', category_2_actual: '',
                                qty: 0, max_qty: 0, product_tag: '',
                                remarks: ''
                            }));
                            if (onRefresh) onRefresh();
                        } catch (err) {
                            console.error('Error saving product:', err);
                            const errMsg = err?.message || '';
                            if (errMsg.includes('unique') || errMsg.includes('duplicate') || errMsg.includes('23505')) {
                                showError('ສິນຄ້ານີ້ຢູ່ໃນໂລເຄຊັ້ນນີ້ແລ້ວ (ລະບົບໄດ້ອັບເດດແຖວເດີມໃຫ້ແລ້ວ)');
                            } else {
                                showError('Error saving product: ' + errMsg);
                            }
                        } finally {
                            isSavingQuickAddRef.current = false;
                            setIsSavingQuickAdd(false);
                        }
                    }}
                    masterData={masterData}
                    results={results}
                    allResults={allResults}
                    t={t}
                    currentBranch={currentBranch}
                />

                {/* 🆕 Store Location Delete Request Modal (Staff Report) */}
                <DeleteLocationRequestModal
                    isOpen={Boolean(deleteReportTarget)}
                    onClose={() => setDeleteReportTarget(null)}
                    target={deleteReportTarget}
                    requesterName={activeDeleteRequester}
                    onSubmitted={(res) => {
                        if (res?.target_row_id) {
                            setPendingDeleteRowIds((prev) => {
                                const next = new Set(prev);
                                next.add(String(res.target_row_id));
                                return next;
                            });
                        }
                        if (res?.alreadyExists) {
                            success('ໂລເຄຊັ້ນນີ້ໄດ້ສົ່ງຄຳຂໍແຈ້ງລຶບໄປແລ້ວ (ກຳລັງລໍຖ້າ Admin ອະນຸມັດ)');
                        } else {
                            success('ສົ່ງຄຳຂໍແຈ້ງລຶບໂລເຄຊັ້ນສຳເລັດ! ກຳລັງລໍຖ້າ Admin ອະນຸມັດ');
                            fetchPendingDeleteRequests();
                        }
                    }}
                    onError={(msg) => showError(msg)}
                />

                {/* 🆕 Admin Delete Request Approval Queue Modal */}
                {isAdminUser && (
                    <DeleteRequestApprovalModal
                        isOpen={showDeleteApprovalModal}
                        onClose={() => {
                            setShowDeleteApprovalModal(false);
                            fetchPendingDeleteRequests();
                        }}
                        currentUser={currentUser}
                        onApprovedAny={() => {
                            fetchPendingDeleteRequests();
                            if (onRefresh) onRefresh({ skipMaster: true, silent: true });
                        }}
                    />
                )}

                <StoreEditPanel
                    selectedRow={selectedRow}
                    onClose={() => { setSelectedRow(null); setEditQty(''); setEditLocation(''); setEditReason(''); setEditTag(''); setEditMaxQty(''); }}
                    editQty={editQty} setEditQty={setEditQty}
                    editLocation={editLocation} setEditLocation={setEditLocation}
                    editCat1={editCat1} setEditCat1={setEditCat1}
                    editCat2={editCat2} setEditCat2={setEditCat2}
                    editReason={editReason} setEditReason={setEditReason}
                    editTag={editTag} setEditTag={setEditTag}
                    editMaxQty={editMaxQty} setEditMaxQty={setEditMaxQty}
                    currentUser={currentUser}
                    isUpdating={isUpdating}
                    handleUpdate={handleUpdateMasterQty}
                    handleSplit={() => { }}
                    handleClone={handleCloneMasterQty}
                    results={results}
                    allResults={allResults}
                    mergeAmount={mergeAmount}
                    setMergeAmount={setMergeAmount}
                    t={t}
                    currentBranch={currentBranch}
                />
            </div>

            {/* Modals & Overlays */}
            <StoreSalesLogModal
                isOpen={showSalesLogModal}
                onClose={() => setShowSalesLogModal(false)}
                branchId={currentBranch}
            />



            {/* Scanner Modal */}
            {showScanner && (
                <BarcodeScannerModal
                    onDetected={(code) => {
                        setSearchTerm(code);
                        setCurrentPage(1);
                    }}
                    onClose={() => setShowScanner(false)}
                />
            )}

            {/* 🔍 Mini CheckPrice Quick Inspector Modal (Rendered via Portal to avoid scrolling bugs) */}
            {quickPriceProduct && createPortal(
                <div
                    className="fixed inset-0 z-[99999] bg-black/80 flex items-center justify-center p-3 sm:p-4 animate-fade-in font-lao select-none overflow-y-auto"
                    onClick={() => setQuickPriceProduct(null)}
                >
                    <div
                        className="w-full max-w-[92vw] sm:max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar bg-slate-900/95 border border-white/20 rounded-3xl shadow-2xl animate-fade-in-up flex flex-col relative my-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Top Gradient Stripe */}
                        <div className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-500" />

                        {/* Close Button */}
                        <button
                            onClick={() => setQuickPriceProduct(null)}
                            className="absolute top-3.5 right-3.5 p-2 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition-colors z-20"
                        >
                            <X size={18} />
                        </button>

                        <div className="p-5 sm:p-6 flex flex-col items-center text-center gap-3.5">

                            {/* Product Image Frame (Click to Zoom) */}
                            <div
                                onClick={() => setZoomImage(true)}
                                className="relative w-36 h-36 sm:w-44 sm:h-44 rounded-2xl bg-slate-950/90 border-2 border-white/15 p-2.5 overflow-hidden flex items-center justify-center shadow-inner group cursor-zoom-in hover:border-emerald-400/60 transition-all duration-300"
                                title="ຄລິກເພື່ອເບິ່ງຮູບຂະໜາດເຕັມ (Click to view full image)"
                            >
                                <img
                                    src={quickPriceProduct.image_url}
                                    alt={quickPriceProduct.product_name}
                                    onError={(e) => {
                                        e.target.style.display = 'none';
                                        if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                                    }}
                                    className="w-full h-full object-contain drop-shadow-md group-hover:scale-110 transition-transform duration-300"
                                />
                                <div className="hidden flex-col items-center justify-center text-slate-500 gap-1.5">
                                    <Package size={44} className="text-slate-600 animate-pulse" />
                                    <span className="text-[10px] text-slate-400 font-mono">ບໍ່ມີຮູບພາບ</span>
                                </div>
                                <div className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-black/70 backdrop-blur-md text-emerald-400 opacity-0 group-hover:opacity-100 transition-opacity border border-white/10 shadow-lg">
                                    <ZoomIn size={14} />
                                </div>
                            </div>

                            {/* Barcode Pill */}
                            <div className="flex items-center gap-1.5 font-mono text-xs">
                                <span className="px-3 py-1 rounded-lg bg-slate-800 text-emerald-400 font-black tracking-widest border border-white/10">
                                    {quickPriceProduct.barcode}
                                </span>
                            </div>

                            {/* Product Name */}
                            <h2 className="text-lg sm:text-xl font-extrabold text-white leading-snug px-2 line-clamp-2">
                                {quickPriceProduct.product_name}
                            </h2>

                            {/* Divider */}
                            <div className="w-full h-px bg-white/10 my-0.5" />

                            {/* Retail Price Display */}
                            <div className="flex flex-col items-center gap-1 w-full py-1 bg-white/5 rounded-2xl border border-white/5">
                                <p className="text-slate-400 text-[11px] font-bold uppercase tracking-widest flex items-center gap-1.5">
                                    <Tag size={13} className="text-emerald-400" /> ລາຄາຂາຍ / RETAIL PRICE
                                </p>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-4xl sm:text-5xl font-black text-emerald-400 tabular-nums leading-none tracking-tight font-mono">
                                        {formatLaoPrice(quickPriceProduct.price)}
                                    </span>
                                    <span className="text-xl sm:text-2xl text-emerald-500 font-black">₭</span>
                                </div>
                            </div>

                            {/* Quick Inventory Summary Grid */}
                            <div className="grid grid-cols-3 gap-2 w-full font-mono text-xs mt-1">
                                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex flex-col items-center">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                        <MapPin size={10} className="text-emerald-500" /> ໂລເຄຊັ່ນ
                                    </span>
                                    <span className="font-extrabold text-slate-200 mt-0.5 text-xs truncate max-w-full" title={quickPriceProduct.rackLocation}>
                                        {quickPriceProduct.rackLocation || '-'}
                                    </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex flex-col items-center">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                        <Store size={10} className="text-emerald-400" /> ໜ້າຮ້ານ
                                    </span>
                                    <span className="font-extrabold text-emerald-300 mt-0.5 text-xs">
                                        {quickPriceProduct.shopQty}
                                    </span>
                                </div>
                                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex flex-col items-center">
                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                        <Boxes size={10} className="text-sky-400" /> ຫຼັງສາງ
                                    </span>
                                    <span className="font-extrabold text-sky-300 mt-0.5 text-xs">
                                        {quickPriceProduct.warehouseQty}
                                    </span>
                                </div>
                            </div>

                        </div>

                        {/* Footer button */}
                        <div className="p-3 bg-slate-950/80 border-t border-white/10 flex justify-center">
                            <button
                                onClick={() => setQuickPriceProduct(null)}
                                className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-2"
                            >
                                <CheckCircle2 size={16} className="text-emerald-400" />
                                ປິດໜ້າຈໍ (Close)
                            </button>
                        </div>

                    </div>
                </div>,
                document.body
            )}

            {/* 🔍 Full-Size Image Lightbox Modal */}
            {zoomImage && quickPriceProduct && createPortal(
                <div
                    className="fixed inset-0 z-[100000] bg-black/95 flex items-center justify-center p-4 animate-fade-in select-none"
                    onClick={() => setZoomImage(false)}
                >
                    <button
                        onClick={() => setZoomImage(false)}
                        className="absolute top-6 right-6 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors border border-white/20 shadow-2xl z-30"
                        title="ປິດຮູບຂະໜາດເຕັມ (Close Full View)"
                    >
                        <X size={24} />
                    </button>
                    <div
                        className="relative max-w-[90vw] max-h-[85vh] flex flex-col items-center gap-3 animate-fade-in-up"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <img
                            src={quickPriceProduct.image_url}
                            alt={quickPriceProduct.product_name}
                            className="max-w-[90vw] max-h-[80vh] object-contain rounded-3xl border-2 border-white/20 shadow-[0_0_80px_rgba(0,0,0,0.8)] bg-slate-950/60 p-4"
                        />
                        <div className="px-4 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-white text-xs font-mono text-center shadow-lg">
                            {quickPriceProduct.barcode} — {quickPriceProduct.product_name}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* 🧹 Manual Reset RO Counts & Orders Modal (Phonthong) */}
            {showResetRoModal && isPhonthong && createPortal(
                <div
                    className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/80 animate-fade-in"
                    onClick={() => { if (!isResettingRo) setShowResetRoModal(false); }}
                >
                    <div
                        className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 bg-gradient-to-r from-rose-600 to-amber-600 text-white flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 rounded-2xl bg-white/15">
                                    <Trash2 size={20} />
                                </div>
                                <div>
                                    <h3 className="text-base font-black">ລ້າງຄ່ານັບ ແລະ ຈຳນວນສັ່ງ RO</h3>
                                    <p className="text-[11px] text-rose-100 font-bold">ສາຂາ {targetBranch}</p>
                                </div>
                            </div>
                            <button
                                onClick={() => { if (!isResettingRo) setShowResetRoModal(false); }}
                                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 text-center">
                                    <div className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase">ຄ່ານັບຕົວຈິງ (ນັບຈິງ)</div>
                                    <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300 mt-0.5">{roPopulatedStats.physicalCountTotal}</div>
                                    <div className="text-[10px] text-slate-500 font-bold">ລາຍການ</div>
                                </div>
                                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-center">
                                    <div className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase">ຈຳນວນສັ່ງ (Order Qty)</div>
                                    <div className="text-2xl font-black text-amber-700 dark:text-amber-300 mt-0.5">{roPopulatedStats.orderCountTotal}</div>
                                    <div className="text-[10px] text-slate-500 font-bold">ລາຍການ</div>
                                </div>
                            </div>

                            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
                                ເລືອກຮູບແບບການລ້າງຄ່າເພື່ອເລີ່ມຮອບສັ່ງໃໝ່ (ບໍ່ກະທົບສະຕັອກໜ້າຮ້ານ ແລະ ສາງ {crossTargetName}):
                            </p>

                            <div className="space-y-2.5">
                                <button
                                    type="button"
                                    disabled={isResettingRo || roPopulatedStats.orderCountTotal === 0}
                                    onClick={() => handleResetRoCounts('order')}
                                    className="w-full py-3 px-4 rounded-2xl border-2 border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-200 font-black text-xs flex items-center justify-between disabled:opacity-40 transition-all"
                                >
                                    <span>ລ້າງສະເພາະ ຈຳນວນສັ່ງ (Order Qty)</span>
                                    <span className="px-2 py-0.5 rounded-full bg-amber-200/70 dark:bg-amber-900 text-[10px]">{roPopulatedStats.orderCountTotal} SKU</span>
                                </button>

                                <button
                                    type="button"
                                    disabled={isResettingRo || roPopulatedStats.physicalCountTotal === 0}
                                    onClick={() => handleResetRoCounts('physical')}
                                    className="w-full py-3 px-4 rounded-2xl border-2 border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 font-black text-xs flex items-center justify-between disabled:opacity-40 transition-all"
                                >
                                    <span>ລ້າງສະເພາະ ຄ່ານັບຕົວຈິງ + ສ່ວນຕ່າງ</span>
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-200/70 dark:bg-emerald-900 text-[10px]">{roPopulatedStats.physicalCountTotal} SKU</span>
                                </button>

                                <button
                                    type="button"
                                    disabled={isResettingRo || roPopulatedStats.totalUnique === 0}
                                    onClick={() => handleResetRoCounts('both')}
                                    className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs flex items-center justify-between shadow-lg shadow-rose-500/25 disabled:opacity-40 transition-all"
                                >
                                    <span className="flex items-center gap-2">
                                        {isResettingRo ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                                        ລ້າງທັງໝົດ (ນັບຕົວຈິງ + ສ່ວນຕ່າງ + ຈຳນວນສັ່ງ)
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px]">{roPopulatedStats.totalUnique} SKU</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
};

export default StoreResultTable;
