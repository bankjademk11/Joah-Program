import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Barcode,
  Plus,
  Minus,
  Trash2,
  Camera,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  RotateCcw,
  Sparkles,
  Layers,
  RefreshCw,
  X,
  Volume2,
  Check,
  ScanLine,
  Loader,
  Package,
  Clock,
  User,
  Download,
  Upload,
  FileSpreadsheet,
  Building2,
  Calendar,
  Filter,
  LogOut,
  Shield,
  ChevronRight,
  ChevronLeft,
  Search,
  Eye,
  AlertTriangle,
  FileText
} from 'lucide-react';
import { supabase } from '../../../utils/supabaseClient';
import { getProductImageUrl, getProductImageFallbacks, handleImageError } from '../../../utils/productImageUtils';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import joahLogo from '../../../assets/Joah.jpeg';
import technoHubLogo from '../../../assets/technohublogo.png';
import gardenBg from '../../../assets/BackGroundIM/website-background-light-blue.jpg';

const formatScanTimestamp = (dateStr) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);

    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();

    const timeStr = d.toLocaleTimeString('lo-LA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });

    if (isToday) {
      return `ມື້ນີ້ ${timeStr}`;
    }

    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year} ${timeStr}`;
  } catch {
    return String(dateStr);
  }
};

const getRelativeScanTime = (dateStr) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 0) return '';
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `(${diffSec} ວິນາທີກ່ອນ)`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `(${diffMin} ນາທີກ່ອນ)`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `(${diffHr} ຊົ່ວໂມງກ່ອນ)`;
    const diffDay = Math.floor(diffHr / 24);
    return `(${diffDay} ມື້ກ່ອນ)`;
  } catch {
    return '';
  }
};

export default function StockCountLak8({ onBack, masterData = [], currentUser }) {
  // ─── States ────────────────────────────────────────────────────────
  const [scanMode, setScanMode] = useState('count'); // 'manual' | 'count' | 'search'
  const [manualQty, setManualQty] = useState(1);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [allowAnyBarcode, setAllowAnyBarcode] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [countCurrentPage, setCountCurrentPage] = useState(1);
  const countPageSize = 50;

  // New Branch & Date States
  const [selectedBranch, setSelectedBranch] = useState(localStorage.getItem('lak8_branch') || '');
  const [selectedDate, setSelectedDate] = useState(localStorage.getItem('lak8_date') || new Date().toISOString().split('T')[0]);
  const [lak8OwnerBranch, setLak8OwnerBranch] = useState(localStorage.getItem('lak8_owner_branch') || '');
  const [docNos, setDocNos] = useState(JSON.parse(localStorage.getItem('lak8_doc_nos') || '[]'));
  const [hasDocNo, setHasDocNo] = useState(docNos.length > 0);
  const [sessionStatus, setSessionStatus] = useState(localStorage.getItem(`lak8_status_${localStorage.getItem('lak8_branch')}_${localStorage.getItem('lak8_date')}_${localStorage.getItem('lak8_owner_branch')}`) || 'in_progress');
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(!localStorage.getItem('lak8_branch'));
  const [selectedBrand, setSelectedBrand] = useState(localStorage.getItem('lak8_brand') || null); // null | 'joah' | 'technohub'
  const [selectedRoRef, setSelectedRoRef] = useState(localStorage.getItem('lak8_ro_reference') || '');
  const [availableRos, setAvailableRos] = useState([]);
  const [isLoadingRos, setIsLoadingRos] = useState(false);

  // Event Log States
  const [events, setEvents] = useState([]);
  const [eventTitle, setEventTitle] = useState('');
  const [eventQty, setEventQty] = useState(1);
  const [eventImage, setEventImage] = useState(null);
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  // Filter for GM
  const [filterBranch, setFilterBranch] = useState('');
  const [filterDate, setFilterDate] = useState(new Date().toISOString().split('T')[0]);
  const [isFilterMode, setIsFilterMode] = useState(false);

  // ─── Back-Office View States (ສຳລັບພະນັກງານຫຼັງບ້ານ) ───────────────
  const [viewMode, setViewMode] = useState('counter'); // 'counter' | 'backoffice'
  const [boStartDate, setBoStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7); // Default to last 7 days
    return d.toISOString().split('T')[0];
  });
  const [boEndDate, setBoEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [boBranch, setBoBranch] = useState('');
  const [boRoFilter, setBoRoFilter] = useState('ALL');
  const [boSearchTerm, setBoSearchTerm] = useState('');
  const [boItems, setBoItems] = useState([]);
  const [boLoading, setBoLoading] = useState(false);
  const [boExporting, setBoExporting] = useState(false);
  const [boExportStatus, setBoExportStatus] = useState('');
  const [showImportBlockedNotice, setShowImportBlockedNotice] = useState(false);
  const [boHasSearched, setBoHasSearched] = useState(false); // ยังไม่อ่านข้อมูลถ้ายังไม่ได้กดค้นหา/ฟิลเตอร์
  const [boCurrentPage, setBoCurrentPage] = useState(1);
  const [boPageSize, setBoPageSize] = useState(50); // ทีละ 50 รายการ
  const [boLoadProgress, setBoLoadProgress] = useState({ loaded: 0, isChunking: false });

  const branches = ['VX', 'SVL', 'TLL', 'PTX', 'PSN', 'SV', 'LAK8', 'JMPT', 'JmartDD', 'ຫົວຂົວ'];

  // Floating Toast Notification State
  const [toast, setToast] = useState(null);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraPermState, setCameraPermState] = useState('idle');
  const [debugLog, setDebugLog] = useState({
    lastTrigger: null,
    triggerType: 'NONE',
    lastCode: '-',
    status: 'READY'
  });

  // ─── Excel Import/Export States ───────────────────────────────────
  const [showImportModal, setShowImportModal] = useState(false);
  const [excelData, setExcelData] = useState([]);
  const [excelHeaders, setExcelHeaders] = useState([]);
  const [columnMapping, setColumnMapping] = useState({ barcode: '', qty: '' });
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0 });

  // ─── Loading states for async operations ──────────────────────
  const [isSubmittingBarcode, setIsSubmittingBarcode] = useState(false);
  const [isUpdatingQty, setIsUpdatingQty] = useState({});
  const [isDeletingBarcode, setIsDeletingBarcode] = useState({});

  // ─── Duplicate Warning Modal State (for Manual Qty Mode) ──────
  const [duplicateAlertData, setDuplicateAlertData] = useState(null);
  const [isLoadingDuplicateInfo, setIsLoadingDuplicateInfo] = useState(false);

  // ─── Missing Master Data Warning Modal State (Anti-Bogus Barcode) ──
  const [missingMasterAlert, setMissingMasterAlert] = useState(null);
  const masterCheckCacheRef = useRef(new Map());
  const approvedMissingBarcodesRef = useRef(new Set());

  const inputRef = useRef(null);
  const manualQtyInputRef = useRef(null);
  const lastScannedBarcodeRef = useRef(null);
  const lastScanTimeRef = useRef(0);
  const itemsRef = useRef(items);
  const scanModeRef = useRef('count');
  const manualQtyRef = useRef(1);
  const barcodeInputRef = useRef('');
  const isProcessingRef = useRef(false);
  const fetchDebounceRef = useRef(null); // ⏱️ Debounce rapid-scan fetches
  const selectedRoRefRef = useRef(selectedRoRef);

  // Keep refs in sync with state
  useEffect(() => { scanModeRef.current = scanMode; }, [scanMode]);
  useEffect(() => { manualQtyRef.current = manualQty; }, [manualQty]);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { barcodeInputRef.current = barcodeInput; }, [barcodeInput]);
  useEffect(() => { selectedRoRefRef.current = selectedRoRef; }, [selectedRoRef]);

  // Derived filtered items for search & view
  const filteredItems = useMemo(() => {
    let result = items;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(item =>
        item.barcode?.toLowerCase().includes(term) || item.name?.toLowerCase().includes(term)
      );
    }
    return result;
  }, [items, searchTerm]);

  const countTotalPages = Math.max(1, Math.ceil(filteredItems.length / countPageSize));
  const displayedCountPage = Math.min(countCurrentPage, countTotalPages);
  const paginatedItems = useMemo(() => {
    const start = (displayedCountPage - 1) * countPageSize;
    return filteredItems.slice(start, start + countPageSize);
  }, [filteredItems, displayedCountPage, countPageSize]);

  // ─── Memoized total QTY sum ──
  const totalQtySum = useMemo(() => {
    return items.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
  }, [items]);

  // Trigger floating toast with auto dismiss
  const showToast = (toastData) => {
    setToast(toastData);
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // ─── 1. FETCH REALTIME DATA FROM SUPABASE ─────────────────────────
  const fetchLak8Stock = async (silent = false, overrideBranch = null, overrideDate = null, overrideOwner = null, overrideRoRef = null) => {
    try {
      if (!silent) setIsLoading(true);

      // Use override values (passed from handleConfirmSetup to avoid stale closure),
      // or fall back to filter mode / current session state
      const targetBranch = overrideBranch ?? (isFilterMode ? filterBranch : selectedBranch);
      const targetDate = overrideDate ?? (isFilterMode ? filterDate : selectedDate);
      const targetOwner = overrideOwner ?? (isFilterMode ? null : lak8OwnerBranch);
      const targetRoRef = overrideRoRef ?? (isFilterMode ? null : selectedRoRef);

      let query = supabase.from('stock_count_lak8').select('*');

      if (targetBranch) query = query.eq('branch', targetBranch);
      if (targetDate) query = query.eq('count_date', targetDate);

      // ✅ KEY FIX: filter by owner_branch when branch=LAK8
      // Without this, selecting LAK8+VX fetches ALL LAK8 rows (TLL, PTX, etc.)
      if (targetBranch === 'LAK8' && targetOwner) {
        query = query.eq('owner_branch', targetOwner);
      }

      // 🏷️ Filter by RO Reference:
      // If a specific RO is chosen: fetch ONLY that RO
      // If NONE or not specified (General count): fetch ONLY records with NO RO (null or '')
      if (!isFilterMode) {
        if (targetRoRef && targetRoRef !== 'NONE' && targetRoRef.trim() !== '') {
          query = query.ilike('ro_reference', targetRoRef.trim());
        } else {
          // General count session: Do NOT show items belonging to specific ROs
          query = query.or('ro_reference.is.null,ro_reference.eq.');
        }
      }

      // 🏷️ Brand Filter: If joah, include 'joah' and null (legacy records); if technohub, match 'technohub'
      const currentBrand = selectedBrand || 'joah';
      if (currentBrand === 'technohub') {
        query = query.eq('brand', 'technohub');
      } else {
        query = query.or('brand.eq.joah,brand.is.null');
      }

      // Supabase returns at most 1,000 rows per request by default. Fetch in
      // chunks so the displayed total and pagination include every matching row.
      const orderedQuery = query.order('updated_at', { ascending: false });
      const data = [];
      const fetchChunkSize = 1000;
      for (let offset = 0; ; offset += fetchChunkSize) {
        const { data: chunk, error } = await orderedQuery.range(offset, offset + fetchChunkSize - 1);
        if (error) throw error;
        if (chunk?.length) data.push(...chunk);
        if (!chunk || chunk.length < fetchChunkSize) break;
      }

      if (data) {
        // ⚡ Auto-sync Doc Nos across staff: If any item in this session has doc_nos, sync it to current staff
        const itemWithDoc = data.find(item => Array.isArray(item.doc_nos) && item.doc_nos.length > 0);
        if (itemWithDoc && itemWithDoc.doc_nos?.length > 0) {
          const sharedDocs = itemWithDoc.doc_nos;
          setDocNos(prev => {
            if (!prev || prev.length === 0) {
              localStorage.setItem('lak8_doc_nos', JSON.stringify(sharedDocs));
              setHasDocNo(true);
              return sharedDocs;
            }
            return prev;
          });
        }

        const formatted = data.map(item => ({
          id: item.id,
          barcode: item.barcode,
          name: getProductName(item.barcode) || `ສິນຄ້າບາໂຄດ ${item.barcode}`,
          qty: Number(item.qty) || 0,
          createdBy: item.created_by || 'Unknown',
          branch: item.branch,
          owner_branch: item.owner_branch,
          doc_nos: item.doc_nos,
          countDate: item.count_date,
          timestamp: new Date(item.updated_at || item.created_at).toLocaleTimeString('lo-LA'),
          rawUpdatedAt: item.updated_at || item.created_at
        }));
        setItems(formatted);
        itemsRef.current = formatted;
        setCountCurrentPage(1);
      }
    } catch (err) {
      console.error('[Lak8 Fetch Error]', err);
      showToast({
        type: 'error',
        title: 'ຂໍ້ຜິດພາດ!',
        message: 'ບໍ່ສາມາດໂຫຼດຂໍ້ມູນໄດ້'
      });
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  const fetchLak8Events = async () => {
    try {
      const targetBranch = isFilterMode ? filterBranch : selectedBranch;
      const targetDate = isFilterMode ? filterDate : selectedDate;
      const targetOwner = isFilterMode ? null : lak8OwnerBranch;

      let query = supabase.from('stock_count_lak8_events').select('*');
      if (targetBranch) query = query.eq('branch', targetBranch);
      if (targetDate) query = query.eq('count_date', targetDate);
      if (targetOwner) query = query.eq('owner_branch', targetOwner);

      const { data, error } = await query.order('created_at', { ascending: false });
      if (!error && data) {
        setEvents(data);
      }
    } catch (err) {
      console.log('[Event fetch notice]', err.message);
    }
  };

  const fetchLak8Status = async () => {
    try {
      const targetBranch = isFilterMode ? filterBranch : selectedBranch;
      const targetDate = isFilterMode ? filterDate : selectedDate;
      const targetOwner = isFilterMode ? null : (selectedBranch === 'LAK8' ? lak8OwnerBranch : null);
      if (!targetBranch || !targetDate) return;

      // 1. Primary: Check receive_orders status in Supabase
      const { data: roOrders, error: roErr } = await supabase
        .from('receive_orders')
        .select('id, ro_number, full_reference, delivery_date, status')
        .ilike('store_code', targetBranch.trim());

      if (!roErr && roOrders && roOrders.length > 0) {
        let matched = roOrders.filter(order => isDateMatching(order.delivery_date, targetDate));
        if (!isFilterMode && selectedRoRef && selectedRoRef !== 'NONE') {
          const exactRo = matched.filter(
            order => (order.full_reference || order.ro_number || order.id) === selectedRoRef
          );
          if (exactRo.length > 0) matched = exactRo;
        }
        if (matched.length > 0) {
          const isCompleted = matched.some(order => String(order.status || '').split('|').includes('COUNT_COMPLETED'));
          setSessionStatus(isCompleted ? 'completed' : 'in_progress');
          return;
        }
      }

      // 2. Fallback: Check stock_count_lak8_status table
      let query = supabase.from('stock_count_lak8_status').select('status');
      query = query.eq('branch', targetBranch).eq('count_date', targetDate);
      if (targetBranch === 'LAK8' && targetOwner) {
        query = query.eq('owner_branch', targetOwner);
      } else {
        query = query.is('owner_branch', null);
      }

      const { data, error } = await query.maybeSingle();
      if (!error && data?.status) {
        setSessionStatus(data.status);
      }
    } catch (err) {
      console.log('[Status fetch notice]', err.message);
    }
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      alert('ຂະໜາດຮູບພາບໃຫຍ່ເກີນໄປ (ສູງສຸດ 5MB)');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setEventImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    if (!eventTitle.trim()) {
      alert('ກະລຸນາປ້ອນຫົວຂໍ້/ລາຍລະອຽດເຫດການ!');
      return;
    }

    setIsSubmittingEvent(true);
    const empId = currentUser?.employee_id || currentUser?.name || 'Staff';

    try {
      const newEvent = {
        branch: selectedBranch,
        owner_branch: selectedBranch === 'LAK8' ? lak8OwnerBranch : null,
        count_date: selectedDate,
        title: eventTitle.trim(),
        qty: Math.max(1, Number(eventQty) || 1),
        image_url: eventImage,
        created_by: empId,
        created_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('stock_count_lak8_events')
        .insert([newEvent])
        .select();

      if (error) {
        // Fallback to local state if table does not exist in DB yet
        console.warn('Events table might not exist yet, saving locally:', error.message);
        setEvents(prev => [{ ...newEvent, id: Date.now() }, ...prev]);
      } else if (data) {
        setEvents(prev => [data[0], ...prev]);
      }

      setEventTitle('');
      setEventQty(1);
      setEventImage(null);
      showToast({
        type: 'success',
        title: 'ບັນທຶກເຫດການສຳເລັດ! 📝',
        message: `ບັນທຶກ "${eventTitle}" เรียบร้อยแล้ว`
      });
    } catch (err) {
      console.error('[Event Insert Error]', err);
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  useEffect(() => {
    if (selectedBranch && selectedDate) {
      fetchLak8Stock();
      fetchLak8Events();
      fetchLak8Status();
    }
  }, [selectedBranch, selectedDate, lak8OwnerBranch, selectedRoRef, isFilterMode, filterBranch, filterDate]);

  const handleDeleteEvent = async (eventId) => {
    if (!window.confirm('\u0e97\u0ec8\u0eb2\u0e99\u0e95\u0ec9\u0ead\u0e87\u0e81\u0eb2\u0e99\u0ea5\u0eb6\u0e9a\u0ec0\u0eab\u0e94\u0e81\u0eb2\u0e99\u0e99\u0eb5\u0ec9\u0ec1\u0e97\u0ec9\u0e9a\u0ecd?')) return;
    try {
      const { error } = await supabase
        .from('stock_count_lak8_events')
        .delete()
        .eq('id', eventId);
      if (error) throw error;
      setEvents(prev => prev.filter(e => e.id !== eventId));
      showToast({ type: 'success', title: '\u0ea5\u0eb6\u0e9a\u0eaa\u0eb3\u0ec0\u0ea5\u0eb1\u0e94', message: '\u0ea5\u0eb2\u0e8d\u0e81\u0eb2\u0e99\u0ec0\u0eab\u0e94\u0e81\u0eb2\u0e99\u0e96\u0eb7\u0e81\u0ea5\u0eb6\u0e9a\u0ead\u0ead\u0e81\u0ec1\u0ea5\u0ec9\u0ea7' });
    } catch (err) {
      showToast({ type: 'error', title: '\u0e9c\u0eb4\u0e94\u0e9e\u0eb2\u0e94!', message: '\u0e9a\u0ecd\u0ec8\u0eaa\u0eb2\u0ea1\u0eb2\u0e96\u0ea5\u0eb6\u0e9a\u0ec4\u0e94\u0ec9' });
    }
  };


  useEffect(() => {
    const targetBranch = isFilterMode ? filterBranch : selectedBranch;
    const targetDate = isFilterMode ? filterDate : selectedDate;

    if (!targetBranch || !targetDate) return;

    // ⚡ CHANNEL 1: Stock Realtime with SERVER-SIDE branch filter (most reliable)
    const stockChannel = supabase
      .channel(`lak8_stock_rt_${targetBranch}_${targetDate}_${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'stock_count_lak8',
          filter: `branch=eq.${targetBranch}`   // ✅ Server-side filter — avoids stale closure bugs
        },
        (payload) => {
          // Client-side date check only (lightweight)
          const itemDate = payload.new?.count_date || payload.old?.count_date;
          if (targetDate && itemDate && itemDate !== targetDate) return;

          // Client-side RO Reference check:
          const activeRoRef = selectedRoRefRef.current;
          const itemRoRef = (payload.new?.ro_reference || payload.old?.ro_reference || '').trim();
          if (activeRoRef && activeRoRef !== 'NONE' && activeRoRef.trim() !== '') {
            // If in a specific RO session: only accept items with matching RO
            if (itemRoRef.toLowerCase() !== activeRoRef.toLowerCase().trim()) return;
          } else {
            // If in general count session: discard items that belong to a specific RO
            if (itemRoRef !== '') return;
          }

          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const newData = payload.new;
            setItems(prev => {
              const filtered = prev.filter(i => i.id !== newData.id);
              const formattedItem = {
                id: newData.id,
                barcode: newData.barcode,
                name: getProductName(newData.barcode) || `ສິນຄ້າບາໂຄດ ${newData.barcode}`,
                qty: Number(newData.qty) || 0,
                createdBy: newData.created_by || 'Unknown',
                branch: newData.branch,
                owner_branch: newData.owner_branch,
                doc_nos: newData.doc_nos,
                countDate: newData.count_date,
                timestamp: new Date(newData.updated_at || newData.created_at).toLocaleTimeString('lo-LA'),
                rawUpdatedAt: newData.updated_at || newData.created_at
              };
              return [formattedItem, ...filtered];
            });
          } else if (payload.eventType === 'DELETE') {
            setItems(prev => prev.filter(i => i.id !== payload.old.id));
          }
        }
      )
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          console.log(`[Realtime] Stock channel CONNECTED ✅ (${targetBranch}/${targetDate})`);
        } else if (status === 'CHANNEL_ERROR') {
          console.error('[Realtime] Stock channel ERROR ❌', err);
        } else if (status === 'TIMED_OUT') {
          console.warn('[Realtime] Stock channel TIMED OUT ⚠️');
        }
      });

    // ⏱️ POLLING FALLBACK: every 30s silent refresh in case WebSocket drops
    const pollingInterval = setInterval(() => {
      fetchLak8Stock(true);
    }, 30000);

    // ⚡ CHANNEL 2: Status Realtime (optional — isolated from stock channel)
    let statusChannel = null;
    try {
      statusChannel = supabase
        .channel(`lak8_status_rt_${targetBranch}_${targetDate}_${Date.now()}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'stock_count_lak8_status' },
          (payload) => {
            const item = payload.new || payload.old;
            if (item?.branch === targetBranch && item?.count_date === targetDate) {
              const targetOwner = selectedBranch === 'LAK8' ? lak8OwnerBranch : null;
              const isMatchOwner = targetBranch === 'LAK8' ? item?.owner_branch === targetOwner : true;
              if (isMatchOwner && payload.new?.status) {
                setSessionStatus(payload.new.status);
              }
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'receive_orders' },
          (payload) => {
            const updated = payload.new;
            if (
              updated &&
              String(updated.store_code || '').trim().toUpperCase() === String(targetBranch || '').trim().toUpperCase() &&
              isDateMatching(updated.delivery_date, targetDate)
            ) {
              if (!isFilterMode && selectedRoRef && selectedRoRef !== 'NONE') {
                const ref = updated.full_reference || updated.ro_number || updated.id;
                if (ref !== selectedRoRef) return;
              }
              setSessionStatus(String(updated.status || '').split('|').includes('COUNT_COMPLETED') ? 'completed' : 'in_progress');
              setAvailableRos(prev =>
                prev.map(r => (r.id === updated.id ? { ...r, status: updated.status } : r))
              );
            }
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('[Realtime] Status channel skipped:', err.message);
    }

    return () => {
      clearInterval(pollingInterval);
      supabase.removeChannel(stockChannel);
      if (statusChannel) supabase.removeChannel(statusChannel);
    };
  }, [selectedBranch, selectedDate, selectedRoRef, isFilterMode, filterBranch, filterDate]);

  const toggleSessionStatus = async () => {
    const isConfirm = window.confirm(
      sessionStatus === 'completed'
        ? 'ທ່ານຕ້ອງການປ່ຽນສະຖານະກັບມາເປັນ "ກຳລັງນັບ" ແທ້ບໍ?'
        : 'ທ່ານຕ້ອງການປ່ຽນສະຖານະເປັນ "ນັບສຳເລັດແລ້ວ" ແທ້ບໍ?'
    );
    if (!isConfirm) return;

    const nextStatus = sessionStatus === 'completed' ? 'in_progress' : 'completed';
    const nextRoStatus = nextStatus === 'completed' ? 'COUNT_COMPLETED' : 'CHECKING';
    const targetBranch = isFilterMode ? filterBranch : selectedBranch;
    const targetDate = isFilterMode ? filterDate : selectedDate;

    setSessionStatus(nextStatus);
    const statusKey = `lak8_status_${targetBranch}_${targetDate}_${lak8OwnerBranch}`;
    localStorage.setItem(statusKey, nextStatus);

    // 1. Update receive_orders status in Supabase so ReceiveCheckV0 shows COUNT_COMPLETED
    try {
      if (targetBranch && targetDate) {
        const { data: roOrders, error: fetchErr } = await supabase
          .from('receive_orders')
          .select('id, ro_number, full_reference, delivery_date, status')
          .ilike('store_code', targetBranch.trim());

        if (!fetchErr && roOrders && roOrders.length > 0) {
          let matched = roOrders.filter(order => isDateMatching(order.delivery_date, targetDate));
          if (!isFilterMode && selectedRoRef && selectedRoRef !== 'NONE') {
            const exactRo = matched.filter(
              order => (order.full_reference || order.ro_number || order.id) === selectedRoRef
            );
            if (exactRo.length > 0) matched = exactRo;
          }

          if (matched.length > 0) {
            const updatedAt = new Date().toISOString();
            const updatesMap = new Map();
            const updatePromises = matched.map((o) => {
              const parts = String(o.status || '').split('|');
              const hasOdooMark = parts.includes('OV') || parts.includes('ODOO_VALIDATED');
              const composedStatus = hasOdooMark ? `${nextRoStatus}|OV` : nextRoStatus;
              updatesMap.set(o.id, composedStatus);
              return supabase
                .from('receive_orders')
                .update({ status: composedStatus, updated_at: updatedAt })
                .eq('id', o.id);
            });
            const results = await Promise.all(updatePromises);
            const firstErr = results.find(r => r.error)?.error;

            if (firstErr) {
              console.warn('receive_orders status update notice:', firstErr.message);
            } else {
              setAvailableRos(prev =>
                prev.map(r => (updatesMap.has(r.id) ? { ...r, status: updatesMap.get(r.id) } : r))
              );
            }
          }
        }
      }
    } catch (roErr) {
      console.warn('RO status sync notice:', roErr.message);
    }

    // 2. Fallback: Upsert into stock_count_lak8_status (non-blocking)
    try {
      await supabase
        .from('stock_count_lak8_status')
        .upsert(
          [
            {
              branch: targetBranch,
              owner_branch: targetBranch === 'LAK8' ? lak8OwnerBranch : null,
              count_date: targetDate,
              status: nextStatus,
              updated_at: new Date().toISOString()
            }
          ],
          { onConflict: 'branch,count_date,owner_branch' }
        );
    } catch (err) {
      console.warn('Status upsert notice:', err.message);
    }

    showToast({
      type: nextStatus === 'completed' ? 'success' : 'info',
      title: nextStatus === 'completed' ? 'ສຳເລັດແລ້ວ! 🎉' : 'ກຳລັງນັບ... ⏳',
      message: `ສະຖານະຖືກປ່ຽນເປັນ ${nextStatus === 'completed' ? 'ນັບສຳເລັດແລ້ວ (COUNT_COMPLETED)' : 'ກຳລັງດຳເນີນການນັບ'}`
    });
  };

  // ─── RO / SO Reference Selection for Receive Check Linking ────────
  const isDateMatching = (dbDate, inputDate) => {
    if (!dbDate || !inputDate) return false;
    const cleanDb = String(dbDate).trim();
    const cleanIn = String(inputDate).trim();
    if (cleanDb === cleanIn) return true;

    // Convert inputDate (YYYY-MM-DD) to DD/MM/YYYY variations
    if (cleanIn.includes('-')) {
      const [y, m, d] = cleanIn.split('-');
      const d1 = `${d}/${m}/${y}`;
      const d2 = `${parseInt(d, 10)}/${parseInt(m, 10)}/${y}`;
      const d3 = `${parseInt(d, 10)}/${m}/${y}`;
      const d4 = `${d}/${parseInt(m, 10)}/${y}`;
      if (cleanDb === d1 || cleanDb === d2 || cleanDb === d3 || cleanDb === d4) return true;
    }

    // Convert dbDate (DD/MM/YYYY) to YYYY-MM-DD
    if (cleanDb.includes('/')) {
      const parts = cleanDb.split('/');
      if (parts.length === 3) {
        const [d, m, y] = parts;
        const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
        if (iso === cleanIn) return true;
      }
    }

    return false;
  };

  useEffect(() => {
    if (!selectedBranch || !selectedDate) {
      setAvailableRos([]);
      return;
    }

    let isMounted = true;
    const fetchMatchingRos = async () => {
      setIsLoadingRos(true);
      try {
        const { data, error } = await supabase
          .from('receive_orders')
          .select('id, ro_number, so_number, full_reference, delivery_date, store_code, store_name, total_items, total_ro_qty, status')
          .ilike('store_code', selectedBranch.trim());

        if (error) {
          console.warn('[RO Fetch Notice]', error.message);
          if (isMounted) setAvailableRos([]);
          return;
        }

        if (isMounted && data) {
          const matched = data.filter(order => isDateMatching(order.delivery_date, selectedDate));
          setAvailableRos(matched);

          // If current selectedRoRef is empty or not in matched, default to first or keep saved
          if (matched.length > 0) {
            setSelectedRoRef(prev => {
              if (prev === 'NONE') return 'NONE';
              const exists = matched.some(m => (m.full_reference || m.ro_number || m.id) === prev);
              return exists ? prev : (matched[0].full_reference || matched[0].ro_number || matched[0].id);
            });
          } else {
            setSelectedRoRef('');
          }
        }
      } catch (err) {
        console.error('Error fetching RO orders:', err);
        if (isMounted) setAvailableRos([]);
      } finally {
        if (isMounted) setIsLoadingRos(false);
      }
    };

    fetchMatchingRos();

    return () => {
      isMounted = false;
    };
  }, [selectedBranch, selectedDate]);

  // ─── Setup Session ────────────────────────────────────────────────
  const handleConfirmSetup = () => {
    if (!selectedBranch || !selectedDate) {
      alert('ກະລຸນາເລືອກສາຂາ ແລະ ວັນທີກ່ອນ!');
      return;
    }
    if (selectedBranch === 'LAK8' && !lak8OwnerBranch) {
      alert('ກະລຸນາເລືອກສາຂາເຈົ້າຂອງຂອງສຳລັບ LAK8!');
      return;
    }

    const validDocNos = hasDocNo ? docNos.filter(d => d.trim() !== '') : [];

    localStorage.setItem('lak8_branch', selectedBranch);
    localStorage.setItem('lak8_date', selectedDate);
    localStorage.setItem('lak8_owner_branch', lak8OwnerBranch);
    localStorage.setItem('lak8_doc_nos', JSON.stringify(validDocNos));
    if (selectedRoRef && selectedRoRef !== 'NONE') {
      localStorage.setItem('lak8_ro_reference', selectedRoRef);
    } else {
      localStorage.removeItem('lak8_ro_reference');
    }

    const statusKey = `lak8_status_${selectedBranch}_${selectedDate}_${lak8OwnerBranch}`;
    const savedStatus = localStorage.getItem(statusKey) || 'in_progress';
    setSessionStatus(savedStatus);
    setDocNos(validDocNos);

    setShowSetupModal(false);
    // ✅ Pass values directly — React setState is async so closure still has old values
    fetchLak8Stock(false, selectedBranch, selectedDate, lak8OwnerBranch, selectedRoRef);
  };

  const handleLogoutSession = () => {
    if (window.confirm('ທ່ານຕ້ອງການອອກຈາກເຊດຊັນການນັບນີ້ບໍ?')) {
      localStorage.removeItem('lak8_branch');
      localStorage.removeItem('lak8_date');
      localStorage.removeItem('lak8_owner_branch');
      localStorage.removeItem('lak8_doc_nos');
      localStorage.removeItem('lak8_ro_reference');
      setSelectedBranch('');
      setLak8OwnerBranch('');
      setDocNos([]);
      setHasDocNo(false);
      setSelectedRoRef('');
      setAvailableRos([]);
      setShowSetupModal(true);
    }
  };

  // ─── HARDWARE VOLUME BUTTON TRIGGER ──────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown', 'F1', 'F2', 'F12'].includes(e.key) || e.code?.includes('Volume')) {
        e.preventDefault();
        if (showSetupModal) return;

        setDebugLog(prev => ({
          ...prev,
          lastTrigger: new Date().toLocaleTimeString('lo-LA'),
          triggerType: 'VOLUME_KEY 🔘',
          status: 'TRIGGER FIRED'
        }));

        const currentInput = barcodeInputRef.current;
        if (currentInput && currentInput.trim()) {
          processScanCode(currentInput.trim());
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSetupModal]);

  // Auto focus ONLY when camera is OFF
  useEffect(() => {
    if (!isCameraActive && inputRef.current && !showSetupModal) {
      inputRef.current.focus();
    }
  }, [isCameraActive, scanMode, showSetupModal]);

  // ─── CAMERA SCANNER ──────────────────────────────────────────────
  useEffect(() => {
    let html5Scanner = null;
    let isMounted = true;
    let startPromise = null;

    if (isCameraActive) {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
          .then((stream) => {
            stream.getTracks().forEach(track => track.stop());
            if (!isMounted) return;

            setTimeout(() => {
              if (!isMounted) return;
              import('html5-qrcode').then(({ Html5Qrcode, Html5QrcodeSupportedFormats }) => {
                if (!isMounted) return;

                const element = document.getElementById('lak8-reader');
                if (!element) return;

                const formatsToSupport = [
                  Html5QrcodeSupportedFormats.EAN_13,
                  Html5QrcodeSupportedFormats.CODE_128
                ];

                html5Scanner = new Html5Qrcode('lak8-reader', { formatsToSupport, verbose: false });

                startPromise = html5Scanner.start(
                  { facingMode: 'environment' },
                  {
                    fps: 15,
                    qrbox: { width: 260, height: 140 },
                    experimentalFeatures: {
                      useBarCodeDetectorIfSupported: true
                    }
                  },
                  (decodedText) => {
                    if (isProcessingRef.current) return;

                    const now = Date.now();
                    const cleanCode = decodedText.trim();

                    if (!/^\d{13}$/.test(cleanCode)) return;

                    if (
                      lastScannedBarcodeRef.current === cleanCode &&
                      (now - lastScanTimeRef.current) < 2500
                    ) return;

                    lastScannedBarcodeRef.current = cleanCode;
                    lastScanTimeRef.current = now;

                    try {
                      const ctx = new (window.AudioContext || window.webkitAudioContext)();
                      const osc = ctx.createOscillator();
                      osc.type = 'sine';
                      osc.frequency.setValueAtTime(1000, ctx.currentTime);
                      osc.connect(ctx.destination);
                      osc.start();
                      osc.stop(ctx.currentTime + 0.12);
                    } catch (e) { }

                    const currentMode = scanModeRef.current;

                    if (currentMode === 'manual') {
                      setBarcodeInput(cleanCode);
                      setIsCameraActive(false);
                      setCameraPermState('idle');
                      showToast({ type: 'info', title: 'ສະແກນສຳເລັດ ✅', message: 'ກະລຸນາຕັ້ງຈຳນວນ ແລ້ວກົດ ຕົກລົງ' });
                      return;
                    }

                    if (currentMode === 'search') {
                      setSearchTerm(cleanCode);
                      setIsCameraActive(false);
                      setCameraPermState('idle');
                      setScanMode('count');
                      return;
                    }

                    isProcessingRef.current = true;
                    processScanCode(cleanCode, false).finally(() => {
                      isProcessingRef.current = false;
                    });
                  },
                  () => { }
                ).catch(err => {
                  console.error('Camera start error:', err);
                });
              });
            }, 200);
          })
          .catch((err) => {
            alert('ກະລຸນາອະນຸຍາດການໃຊ້ກ້ອງ!');
            setIsCameraActive(false);
          });
      }
    }

    return () => {
      isMounted = false;
      if (html5Scanner && html5Scanner.isScanning) {
        html5Scanner.stop().then(() => html5Scanner.clear()).catch(() => { });
      }
    };
  }, [isCameraActive]);

  const getProductName = (barcode) => {
    if (!masterData || masterData.length === 0) return null;
    const found = masterData.find(m => m.barcode === barcode || m.item_code === barcode);
    return found?.name || found?.item_name || null;
  };

  const checkBarcodeInMasterData = async (code) => {
    if (!code) return true;
    if (masterCheckCacheRef.current.has(code)) {
      return masterCheckCacheRef.current.get(code);
    }

    if (Array.isArray(masterData) && masterData.length > 0) {
      const localMatch = masterData.some(
        (m) => String(m.barcode || m.Barcode || m.item_code || '').trim() === code
      );
      if (localMatch) {
        masterCheckCacheRef.current.set(code, true);
        return true;
      }
    }

    try {
      const { data, error } = await supabase
        .from('master_data')
        .select('barcode')
        .eq('barcode', code)
        .limit(1);

      if (error) {
        console.warn('[MasterData Check Warning]', error.message);
        return true; // Fail-open on network error so valid scans aren't falsely blocked
      }

      const exists = Array.isArray(data) && data.length > 0;
      masterCheckCacheRef.current.set(code, exists);
      return exists;
    } catch (err) {
      console.warn('[MasterData Check Exception]', err?.message);
      return true;
    }
  };

  // ─── 2. PROCESS SCAN & UPSERT ─────────────────────────────────────
  const processScanCode = async (
    codeToScan,
    clearInput = true,
    forceConfirmDuplicate = false,
    forceConfirmMissingMaster = false
  ) => {
    const code = codeToScan.trim();
    if (!code) return;

    if (!allowAnyBarcode && !/^\d{13}$/.test(code)) {
      if (clearInput) {
        showToast({
          type: 'error',
          title: 'ເລກບາໂຄດບໍ່ຖືກຕ້ອງ! ❌',
          message: 'ລະບົບຮອງຮັບສະເພາະບາໂຄດຕົວເລກ 13 ຫຼັກເທົ່ານັ້ນ'
        });
      }
      return;
    }

    const addAmount = scanModeRef.current === 'count' ? 1 : Math.max(1, Number(manualQtyRef.current) || 1);

    // 🛡️ Anti-Bogus Barcode Guard: Check if barcode exists in master_data before counting
    if (!forceConfirmMissingMaster && !approvedMissingBarcodesRef.current.has(code)) {
      const existsInMaster = await checkBarcodeInMasterData(code);
      if (!existsInMaster) {
        // Play distinct warning beep
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(340, ctx.currentTime);
          osc.frequency.setValueAtTime(260, ctx.currentTime + 0.12);
          osc.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.28);
        } catch (e) { }

        setMissingMasterAlert({
          barcode: code,
          addAmount,
          clearInput
        });
        return;
      }
    }

    // ⚠️ In Manual Mode (✏️ ພິມຈຳນວນ), check if barcode was already counted in this session
    if (scanModeRef.current === 'manual' && !forceConfirmDuplicate) {
      const existingMatches = (itemsRef.current || []).filter(item => String(item.barcode || '').trim() === code);
      const existingTotalQty = existingMatches.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

      if (existingMatches.length > 0 && existingTotalQty > 0) {
        // Find most recent matching item in current session
        const mostRecent = [...existingMatches].sort((a, b) => {
          const timeA = new Date(a.rawUpdatedAt || a.timestamp || 0).getTime();
          const timeB = new Date(b.rawUpdatedAt || b.timestamp || 0).getTime();
          return timeB - timeA;
        })[0] || existingMatches[0];

        // Play warning beep
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(440, ctx.currentTime);
          osc.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.22);
        } catch (e) { }

        setIsLoadingDuplicateInfo(true);
        setDuplicateAlertData({
          barcode: code,
          existingQty: existingTotalQty,
          addAmount,
          clearInput,
          productName: null,
          price: null,
          customImageUrl: null,
          lastScannedBy: mostRecent?.createdBy || null,
          lastScannedAt: mostRecent?.rawUpdatedAt || null
        });

        try {
          let dbStockQuery = supabase
            .from('stock_count_lak8')
            .select('created_by, updated_at, created_at')
            .eq('barcode', code);

          if (selectedBranch) dbStockQuery = dbStockQuery.eq('branch', selectedBranch);
          if (selectedDate) dbStockQuery = dbStockQuery.eq('count_date', selectedDate);
          if (selectedBranch === 'LAK8' && lak8OwnerBranch) dbStockQuery = dbStockQuery.eq('owner_branch', lak8OwnerBranch);
          if (selectedRoRef && selectedRoRef !== 'NONE' && selectedRoRef.trim() !== '') {
            dbStockQuery = dbStockQuery.ilike('ro_reference', selectedRoRef.trim());
          }

          const [pcRes, stockRes] = await Promise.all([
            supabase
              .from('price_checker')
              .select('barcode, product_name, price, image_url')
              .eq('barcode', code)
              .maybeSingle(),
            dbStockQuery
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle()
          ]);

          const pcData = pcRes?.data;
          const latestStockRow = stockRes?.data;

          setDuplicateAlertData(prev => prev ? ({
            ...prev,
            productName: pcData?.product_name || prev.productName,
            price: (pcData?.price !== null && pcData?.price !== undefined) ? Number(pcData.price) : prev.price,
            customImageUrl: pcData?.image_url || prev.customImageUrl,
            lastScannedBy: latestStockRow?.created_by || prev.lastScannedBy,
            lastScannedAt: latestStockRow?.updated_at || latestStockRow?.created_at || prev.lastScannedAt
          }) : null);
        } catch (err) {
          console.warn('[Price checker / Stock lookup notice]', err.message);
        } finally {
          setIsLoadingDuplicateInfo(false);
        }
        return;
      }
    }

    setIsSubmittingBarcode(true);
    const empId = currentUser?.employee_id || currentUser?.name || 'Staff';

    try {
      const { error } = await supabase.rpc('increment_stock_lak8_v2', {
        target_barcode: code,
        amount: addAmount,
        user_id: empId,
        target_branch: selectedBranch,
        target_date: selectedDate,
        p_owner_branch: selectedBranch === 'LAK8' ? lak8OwnerBranch : null,
        p_doc_nos: selectedBranch === 'LAK8' && docNos.length > 0 ? docNos : null,
        p_brand: selectedBrand || 'joah',
        p_ro_reference: (selectedRoRef && selectedRoRef !== 'NONE') ? selectedRoRef : null
      });

      if (error) throw error;

      // ⚡ Debounced fetch: wait 1.5s after last scan before refreshing list
      // This prevents spamming Supabase with a request per scan during rapid counting
      if (fetchDebounceRef.current) clearTimeout(fetchDebounceRef.current);
      fetchDebounceRef.current = setTimeout(() => {
        fetchLak8Stock(true);
      }, 1500);

      if (clearInput) {
        setBarcodeInput('');
        setTimeout(() => {
          if (scanModeRef.current === 'manual' && manualQtyInputRef.current) {
            manualQtyInputRef.current.focus();
            manualQtyInputRef.current.select();
          } else if (inputRef.current) {
            inputRef.current.focus();
          }
        }, 50);
      }

      showToast({
        type: 'success',
        title: 'ບັນທຶກສຳເລັດ! ➕',
        message: `ບາໂຄດ ${code} ເພີ່ມ ${addAmount} QTY`
      });

    } catch (err) {
      console.error('[Scan Error]', err);
      showToast({ type: 'error', title: 'ເກີດຂໍ້ຜິດພາດ!', message: 'ບໍ່ສາມາດບັນທຶກຂໍ້ມູນໄດ້' });
    } finally {
      setIsSubmittingBarcode(false);
    }
  };

  const handleBarcodeSubmit = (e) => {
    e.preventDefault();
    processScanCode(barcodeInput);
  };

  const updateItemQty = async (id, currentQty, delta) => {
    const newQty = Math.max(0, currentQty + delta);
    if (newQty === currentQty) return;

    setIsUpdatingQty(prev => ({ ...prev, [id]: true }));
    try {
      const { error } = await supabase
        .from('stock_count_lak8')
        .update({ qty: newQty, updated_at: new Date().toISOString() })
        .eq('id', id);

      if (error) throw error;
      fetchLak8Stock(true);
    } catch (err) {
      showToast({ type: 'error', title: 'ຜິດພາດ!', message: 'ບໍ່ສາມາດປ່ຽນຈຳນວນໄດ້' });
    } finally {
      setIsUpdatingQty(prev => ({ ...prev, [id]: false }));
    }
  };

  const deleteItem = async (id) => {
    if (!window.confirm('ຢືນຢັນການລຶບລາຍການນີ້?')) return;
    setIsDeletingBarcode(prev => ({ ...prev, [id]: true }));
    try {
      const { error } = await supabase.from('stock_count_lak8').delete().eq('id', id);
      if (error) throw error;
      fetchLak8Stock(true);
      showToast({ type: 'success', title: 'ລຶບສຳເລັດ', message: 'ລາຍການຖືກລຶບອອກແລ້ວ' });
    } catch (err) {
      showToast({ type: 'error', title: 'ຜິດພາດ!', message: 'ບໍ່ສາມາດລຶບໄດ້' });
    } finally {
      setIsDeletingBarcode(prev => ({ ...prev, [id]: false }));
    }
  };

  // ─── ENRICHMENT HELPERS FOR EXCEL EXPORT (MASTER_DATA NAMES + PRODUCT IMAGES) ───
  const HAS_LAO_REGEX = /[\u0E80-\u0EFF]/;

  const fetchMasterNamesForExport = async (barcodes = []) => {
    const uniqueBarcodes = [...new Set(barcodes.map(b => String(b || '').trim()).filter(Boolean))];
    const nameMap = new Map(); // barcode -> { nameLa, nameEn }
    if (uniqueBarcodes.length === 0) return nameMap;

    const CHUNK_SIZE = 200;

    // 1. Fetch Lao + English names from public.master_data (prioritize Global 'ໂພນສີນວນ')
    for (let i = 0; i < uniqueBarcodes.length; i += CHUNK_SIZE) {
      const chunk = uniqueBarcodes.slice(i, i + CHUNK_SIZE);
      const { data, error } = await supabase
        .from('master_data')
        .select('barcode, product_name_la, item_name, branch_id')
        .in('barcode', chunk);

      if (error || !data) continue;

      const byBarcode = new Map();
      data.forEach((row) => {
        const bc = String(row.barcode || '').trim();
        if (!byBarcode.has(bc)) byBarcode.set(bc, []);
        byBarcode.get(bc).push(row);
      });

      byBarcode.forEach((rows, bc) => {
        const sorted = [...rows].sort((a, b) => {
          if (a.branch_id === 'ໂພນສີນວນ' && b.branch_id !== 'ໂພນສີນວນ') return -1;
          if (b.branch_id === 'ໂພນສີນວນ' && a.branch_id !== 'ໂພນສີນວນ') return 1;
          return 0;
        });

        const primary = sorted[0];
        const laCandidates = sorted
          .flatMap(r => [r.product_name_la, r.item_name])
          .map(v => String(v || '').trim())
          .filter(Boolean);
        const enCandidates = sorted
          .flatMap(r => [r.item_name, r.product_name_la])
          .map(v => String(v || '').trim())
          .filter(Boolean);

        const laoName = laCandidates.find(v => HAS_LAO_REGEX.test(v)) || String(primary.product_name_la || '').trim();
        const engName = enCandidates.find(v => !HAS_LAO_REGEX.test(v)) || String(primary.item_name || '').trim();

        nameMap.set(bc, {
          nameLa: laoName || String(primary.item_name || '').trim() || '',
          nameEn: engName || '',
        });
      });
    }

    // 2. Supplement missing or Lao-only English names from mr_kim_catalog when available
    const needSupplement = uniqueBarcodes.filter((bc) => {
      const entry = nameMap.get(bc);
      if (!entry) return true;
      return !entry.nameLa || !entry.nameEn || HAS_LAO_REGEX.test(entry.nameEn);
    });

    for (let i = 0; i < needSupplement.length; i += CHUNK_SIZE) {
      const chunk = needSupplement.slice(i, i + CHUNK_SIZE);
      const { data, error } = await supabase
        .from('mr_kim_catalog')
        .select('barcode, item_name_lao, item_name_eng')
        .in('barcode', chunk);

      if (error || !data) continue;

      data.forEach((row) => {
        const bc = String(row.barcode || '').trim();
        const existing = nameMap.get(bc) || { nameLa: '', nameEn: '' };
        const candidates = [row.item_name_lao, row.item_name_eng]
          .map(v => String(v || '').trim())
          .filter(Boolean);
        const laoFromKim = candidates.find(v => HAS_LAO_REGEX.test(v)) || String(row.item_name_lao || '').trim();
        const engFromKim = candidates.find(v => !HAS_LAO_REGEX.test(v)) || String(row.item_name_eng || '').trim();

        if (!existing.nameLa && laoFromKim) existing.nameLa = laoFromKim;
        if ((!existing.nameEn || HAS_LAO_REGEX.test(existing.nameEn)) && engFromKim && !HAS_LAO_REGEX.test(engFromKim)) {
          existing.nameEn = engFromKim;
        }
        nameMap.set(bc, existing);
      });
    }

    return nameMap;
  };

  const fetchCompressedProductImageBase64 = async (barcode) => {
    const bc = String(barcode || '').trim();
    if (!bc) return null;
    const urls = getProductImageFallbacks(bc);
    for (const url of urls) {
      try {
        const resp = await fetch(url, { mode: 'cors' });
        if (!resp.ok) continue;
        const blob = await resp.blob();
        if (!blob || blob.size === 0) continue;

        const objectUrl = URL.createObjectURL(blob);
        try {
          const base64 = await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              try {
                const MAX_DIM = 120;
                let w = img.naturalWidth || MAX_DIM;
                let h = img.naturalHeight || MAX_DIM;
                const scale = Math.min(1, MAX_DIM / Math.max(w, h));
                w = Math.max(1, Math.round(w * scale));
                h = Math.max(1, Math.round(h * scale));

                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);

                const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                resolve(dataUrl.split(',')[1] || null);
              } catch {
                resolve(null);
              }
            };
            img.onerror = () => resolve(null);
            img.src = objectUrl;
          });
          if (base64) return base64;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      } catch {
        // Try next image extension
      }
    }
    return null;
  };

  const fetchProductImagesBatch = async (barcodes = [], onProgress) => {
    const uniqueBarcodes = [...new Set(barcodes.map(b => String(b || '').trim()).filter(Boolean))];
    const imgMap = new Map();
    if (uniqueBarcodes.length === 0) return imgMap;

    const CONCURRENCY = 8;
    let completed = 0;
    let cursor = 0;

    const worker = async () => {
      while (cursor < uniqueBarcodes.length) {
        const idx = cursor++;
        const bc = uniqueBarcodes[idx];
        const base64 = await fetchCompressedProductImageBase64(bc);
        if (base64) imgMap.set(bc, base64);
        completed += 1;
        if (onProgress) onProgress(completed, uniqueBarcodes.length);
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, uniqueBarcodes.length) }, worker));
    return imgMap;
  };

  // ─── ELEGANT EXCEL EXPORT WITH EXCELJS ─────────────────────────────
  const handleExportExcel = async () => {
    try {
      const allBarcodes = items.map(i => i.barcode);
      const [masterNameMap, productImgMap] = await Promise.all([
        fetchMasterNamesForExport(allBarcodes),
        fetchProductImagesBatch(allBarcodes),
      ]);

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Joah Warehouse Validator';
      workbook.created = new Date();

      const fontPhetsarath = { name: 'Phetsarath OT', size: 11 };
      const fontHeader = { name: 'Phetsarath OT', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF000000' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF000000' } }
      };
      const headerFill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF334155' } // Slate 700
      };
      const centerAlignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      const leftAlignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      // Register unique product images once in workbook
      const excelImageIdMap = new Map();
      productImgMap.forEach((base64, bc) => {
        try {
          const imgId = workbook.addImage({ base64, extension: 'jpeg' });
          excelImageIdMap.set(bc, imgId);
        } catch (e) {
          console.warn('Skip invalid image for barcode:', bc, e);
        }
      });

      // ─── Sheet 1: Stock Count ──────────────────────────────────────
      const sheet1 = workbook.addWorksheet('Stock Count');

      const currentOwner = selectedBranch === 'LAK8' ? (lak8OwnerBranch || '-') : '-';
      const docStr = docNos && docNos.length > 0 ? docNos.join(', ') : '-';
      const totalQty = items.reduce((acc, i) => acc + (Number(i.qty) || 0), 0);

      // Determine Brand Display Name dynamically based on selectedBrand state
      const brandName = selectedBrand === 'technohub' ? 'Techno Hub' : 'JOAH';
      const brandPrefix = selectedBrand === 'technohub' ? 'TechnoHub' : 'JOAH';

      sheet1.mergeCells('A1:L1');
      const titleCell = sheet1.getCell('A1');
      titleCell.value = `📦 ບົດລາຍງານການນັບສະຕັອກ ${brandName} (Stock Count Report ${brandName})`;
      titleCell.font = { name: 'Phetsarath OT', size: 16, bold: true, color: { argb: 'FF1E293B' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

      sheet1.mergeCells('A2:L2');
      const infoCell = sheet1.getCell('A2');
      infoCell.value = `ສາຂາ: ${selectedBranch || 'All'} | ສາຂາເຈົ້າຂອງ: ${currentOwner} | ວັນທີ: ${selectedDate} | ເລກບິນ: ${docStr} | ລວມ: ${items.length} ລາຍການ (${totalQty} QTY)`;
      infoCell.font = { name: 'Phetsarath OT', size: 11, italic: true, color: { argb: 'FF475569' } };
      infoCell.alignment = { horizontal: 'center', vertical: 'middle' };

      sheet1.addRow([]); // Blank row 3

      const headers = [
        'ລຳດັບ (#)',
        'ຮູບພາບ (Image)',
        'ເລກບາໂຄດ (Barcode)',
        'ຊື່ສິນຄ້າ ພາສາລາວ (Name LA)',
        'ຊື່ສິນຄ້າ ພາສາອັງກິດ (Name EN)',
        'ຈຳນວນ (QTY)',
        'ສາຂາຫຼັກ (Branch)',
        'ສາຂາເຈົ້າຂອງ (Owner Branch)',
        'ເລກທີບິນ (Doc Nos)',
        'ວັນທີນັບ (Count Date)',
        'ຜູ້ບັນທຶກ (Staff)',
        'ເວລາ (Time)'
      ];
      const headerRow = sheet1.addRow(headers);
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = fontHeader;
        cell.fill = headerFill;
        cell.alignment = centerAlignment;
        cell.border = thinBorder;
      });

      items.forEach((item, index) => {
        const bc = String(item.barcode || '').trim();
        const masterNames = masterNameMap.get(bc);
        const nameLa = masterNames?.nameLa || item.name || '-';
        const nameEn = masterNames?.nameEn || '-';
        const excelImgId = excelImageIdMap.get(bc);
        const docs = Array.isArray(item.doc_nos) ? item.doc_nos.join(', ') : (item.doc_nos || '-');

        const row = sheet1.addRow([
          index + 1,
          excelImgId !== undefined ? '' : 'ບໍ່ມີຮູບ',
          bc,
          nameLa,
          nameEn,
          item.qty,
          item.branch,
          item.owner_branch || '-',
          docs,
          item.countDate,
          item.createdBy,
          item.timestamp
        ]);
        row.height = excelImgId !== undefined ? 56 : 24;
        row.eachCell((cell, colNum) => {
          cell.font = fontPhetsarath;
          cell.alignment = (colNum === 4 || colNum === 5) ? leftAlignment : centerAlignment;
          cell.border = thinBorder;
        });
        row.getCell(3).numFmt = '@';

        if (excelImgId !== undefined) {
          sheet1.addImage(excelImgId, {
            tl: { col: 1.12, row: row.number - 1 + 0.08 },
            ext: { width: 52, height: 52 },
          });
        }
      });

      const footerRow = sheet1.addRow([
        'ລວມທັງໝົດ',
        '',
        '',
        `ຍອດລວມ ${items.length} ລາຍການ`,
        '',
        totalQty,
        '',
        '',
        '',
        '',
        '',
        ''
      ]);
      footerRow.height = 24;
      footerRow.eachCell((cell) => {
        cell.font = { name: 'Phetsarath OT', size: 11, bold: true };
        cell.alignment = centerAlignment;
        cell.border = thinBorder;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      });

      sheet1.columns = [
        { width: 10 }, // #
        { width: 14 }, // Image
        { width: 20 }, // Barcode
        { width: 32 }, // Name LA
        { width: 32 }, // Name EN
        { width: 14 }, // Qty
        { width: 14 }, // Branch
        { width: 18 }, // Owner Branch
        { width: 25 }, // Doc Nos
        { width: 15 }, // Count Date
        { width: 16 }, // Staff
        { width: 15 }  // Time
      ];

      // ─── Sheet 2: Event Logs (if events exist) ─────────────────────
      if (events && events.length > 0) {
        const sheet2 = workbook.addWorksheet('Event Logs');

        sheet2.mergeCells('A1:I1');
        const eventTitleCell = sheet2.getCell('A1');
        eventTitleCell.value = `📝 ບົດລາຍງານເຫດການ & ອຸປະກອນ (Event Logs)`;
        eventTitleCell.font = { name: 'Phetsarath OT', size: 16, bold: true, color: { argb: 'FF581C87' } };
        eventTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

        sheet2.mergeCells('A2:I2');
        const eventInfoCell = sheet2.getCell('A2');
        eventInfoCell.value = `ສາຂາ: ${selectedBranch || 'All'} | ວັນທີ: ${selectedDate} | ລວມເຫດການ: ${events.length} ລາຍການ`;
        eventInfoCell.font = { name: 'Phetsarath OT', size: 11, italic: true, color: { argb: 'FF6B21A8' } };
        eventInfoCell.alignment = { horizontal: 'center', vertical: 'middle' };

        sheet2.addRow([]);

        const eventHeaders = [
          'ລຳດັບ (#)',
          'ຫົວຂໍ້ / ລາຍລະອຽດ (Event Title)',
          'ຈຳນວນ (QTY)',
          'ຮູບພາບປະກອບ (Image)',
          'ສາຂາຫຼັກ (Branch)',
          'ສາຂາເຈົ້າຂອງ (Owner Branch)',
          'ວັນທີ (Date)',
          'ຜູ້ບັນທຶກ (Staff)',
          'ເວລາບັນທຶກ (Time)'
        ];
        const eventHeaderRow = sheet2.addRow(eventHeaders);
        eventHeaderRow.height = 28;
        eventHeaderRow.eachCell((cell) => {
          cell.font = fontHeader;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6B21A8' } };
          cell.alignment = centerAlignment;
          cell.border = thinBorder;
        });

        events.forEach((evt, idx) => {
          const hasImage = Boolean(evt.image_url);
          const row = sheet2.addRow([
            idx + 1,
            evt.title,
            evt.qty || 1,
            hasImage ? '' : 'ບໍ່ມີຮູບ',
            evt.branch,
            evt.owner_branch || '-',
            evt.count_date,
            evt.created_by || 'Staff',
            new Date(evt.created_at).toLocaleTimeString('lo-LA')
          ]);

          row.height = hasImage ? 60 : 24;

          row.eachCell((cell) => {
            cell.font = fontPhetsarath;
            cell.alignment = centerAlignment;
            cell.border = thinBorder;
          });

          // ⚡ EMBED ACTUAL IMAGE INTO EXCEL CELL
          if (hasImage && evt.image_url.startsWith('data:image')) {
            try {
              const base64Data = evt.image_url.split(',')[1];
              const ext = evt.image_url.includes('png') ? 'png' : 'jpeg';
              const imageId = workbook.addImage({
                base64: base64Data,
                extension: ext
              });
              sheet2.addImage(imageId, {
                tl: { col: 3, row: row.number - 1 },
                ext: { width: 55, height: 55 }
              });
            } catch (imgErr) {
              console.error('Failed to embed image into Excel cell:', imgErr);
            }
          }
        });

        sheet2.columns = [
          { width: 10 }, // #
          { width: 35 }, // Title
          { width: 12 }, // Qty
          { width: 22 }, // Image
          { width: 14 }, // Branch
          { width: 18 }, // Owner Branch
          { width: 15 }, // Date
          { width: 16 }, // Staff
          { width: 15 }  // Time
        ];
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      saveAs(blob, `StockCount_${brandPrefix}_${selectedBranch}_${selectedDate}.xlsx`);

      showToast({ type: 'success', title: 'ສົ່ງອອກສຳເລັດ! 📊', message: 'ໄຟລ໌ Excel ຖືກດາວໂຫຼດຮຽບຮ້ອຍແລ້ວ' });
    } catch (err) {
      console.error('[Excel Export Error]', err);
      showToast({ type: 'error', title: 'ເກີດຂໍ້ຜິດພາດ!', message: 'ບໍ່ສາມາດສົ່ງອອກໄຟລ໌ Excel ໄດ້' });
    }
  };

  // ─── BACK-OFFICE: FETCH DATA IN DATE RANGE (UNLIMITED WITH CHUNKING) ─────
  const fetchBackOfficeStock = async () => {
    try {
      setBoLoading(true);
      setBoHasSearched(true);
      setBoCurrentPage(1); // Reset to page 1 on new search
      setBoLoadProgress({ loaded: 0, isChunking: true });

      const currentBrand = selectedBrand || 'joah';
      const CHUNK_SIZE = 1000;
      let allRecords = [];
      let from = 0;
      let hasMore = true;

      while (hasMore) {
        let query = supabase.from('stock_count_lak8').select('*');

        if (boStartDate) {
          query = query.gte('count_date', boStartDate);
        }
        if (boEndDate) {
          query = query.lte('count_date', boEndDate);
        }
        if (boBranch) {
          query = query.eq('branch', boBranch);
        }

        if (currentBrand === 'technohub') {
          query = query.eq('brand', 'technohub');
        } else {
          query = query.or('brand.eq.joah,brand.is.null');
        }

        const { data, error } = await query
          .order('count_date', { ascending: false })
          .order('updated_at', { ascending: false })
          .range(from, from + CHUNK_SIZE - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          allRecords.push(...data);
          setBoLoadProgress({ loaded: allRecords.length, isChunking: true });
          if (data.length < CHUNK_SIZE) {
            hasMore = false;
          } else {
            from += CHUNK_SIZE;
          }
        } else {
          hasMore = false;
        }
      }

      const formatted = allRecords.map(item => ({
        id: item.id,
        barcode: item.barcode,
        name: getProductName(item.barcode) || `ສິນຄ້າບາໂຄດ ${item.barcode}`,
        qty: Number(item.qty) || 0,
        createdBy: item.created_by || 'Unknown',
        branch: item.branch,
        owner_branch: item.owner_branch,
        doc_nos: item.doc_nos,
        ro_reference: item.ro_reference || null,
        countDate: item.count_date,
        timestamp: new Date(item.updated_at || item.created_at).toLocaleTimeString('lo-LA')
      }));

      setBoItems(formatted);
      showToast({
        type: 'success',
        title: 'ໂຫຼດຂໍ້ມູນສຳເລັດ! 📦',
        message: `ດຶງຂໍ້ມູນຄົບທຸກແຖວ (${formatted.length.toLocaleString()} ລາຍການ)`
      });
    } catch (err) {
      console.error('[Backoffice Fetch Error]', err);
      showToast({
        type: 'error',
        title: 'ຂໍ້ຜິດພາດ!',
        message: 'ບໍ່ສາມາດໂຫຼດຂໍ້ມູນຫຼັງບ້ານໄດ້: ' + (err.message || '')
      });
    } finally {
      setBoLoading(false);
      setBoLoadProgress({ loaded: 0, isChunking: false });
    }
  };

  // Do NOT automatically fetch without user clicking filter button!
  // Only reset search state if brand changes while in backoffice
  useEffect(() => {
    if (viewMode === 'backoffice' && boHasSearched) {
      fetchBackOfficeStock();
    }
  }, [selectedBrand]);

  // Extract unique RO references available in current loaded back-office data
  const availableBoRos = useMemo(() => {
    const refs = new Set();
    boItems.forEach(item => {
      if (item.ro_reference && item.ro_reference.trim() !== '') {
        refs.add(item.ro_reference.trim());
      }
    });
    return Array.from(refs);
  }, [boItems]);

  // Back-office derived items based on RO filter and search term
  const filteredBoItems = useMemo(() => {
    let result = boItems;

    // Apply RO / SO Reference filter
    if (boRoFilter !== 'ALL') {
      if (boRoFilter === 'NONE') {
        result = result.filter(item => !item.ro_reference || item.ro_reference.trim() === '');
      } else {
        result = result.filter(item => item.ro_reference && item.ro_reference.toLowerCase().trim() === boRoFilter.toLowerCase().trim());
      }
    }

    if (!boSearchTerm.trim()) return result;
    const term = boSearchTerm.toLowerCase();
    return result.filter(item =>
      item.barcode?.toLowerCase().includes(term) ||
      item.name?.toLowerCase().includes(term) ||
      item.branch?.toLowerCase().includes(term) ||
      item.owner_branch?.toLowerCase().includes(term) ||
      item.createdBy?.toLowerCase().includes(term) ||
      item.ro_reference?.toLowerCase().includes(term) ||
      (Array.isArray(item.doc_nos) && item.doc_nos.some(d => d.toLowerCase().includes(term)))
    );
  }, [boItems, boRoFilter, boSearchTerm]);

  // Back-office summary stats
  const boStats = useMemo(() => {
    const totalQty = filteredBoItems.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
    const uniqueBarcodes = new Set(filteredBoItems.map(i => i.barcode)).size;
    const uniqueBranches = new Set(filteredBoItems.map(i => i.branch)).size;
    return {
      totalItems: filteredBoItems.length,
      totalQty,
      uniqueBarcodes,
      uniqueBranches
    };
  }, [filteredBoItems]);

  // Back-office pagination calculations (50 items per page)
  const boTotalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredBoItems.length / boPageSize));
  }, [filteredBoItems.length, boPageSize]);

  const paginatedBoItems = useMemo(() => {
    const start = (boCurrentPage - 1) * boPageSize;
    return filteredBoItems.slice(start, start + boPageSize);
  }, [filteredBoItems, boCurrentPage, boPageSize]);

  // ─── BACK-OFFICE EXCEL EXPORT (RANGE) ─────────────────────────────
  const handleExportBackOfficeExcel = async () => {
    if (filteredBoItems.length === 0) {
      alert('ບໍ່ມີຂໍ້ມູນສຳລັບການສົ່ງອອກ (No data to export)');
      return;
    }
    try {
      setBoExporting(true);
      setBoExportStatus('ກຳລັງດຶງຊື່ສິນຄ້າ (LA/EN) ຈາກ Master Data...');

      const allBarcodes = filteredBoItems.map(i => i.barcode);
      const masterNameMap = await fetchMasterNamesForExport(allBarcodes);

      setBoExportStatus('ກຳລັງໂຫຼດຮູບສິນຄ້າ...');
      const productImgMap = await fetchProductImagesBatch(allBarcodes, (done, total) => {
        setBoExportStatus(`ກຳລັງໂຫຼດຮູບ ${done}/${total}...`);
      });

      setBoExportStatus('ກຳລັງສ້າງໄຟລ໌ Excel...');

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Joah Warehouse Validator - Back Office';
      workbook.created = new Date();

      const fontPhetsarath = { name: 'Phetsarath OT', size: 11 };
      const fontHeader = { name: 'Phetsarath OT', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FF000000' } },
        left: { style: 'thin', color: { argb: 'FF000000' } },
        bottom: { style: 'thin', color: { argb: 'FF000000' } },
        right: { style: 'thin', color: { argb: 'FF000000' } }
      };
      const headerFill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E40AF' } // Blue 800
      };
      const centerAlignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      const leftAlignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      // Register unique product images once in workbook
      const excelImageIdMap = new Map();
      productImgMap.forEach((base64, bc) => {
        try {
          const imgId = workbook.addImage({ base64, extension: 'jpeg' });
          excelImageIdMap.set(bc, imgId);
        } catch (e) {
          console.warn('Skip invalid image for barcode:', bc, e);
        }
      });

      const sheet1 = workbook.addWorksheet('Stock Report Back-Office');
      const brandName = selectedBrand === 'technohub' ? 'Techno Hub' : 'JOAH';
      const brandPrefix = selectedBrand === 'technohub' ? 'TechnoHub' : 'JOAH';

      sheet1.mergeCells('A1:L1');
      const titleCell = sheet1.getCell('A1');
      titleCell.value = `🏢 ບົດລາຍງານການນັບສະຕັອກສຳລັບພະນັກງານຫຼັງບ້ານ ${brandName}`;
      titleCell.font = { name: 'Phetsarath OT', size: 16, bold: true, color: { argb: 'FF0F172A' } };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

      sheet1.mergeCells('A2:L2');
      const infoCell = sheet1.getCell('A2');
      infoCell.value = `ຊ່ວງວັນທີ: ${boStartDate || 'ເລີ່ມຕົ້ນ'} ຫາ ${boEndDate || 'ປະຈຸບັນ'} | ສາຂາ: ${boBranch || 'ທຸກສາຂາ'} | ລວມ: ${filteredBoItems.length} ລາຍການ (${boStats.totalQty} QTY)`;
      infoCell.font = { name: 'Phetsarath OT', size: 11, italic: true, color: { argb: 'FF475569' } };
      infoCell.alignment = { horizontal: 'center', vertical: 'middle' };

      sheet1.addRow([]); // Row 3 Blank

      const headers = [
        'ລຳດັບ (#)',
        'ຮູບພາບ (Image)',
        'ເລກບາໂຄດ (Barcode)',
        'ຊື່ສິນຄ້າ ພາສາລາວ (Name LA)',
        'ຊື່ສິນຄ້າ ພາສາອັງກິດ (Name EN)',
        'ຈຳນວນ (QTY)',
        'ສາຂາຫຼັກ (Branch)',
        'ສາຂາເຈົ້າຂອງ (Owner Branch)',
        'ເລກທີບິນ (Doc Nos)',
        'ວັນທີນັບ (Count Date)',
        'ຜູ້ບັນທຶກ (Staff)',
        'ເວລາ (Time)'
      ];
      const headerRow = sheet1.addRow(headers);
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = fontHeader;
        cell.fill = headerFill;
        cell.alignment = centerAlignment;
        cell.border = thinBorder;
      });

      filteredBoItems.forEach((item, index) => {
        const bc = String(item.barcode || '').trim();
        const masterNames = masterNameMap.get(bc);
        const nameLa = masterNames?.nameLa || item.name || '-';
        const nameEn = masterNames?.nameEn || '-';
        const excelImgId = excelImageIdMap.get(bc);
        const docs = Array.isArray(item.doc_nos) ? item.doc_nos.join(', ') : (item.doc_nos || '-');

        const row = sheet1.addRow([
          index + 1,
          excelImgId !== undefined ? '' : 'ບໍ່ມີຮູບ',
          bc,
          nameLa,
          nameEn,
          item.qty,
          item.branch,
          item.owner_branch || '-',
          docs,
          item.countDate,
          item.createdBy,
          item.timestamp
        ]);
        row.height = excelImgId !== undefined ? 56 : 24;
        row.eachCell((cell, colNum) => {
          cell.font = fontPhetsarath;
          cell.alignment = (colNum === 4 || colNum === 5) ? leftAlignment : centerAlignment;
          cell.border = thinBorder;
        });
        row.getCell(3).numFmt = '@';

        if (excelImgId !== undefined) {
          sheet1.addImage(excelImgId, {
            tl: { col: 1.12, row: row.number - 1 + 0.08 },
            ext: { width: 52, height: 52 },
          });
        }
      });

      const footerRow = sheet1.addRow([
        'ລວມທັງໝົດ',
        '',
        '',
        `ຍອດລວມ ${filteredBoItems.length} ລາຍການ`,
        '',
        boStats.totalQty,
        '',
        '',
        '',
        '',
        '',
        ''
      ]);
      footerRow.height = 26;
      footerRow.eachCell((cell) => {
        cell.font = { name: 'Phetsarath OT', size: 11, bold: true };
        cell.alignment = centerAlignment;
        cell.border = thinBorder;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      });

      sheet1.columns = [
        { width: 10 }, // #
        { width: 14 }, // Image
        { width: 20 }, // Barcode
        { width: 32 }, // Name LA
        { width: 32 }, // Name EN
        { width: 14 }, // Qty
        { width: 14 }, // Branch
        { width: 18 }, // Owner Branch
        { width: 25 }, // Doc Nos
        { width: 15 }, // Count Date
        { width: 16 }, // Staff
        { width: 15 }  // Time
      ];

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      saveAs(blob, `BackOffice_StockCount_${brandPrefix}_${boStartDate}_to_${boEndDate}.xlsx`);

      showToast({ type: 'success', title: 'ສົ່ງອອກສຳເລັດ! 📊', message: `ໄຟລ໌ Excel ພ້ອມຊື່ (LA/EN) ແລະ ຮູບພາບ (${excelImageIdMap.size} ຮູບ) ຖືກດາວໂຫຼດແລ້ວ` });
    } catch (err) {
      console.error('[BO Excel Export Error]', err);
      showToast({ type: 'error', title: 'ເກີດຂໍ້ຜິດພາດ!', message: 'ບໍ່ສາມາດສົ່ງອອກໄຟລ໌ Excel ໄດ້' });
    } finally {
      setBoExporting(false);
      setBoExportStatus('');
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
        if (data.length > 0) {
          const headers = data[0];
          setExcelHeaders(headers);
          setExcelData(data.slice(1));
          setColumnMapping({
            barcode: headers.find(h => /barcode|code/i.test(h)) || '',
            qty: headers.find(h => /qty|quantity|จำนวน/i.test(h)) || ''
          });
          setShowImportModal(true);
        }
      } catch (err) { alert('Error reading file'); }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const handleImportData = async () => {
    if (!columnMapping.barcode || !columnMapping.qty) return;
    setIsImporting(true);
    const bIdx = excelHeaders.indexOf(columnMapping.barcode);
    const qIdx = excelHeaders.indexOf(columnMapping.qty);
    const empId = currentUser?.employee_id || currentUser?.name || 'Staff';
    setImportProgress({ current: 0, total: excelData.length });

    for (let i = 0; i < excelData.length; i++) {
      const row = excelData[i];
      const bc = String(row[bIdx] || '').trim();
      const q = Number(row[qIdx]) || 0;
      if (bc && q > 0) {
        await supabase.rpc('increment_stock_lak8_v2', {
          target_barcode: bc,
          amount: q,
          user_id: empId,
          target_branch: selectedBranch,
          target_date: selectedDate,
          p_owner_branch: selectedBranch === 'LAK8' ? lak8OwnerBranch : null,
          p_doc_nos: selectedBranch === 'LAK8' && docNos.length > 0 ? docNos : null
        });
      }
      setImportProgress(p => ({ ...p, current: i + 1 }));
    }
    setIsImporting(false);
    setShowImportModal(false);
    fetchLak8Stock();
    showToast({ type: 'success', title: 'ນຳເຂົ້າສຳເລັດ', message: `ນຳເຂົ້າຂໍ້ມູນຮຽບຮ້ອຍແລ້ວ` });
  };

  // ─── Brand Selector (shown before setup modal if brand not yet chosen) ────
  if (!selectedBrand) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 relative overflow-hidden font-joah">
        {/* Animated background circles */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-1/4 -left-20 w-96 h-96 rounded-full bg-indigo-600/10 blur-3xl animate-pulse" />
          <div className="absolute bottom-1/4 -right-20 w-96 h-96 rounded-full bg-amber-500/10 blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
        </div>

        {/* Back button */}
        <button
          onClick={onBack}
          className="absolute top-5 left-5 flex items-center gap-2 text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft size={20} />
          <span className="text-sm font-semibold">ກັບຄືນ</span>
        </button>

        {/* Header */}
        <div className="relative z-10 text-center mb-10">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 border border-white/20 text-slate-300 text-xs font-bold tracking-widest uppercase mb-4">
            <Package size={14} />
            ນັບສິນຄ້າ Stock Count
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-white mb-2">ເລືອກປະເພດສິນຄ້າ</h1>
          <p className="text-slate-400 text-base">ທ່ານຕ້ອງການນັບສິນຄ້າຂອງໃຜ?</p>
        </div>

        {/* Brand Cards */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-6 w-full max-w-2xl">

          {/* Joah Card */}
          <button
            onClick={() => {
              localStorage.setItem('lak8_brand', 'joah');
              setSelectedBrand('joah');
            }}
            className="group relative flex flex-col items-center justify-center gap-5 p-8 rounded-3xl bg-white/5 border-2 border-white/10 hover:border-orange-400/60 hover:bg-orange-500/10 transition-all duration-300 hover:scale-[1.03] hover:shadow-2xl hover:shadow-orange-500/20 cursor-pointer"
          >
            <div className="w-28 h-28 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 group-hover:border-orange-400/50 transition-all duration-300">
              <img src={joahLogo} alt="Joah" className="w-full h-full object-cover" />
            </div>
            <div className="text-center">
              <p className="text-white text-xl font-black tracking-wide">JOAH</p>
              <p className="text-slate-400 text-sm mt-1">Joy of a Home</p>
            </div>
            <div className="absolute bottom-4 right-4 w-8 h-8 rounded-full bg-orange-500/20 border border-orange-400/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <ArrowLeft size={14} className="text-orange-400 rotate-180" />
            </div>
          </button>

          {/* TechnoHub Card */}
          <button
            onClick={() => {
              localStorage.setItem('lak8_brand', 'technohub');
              setSelectedBrand('technohub');
            }}
            className="group relative flex flex-col items-center justify-center gap-5 p-8 rounded-3xl bg-white/5 border-2 border-white/10 hover:border-blue-400/60 hover:bg-blue-500/10 transition-all duration-300 hover:scale-[1.03] hover:shadow-2xl hover:shadow-blue-500/20 cursor-pointer"
          >
            <div className="w-28 h-28 rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 group-hover:border-blue-400/50 transition-all duration-300 bg-white flex items-center justify-center p-2">
              <img src={technoHubLogo} alt="TechnoHub" className="w-full h-full object-contain" />
            </div>
            <div className="text-center">
              <p className="text-white text-xl font-black tracking-wide">TECHNOHUB</p>
              <p className="text-slate-400 text-sm mt-1">Technology Products</p>
            </div>
            <div className="absolute bottom-4 right-4 w-8 h-8 rounded-full bg-blue-500/20 border border-blue-400/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <ArrowLeft size={14} className="text-blue-400 rotate-180" />
            </div>
          </button>
        </div>

        <p className="relative z-10 mt-8 text-slate-600 text-xs">Stock Count System · Lak 8 Warehouse</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 font-joah text-slate-900 pb-20">
      {/* SETUP MODAL (FIRST ENTRY) */}
      {showSetupModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 border border-slate-100">
            {/* Top Brand Banner Header */}
            <div className={`py-3 px-6 flex items-center justify-between border-b ${selectedBrand === 'technohub'
              ? 'bg-gradient-to-r from-sky-600 to-blue-700 text-white'
              : 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white'
              }`}>
              <div className="flex items-center gap-2">
                <img
                  src={selectedBrand === 'technohub' ? technoHubLogo : joahLogo}
                  alt={selectedBrand}
                  className={`w-6 h-6 rounded-md object-contain ${selectedBrand === 'technohub' ? 'bg-white p-0.5' : ''}`}
                />
                <span className="text-xs font-black uppercase tracking-widest">
                  {selectedBrand === 'technohub' ? 'TECHNOHUB TEMPLATE' : 'JOAH TEMPLATE'}
                </span>
              </div>
              <button
                onClick={() => {
                  localStorage.removeItem('lak8_brand');
                  setSelectedBrand(null);
                }}
                className="text-xs font-bold text-white/80 hover:text-white underline underline-offset-2 cursor-pointer flex items-center gap-1"
              >
                ← ຍ້ອນກັບ
              </button>
            </div>

            <div className="p-8 space-y-6">
              <div className="text-center space-y-2">
                <div className={`w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-4 border shadow-sm ${selectedBrand === 'technohub'
                  ? 'bg-sky-50 border-sky-100 text-sky-600'
                  : 'bg-indigo-50 border-indigo-100 text-indigo-600'
                  }`}>
                  {selectedBrand === 'technohub' ? (
                    <img src={technoHubLogo} alt="TechnoHub" className="w-14 h-14 object-contain" />
                  ) : (
                    <Building2 size={40} />
                  )}
                </div>
                <h2 className="text-2xl font-black text-slate-800">
                  {selectedBrand === 'technohub' ? 'ເລີ່ມຕົ້ນນັບສິນຄ້າ TechnoHub' : 'ເລີ່ມຕົ້ນການນັບສິນຄ້າ Joah'}
                </h2>
                <p className="text-slate-500 font-medium text-sm">ກະລຸນາເລືອກສາຂາ ແລະ ວັນທີທີ່ທ່ານຈະນັບ</p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-slate-400 mb-1.5 block">ສາຂາ (Branch)</label>
                  <div className="grid grid-cols-3 gap-2">
                    {branches.map(b => (
                      <button
                        key={b}
                        onClick={() => setSelectedBranch(b)}
                        className={`py-3 px-2 rounded-xl font-bold text-xs sm:text-sm border-2 transition-all truncate ${selectedBranch === b
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 hover:border-slate-300 text-slate-600'}`}
                      >
                        {b === 'JmartDD' ? 'ດົງໂດກ' : b}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedBranch === 'LAK8' && (
                  <div className="bg-indigo-50 p-4 rounded-2xl border border-indigo-100 space-y-4 animate-in fade-in slide-in-from-top-4">
                    <div>
                      <label className="text-xs font-black uppercase tracking-wider text-indigo-400 mb-1.5 block">
                        ສາຂາເຈົ້າຂອງສິນຄ້າ (Owner Branch)
                      </label>
                      <div className="grid grid-cols-3 sm:grid-cols-7 gap-1.5">
                        {['VX', 'SVL', 'TLL', 'PTX', 'PSN', 'SV', 'ຫົວຂົວ'].map(b => (
                          <button
                            key={b}
                            onClick={() => setLak8OwnerBranch(b)}
                            className={`py-2 rounded-lg font-bold text-xs border transition-all ${lak8OwnerBranch === b
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-indigo-200 bg-white hover:border-indigo-300 text-indigo-600'}`}
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <label className="text-xs font-black uppercase tracking-wider text-indigo-400">
                          ມີເລກບິນ (Doc No) ບໍ່?
                        </label>
                        <button
                          onClick={() => {
                            setHasDocNo(!hasDocNo);
                            if (!hasDocNo && docNos.length === 0) setDocNos(['']);
                          }}
                          className={`w-10 h-5 rounded-full relative transition-colors ${hasDocNo ? 'bg-emerald-500' : 'bg-slate-300'}`}
                        >
                          <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform ${hasDocNo ? 'translate-x-5' : ''}`}></span>
                        </button>
                      </div>

                      {hasDocNo && (
                        <div className="space-y-2 mt-2">
                          {docNos.map((doc, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={doc}
                                onChange={(e) => {
                                  const newDocs = [...docNos];
                                  newDocs[idx] = e.target.value;
                                  setDocNos(newDocs);
                                }}
                                placeholder={`Doc No. ${idx + 1}`}
                                className="flex-1 px-3 py-2 border border-indigo-200 rounded-lg text-sm font-bold focus:border-indigo-500 outline-none"
                              />
                              <button
                                onClick={() => {
                                  if (docNos.length > 1) {
                                    setDocNos(docNos.filter((_, i) => i !== idx));
                                  }
                                }}
                                className="p-2 text-rose-400 hover:bg-rose-50 rounded-lg"
                              >
                                <X size={16} />
                              </button>
                            </div>
                          ))}
                          {docNos.length < 20 && (
                            <button
                              onClick={() => setDocNos([...docNos, ''])}
                              className="w-full py-2 border border-dashed border-indigo-300 text-indigo-600 font-bold rounded-lg hover:bg-indigo-100 text-sm flex items-center justify-center gap-1"
                            >
                              <Plus size={16} /> ເພີ່ມບິນ (ສູງສຸດ 20)
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-black uppercase tracking-wider text-slate-400 mb-1.5 block">ວັນທີ (Date)</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-3 text-slate-400" size={20} />
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-full pl-11 pr-4 py-3 border-2 border-slate-200 rounded-xl font-bold focus:border-indigo-500 outline-none"
                    />
                  </div>
                </div>

                {/* RO / SO Reference Selector (Linked from DC to Store Receive Check) */}
                {selectedBranch && selectedDate && (
                  <div className="animate-in fade-in slide-in-from-top-2 duration-200 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <FileText size={14} className="text-indigo-600" />
                        <span>RO / SO Reference</span>
                        {availableRos.length > 0 && (
                          <span className="text-indigo-600 font-bold bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded text-[10px]">
                            {availableRos.length} ພົບໃນລະບົບ
                          </span>
                        )}
                      </label>
                      {isLoadingRos && (
                        <span className="text-[11px] font-bold text-indigo-500 flex items-center gap-1">
                          <Loader size={12} className="animate-spin" /> ກຳລັງກວດສອບ...
                        </span>
                      )}
                    </div>

                    {availableRos.length > 0 ? (
                      <div className="relative">
                        <select
                          value={selectedRoRef}
                          onChange={(e) => setSelectedRoRef(e.target.value)}
                          className="w-full px-3.5 py-3 border-2 border-indigo-200 bg-indigo-50/50 rounded-xl font-bold text-slate-700 focus:border-indigo-500 focus:bg-white outline-none transition-all cursor-pointer text-sm shadow-sm"
                        >
                          {availableRos.map(ro => {
                            const refName = ro.full_reference || ro.ro_number || ro.so_number || `RO-${ro.id}`;
                            const itemsCount = ro.total_items ? `${ro.total_items} ລາຍການ` : '';
                            const qtyCount = ro.total_ro_qty ? `${Number(ro.total_ro_qty).toLocaleString()} pcs` : '';
                            const meta = [itemsCount, qtyCount].filter(Boolean).join(', ');
                            return (
                              <option key={ro.id || refName} value={refName}>
                                📄 {refName} {meta ? `(${meta})` : ''}
                              </option>
                            );
                          })}
                          <option value="NONE">⚙️ ນັບທົ່ວໄປ (ບໍ່ລະບຸ RO)</option>
                        </select>
                      </div>
                    ) : (
                      !isLoadingRos && (
                        <div className="p-2.5 bg-slate-50 border border-dashed border-slate-200 rounded-xl flex items-center justify-between text-xs text-slate-500">
                          <span className="flex items-center gap-1.5">
                            <AlertCircle size={14} className="text-slate-400" />
                            ບໍ່ພົບ RO ສຳລັບສາຂາ ແລະ ວັນທີນີ້
                          </span>
                          <span className="font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md text-[11px]">
                            ນັບທົ່ວໄປ
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              <button
                onClick={handleConfirmSetup}
                disabled={!selectedBranch || !selectedDate || (selectedBranch === 'LAK8' && !lak8OwnerBranch)}
                className={`w-full text-white py-4 rounded-2xl font-black text-lg shadow-xl disabled:opacity-50 transition-all active:scale-95 cursor-pointer ${selectedBrand === 'technohub'
                  ? 'bg-sky-600 hover:bg-sky-700 shadow-sky-200'
                  : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200'
                  }`}
              >
                ຢືນຢັນການເລີ່ມຕົ້ນ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING TOAST */}
      {toast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999] w-[90%] max-w-md animate-in fade-in slide-in-from-top-4 duration-300">
          <div className={`rounded-2xl p-4 shadow-2xl border-2 flex items-start gap-4 backdrop-blur-md ${toast.type === 'success' ? 'bg-emerald-500/90 border-emerald-400 text-white' :
            toast.type === 'error' ? 'bg-red-500/90 border-red-400 text-white' :
              'bg-blue-500/90 border-blue-400 text-white'
            }`}>
            <div className="bg-white/20 p-2 rounded-xl shrink-0">
              {toast.type === 'success' ? <CheckCircle2 size={24} /> :
                toast.type === 'error' ? <AlertCircle size={24} /> :
                  <Sparkles size={24} />}
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-black text-base leading-tight">{toast.title}</h3>
              <p className="text-sm font-medium opacity-90 mt-0.5">{toast.message}</p>
            </div>
            <button onClick={() => setToast(null)} className="p-1 hover:bg-white/20 rounded-lg text-white/80 shrink-0">
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* IMPORT MODAL */}
      {showImportModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-xl overflow-hidden">
            <div className="p-4 border-b flex justify-between items-center bg-slate-50">
              <h3 className="font-bold">Import Excel</h3>
              <button onClick={() => !isImporting && setShowImportModal(false)}><X size={20} /></button>
            </div>
            <div className="p-4 space-y-4">
              <div className="bg-indigo-50 p-3 rounded-lg border border-indigo-100 mb-2">
                <p className="text-xs font-bold text-indigo-700">ກຳລັງນຳເຂົ້າສູ່:</p>
                <p className="text-sm font-black text-indigo-900">{selectedBranch} | {selectedDate}</p>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500">Barcode Column</label>
                <select className="w-full border rounded-lg p-2 text-sm" value={columnMapping.barcode} onChange={e => setColumnMapping(p => ({ ...p, barcode: e.target.value }))}>
                  <option value="">Select...</option>
                  {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-500">Qty Column</label>
                <select className="w-full border rounded-lg p-2 text-sm" value={columnMapping.qty} onChange={e => setColumnMapping(p => ({ ...p, qty: e.target.value }))}>
                  <option value="">Select...</option>
                  {excelHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              {isImporting && (
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div className="bg-blue-600 h-full" style={{ width: `${(importProgress.current / importProgress.total) * 100}%` }} />
                </div>
              )}
              <button disabled={isImporting || !columnMapping.barcode || !columnMapping.qty} onClick={handleImportData} className="w-full bg-blue-600 text-white py-2 rounded-lg font-bold disabled:opacity-50">
                {isImporting ? 'Importing...' : 'Start Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HEADER */}
      <header className={`sticky top-0 z-30 text-white shadow-lg transition-all duration-300 ${selectedBrand === 'technohub'
        ? 'bg-gradient-to-r from-slate-900 via-sky-900 to-blue-950 border-b border-sky-500/30'
        : 'bg-gradient-to-r from-slate-800 via-blue-800 to-slate-700 border-b border-blue-600/30'
        }`}>
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {onBack && (
              <button onClick={onBack} className="p-2 bg-white/20 hover:bg-white/30 rounded-xl transition-all active:scale-95 cursor-pointer">
                <ArrowLeft size={20} />
              </button>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black tracking-tight">📦DC TO STORE DELIVERY CHECK</h1>
                {/* Brand badge with switch button */}
                <button
                  onClick={() => {
                    localStorage.removeItem('lak8_brand');
                    setSelectedBrand(null);
                  }}
                  className="flex items-center gap-1.5 px-2 py-1 bg-white/20 hover:bg-white/30 rounded-lg border border-white/30 transition-all cursor-pointer"
                  title="ຍ້ອນກັບ"
                >
                  {selectedBrand === 'joah' ? (
                    <img src={joahLogo} alt="Joah" className="w-5 h-5 rounded object-cover" />
                  ) : (
                    <img src={technoHubLogo} alt="TechnoHub" className="w-5 h-5 rounded bg-white object-contain p-0.5" />
                  )}
                  <span className="text-[10px] font-bold uppercase">{selectedBrand === 'joah' ? 'Joah' : 'TechnoHub'}</span>
                  <X size={10} className="opacity-60" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="bg-white/20 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border border-white/20">
                  {selectedBranch || '...'}
                </span>
                <span className="text-[10px] text-white/80 font-medium">
                  {selectedDate || '...'}
                </span>
                {selectedRoRef && selectedRoRef !== 'NONE' && (
                  <span className="bg-sky-400/30 text-sky-100 px-2 py-0.5 rounded-md text-[10px] font-bold border border-sky-300/40 flex items-center gap-1 shadow-sm">
                    <FileText size={10} /> RO: {selectedRoRef}
                  </span>
                )}

                {/* Status Toggle Button */}
                <button
                  onClick={toggleSessionStatus}
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-black flex items-center gap-1 transition-all shadow-sm cursor-pointer ${sessionStatus === 'completed'
                    ? 'bg-emerald-400 text-emerald-950 border border-emerald-300'
                    : 'bg-amber-400 text-amber-950 border border-amber-300'
                    }`}
                  title="ກົດເພື່ອປ່ຽນສະຖານະ"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${sessionStatus === 'completed' ? 'bg-emerald-950' : 'bg-amber-950 animate-ping'}`}></span>
                  {sessionStatus === 'completed' ? 'ນັບສຳເລັດແລ້ວ' : 'ກຳລັງນັບ...'}
                </button>

                {/* Session Details Button */}
                <button
                  onClick={() => setShowDetailModal(true)}
                  className="bg-white/20 hover:bg-white/30 text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer border border-white/20"
                  title="ເບິ່ງລາຍລະອຽດ"
                >
                  ℹ️ ລາຍລະອຽດ
                </button>

                {/* Event Modal Button */}
                <button
                  onClick={() => setShowEventModal(true)}
                  className="bg-white/20 hover:bg-white/30 text-white px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 transition-all cursor-pointer border border-white/20"
                  title="ບັນທຶກເຫດການ"
                >
                  📝 ເຫດການ {events.length > 0 && <span className="bg-purple-300 text-purple-950 px-1 rounded-full text-[9px] font-black">{events.length}</span>}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 🏢 Button for Back-Office Staff (ສຳລັບພະນັກງານຫຼັງບ້ານ) */}
            <button
              onClick={() => {
                if (viewMode === 'backoffice') {
                  setViewMode('counter');
                } else {
                  setViewMode('backoffice');
                }
              }}
              className={`px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition-all shadow-md cursor-pointer border ${viewMode === 'backoffice'
                ? 'bg-amber-400 hover:bg-amber-300 text-amber-950 border-amber-300 ring-2 ring-amber-300/50'
                : 'bg-white/20 hover:bg-white/30 text-white border-white/30 active:scale-95'
                }`}
              title="ສຳລັບພະນັກງານຫຼັງບ້ານ"
            >
              <Building2 size={16} className={viewMode === 'backoffice' ? 'text-amber-950' : 'text-amber-300'} />
              <span className="hidden sm:inline">ສຳລັບພະນັກງານຫຼັງບ້ານ</span>
              <span className="sm:hidden">ຫຼັງບ້ານ</span>
            </button>

            <button onClick={handleLogoutSession} className="p-2 bg-red-500/30 hover:bg-red-500/50 rounded-lg transition-colors cursor-pointer" title="ປ່ຽນສາຂາ (Change Branch)">
              <LogOut size={18} />
            </button>

            <div className="bg-white/20 backdrop-blur-md px-3 py-2 rounded-xl flex items-center gap-2 border border-white/30 hidden sm:flex">
              <Package size={18} className="text-yellow-200" />
              <span className="text-sm font-black font-mono">ລວມ {viewMode === 'backoffice' ? boStats.totalQty : totalQtySum}</span>
            </div>
          </div>
        </div>
      </header>

      {/* GM FILTER BAR */}
      {isFilterMode && (
        <div className="bg-yellow-50 border-b border-yellow-200 p-3 animate-in slide-in-from-top duration-300">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-yellow-700 uppercase">GM Filter:</span>
              <select
                value={filterBranch}
                onChange={(e) => setFilterBranch(e.target.value)}
                className="bg-white border-2 border-yellow-200 rounded-lg px-2 py-1 text-sm font-bold outline-none focus:border-yellow-400"
              >
                <option value="">ທຸກສາຂາ</option>
                {branches.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="bg-white border-2 border-yellow-200 rounded-lg px-2 py-1 text-sm font-bold outline-none focus:border-yellow-400"
              />
            </div>
            <div className="ml-auto text-xs font-bold text-yellow-800">
              ກຳລັງເບິ່ງຂໍ້ມູນຂອງ: {filterBranch || 'ທຸກສາຂາ'} | {filterDate}
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          BACK-OFFICE VIEW (ສຳລັບພະນັກງານຫຼັງບ້ານ)
          ───────────────────────────────────────────────────────────── */}
      {viewMode === 'backoffice' ? (
        <div
          className="min-h-screen relative animate-in fade-in duration-300"
          style={{
            backgroundImage: `url(${gardenBg})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center top',
            backgroundAttachment: 'fixed',
          }}
        >
          {/* Very light overlay to keep readability on white-blue BG */}
          <div className="absolute inset-0 bg-white/30 pointer-events-none z-0" />
          <div className="relative z-10 max-w-[1760px] mx-auto px-6 xl:px-10 py-6 space-y-5">
            {/* TOP BANNER / NAVIGATION — Light Blue-White Theme */}
            <div className="bg-white/80 backdrop-blur-xl rounded-3xl p-6 xl:p-8 shadow-xl border border-blue-100 relative overflow-hidden">
              {/* Subtle blue gradient decoration top-right */}
              <div className="absolute right-0 top-0 w-[500px] h-[300px] bg-gradient-to-bl from-blue-100/80 via-sky-50/60 to-transparent rounded-full blur-2xl pointer-events-none -mr-20 -mt-20"></div>
              <div className="absolute left-0 bottom-0 w-[300px] h-[200px] bg-gradient-to-tr from-indigo-50/60 to-transparent rounded-full blur-2xl pointer-events-none -ml-10 -mb-10"></div>

              <div className="relative z-10 flex flex-row items-center justify-between gap-6">
                <div className="space-y-2 flex-1">
                  <div className="flex items-center gap-3">
                    <span className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                      <Shield size={14} /> ລະບົບຫຼັງບ້ານ
                    </span>
                    <span className="text-sm text-slate-500 font-bold">
                      {selectedBrand === 'technohub' ? 'Techno Hub' : 'JOAH'} Back-Office System
                    </span>
                  </div>
                  <h2 className="text-3xl xl:text-4xl font-black tracking-tight text-slate-800 flex items-center gap-2">
                    🏢 ລະບົບກວດສອບ & ລາຍງານສຳລັບພະນັກງານຫຼັງບ້ານ
                  </h2>
                  <p className="text-slate-500 text-sm font-medium">
                    ຄົ້ນຫາ, ກວດກາຂໍ້ມູນການນັບສະຕັອກຕາມຊ່ວງວັນທີ (From - To), ສົ່ງອອກ Excel ແລະ ຈັດການຂໍ້ມູນ
                  </p>
                </div>

                <button
                  onClick={() => setViewMode('counter')}
                  className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-black flex items-center gap-2 border border-slate-200 transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm"
                >
                  <ArrowLeft size={18} />
                  <span>ກັບໄປໜ້າສະແກນນັບ</span>
                </button>
              </div>

              {/* QUICK STATS CARDS — White Cards with colored left-border accents */}
              <div className="grid grid-cols-4 gap-4 mt-6 pt-6 border-t border-slate-100">
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition-shadow space-y-1 border-l-4 border-l-amber-400">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wide">ລວມຈຳນວນທີ່ນັບໄດ້ (Total QTY)</div>
                  <div className="text-3xl font-black text-amber-500 font-mono">
                    {boStats.totalQty.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition-shadow space-y-1 border-l-4 border-l-emerald-400">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wide">ຈຳນວນລາຍການ (Rows)</div>
                  <div className="text-3xl font-black text-emerald-600 font-mono">
                    {boStats.totalItems.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition-shadow space-y-1 border-l-4 border-l-sky-400">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wide">ບາໂຄດບໍ່ຊ້ຳ (Unique Barcodes)</div>
                  <div className="text-3xl font-black text-sky-600 font-mono">
                    {boStats.uniqueBarcodes.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm hover:shadow-md transition-shadow space-y-1 border-l-4 border-l-indigo-400">
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wide">ສາຂາທີ່ມີຂໍ້ມູນ (Branches)</div>
                  <div className="text-3xl font-black text-indigo-600">
                    <span className="font-mono">{boStats.uniqueBranches}</span> <span className="text-xl">ສາຂາ</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="bg-white/90 backdrop-blur-xl rounded-3xl p-5 xl:p-6 shadow-lg border border-blue-50 space-y-4">
              {/* FILTER ROW + ACTION BUTTONS - all in 1 horizontal row for 1080p */}
              <div className="flex flex-row items-center justify-between gap-4">
                {/* LEFT: DATE RANGE & BRANCH FILTERS */}
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200">
                    <div className="flex items-center gap-1.5 px-2 text-slate-600">
                      <Calendar size={16} className="text-indigo-600" />
                      <span className="text-sm font-black text-slate-700">ວັນທີ:</span>
                    </div>
                    <input
                      type="date"
                      value={boStartDate}
                      onChange={(e) => setBoStartDate(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 transition-all cursor-pointer"
                      title="ວັນທີເລີ່ມຕົ້ນ (Start Date)"
                    />
                    <span className="text-sm font-bold text-slate-400 px-1">→</span>
                    <input
                      type="date"
                      value={boEndDate}
                      onChange={(e) => setBoEndDate(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 transition-all cursor-pointer"
                      title="ວັນທີສິ້ນສຸດ (End Date)"
                    />
                  </div>

                  <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200">
                    <Building2 size={16} className="text-indigo-600 ml-2" />
                    <select
                      value={boBranch}
                      onChange={(e) => setBoBranch(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 transition-all cursor-pointer min-w-[180px]"
                    >
                      <option value="">🏢 ທຸກສາຂາ (All Branches)</option>
                      {branches.map(b => (
                        <option key={b} value={b}>ສາຂາ {b}</option>
                      ))}
                    </select>
                  </div>

                  {/* 📄 RO / SO REFERENCE FILTER */}
                  <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200">
                    <FileText size={16} className="text-indigo-600 ml-2" />
                    <select
                      value={boRoFilter}
                      onChange={(e) => setBoRoFilter(e.target.value)}
                      className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 transition-all cursor-pointer min-w-[210px]"
                    >
                      <option value="ALL">📄 ທຸກ RO / SO Reference</option>
                      <option value="NONE">⚙️ ນັບທົ່ວໄປ (ບໍ່ມີ RO)</option>
                      {availableBoRos.map(ref => (
                        <option key={ref} value={ref}>
                          📄 {ref}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* 🔍 FILTER BUTTON */}
                  <button
                    onClick={fetchBackOfficeStock}
                    disabled={boLoading}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-black flex items-center gap-2 shadow-md shadow-indigo-500/20 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                    title="ກົດເພື່ອດຶງຂໍ້ມູນ (Filter & Read Data)"
                  >
                    {boLoading ? (
                      <Loader size={16} className="animate-spin" />
                    ) : (
                      <Search size={16} />
                    )}
                    <span>{boLoading ? 'ກຳລັງດຶງຂໍ້ມູນ...' : 'ຄົ້ນຫາຂໍ້ມູນ (Filter)'}</span>
                  </button>
                </div>

                {/* RIGHT: ACTION BUTTONS */}
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    onClick={handleExportBackOfficeExcel}
                    disabled={boExporting || filteredBoItems.length === 0}
                    className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-sm font-black flex items-center gap-2 shadow-md shadow-emerald-500/20 transition-all cursor-pointer active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                    title="ສົ່ງອອກຂໍ້ມູນເປັນໄຟລ໌ Excel"
                  >
                    <FileSpreadsheet size={18} />
                    <span>{boExporting ? (boExportStatus || 'ກຳລັງສົ່ງອອກ...') : 'Export Excel'}</span>
                  </button>

                  <button
                    onClick={() => setShowImportBlockedNotice(true)}
                    className="px-5 py-2.5 bg-slate-100 text-slate-400 border border-slate-200 rounded-xl text-sm font-bold flex items-center gap-2 cursor-not-allowed opacity-70 hover:opacity-100 hover:bg-slate-200 transition-all"
                    title="ຟັງຊັນ Import Excel ຖືກລັອກໄວ້ (Blocked)"
                  >
                    <Upload size={18} className="text-slate-400" />
                    <span>Import Excel</span>
                    <span className="bg-slate-300 text-slate-600 text-[10px] font-black px-2 py-0.5 rounded uppercase">Lock</span>
                  </button>
                </div>
              </div>

              {/* BLOCKED NOTICE ALERT */}
              {showImportBlockedNotice && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 animate-in fade-in slide-in-from-top-2">
                  <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="flex-1 text-xs text-amber-900">
                    <span className="font-black">ຟັງຊັນ Import Excel ຖືກປິດໃຊ້ງານຊົ່ວຄາວ: </span>
                    ລະບົບໄດ້ລັອກປຸ່ມ Import ໄວ້ກ່ອນຕາມນະໂຍບາຍຄວາມປອດໄພຂອງຂໍ້ມູນຫຼັງບ້ານ ທ່ານຍັງສາມາດດາວໂຫຼດ (Export Excel) ໄດ້ປົກກະຕິ.
                  </div>
                  <button
                    onClick={() => setShowImportBlockedNotice(false)}
                    className="text-amber-500 hover:text-amber-800 p-1 rounded-lg"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              {/* SEARCH IN TABLE */}
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <ScanLine size={15} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={boSearchTerm}
                    onChange={(e) => {
                      setBoSearchTerm(e.target.value);
                      setBoCurrentPage(1); // Reset to page 1 on typing
                    }}
                    disabled={!boHasSearched}
                    placeholder={boHasSearched ? "ຄົ້ນຫາບາໂຄດ, ຊື່ສິນຄ້າ, ສາຂາ, ຜູ້ບັນທຶກ, ເລກບິນ..." : "ກະລຸນາກົດປຸ່ມ 'ຄົ້ນຫາຂໍ້ມູນ (Filter)' ກ່ອນ..."}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white rounded-xl pl-9 pr-4 py-2 text-xs font-bold text-slate-800 placeholder-slate-400 outline-none transition-all disabled:opacity-50"
                  />
                </div>

                <div className="text-xs font-bold text-slate-500 flex items-center justify-between sm:justify-end gap-3">
                  {boHasSearched && (
                    <span>
                      ສະແດง <span className="text-indigo-600 font-black">{paginatedBoItems.length}</span> / ໜ້າ (<span className="text-slate-700 font-black">{filteredBoItems.length.toLocaleString()}</span> ລາຍການ)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* BACK-OFFICE DATA TABLE */}
            <div className="bg-white/90 backdrop-blur-xl rounded-3xl shadow-lg border border-blue-50 overflow-hidden">
              {boLoading ? (
                <div className="p-16 text-center space-y-4">
                  <div className="w-14 h-14 border-4 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin mx-auto"></div>
                  <div className="space-y-1">
                    <p className="text-base font-black text-indigo-900">ກຳລັງດຶງຂໍ້ມູນຫຼັງບ້ານທັງໝົດແບບບໍ່ຈຳກັດ (Unlimited)...</p>
                    {boLoadProgress.loaded > 0 && (
                      <p className="text-xs font-mono font-bold text-slate-500">
                        ດຶງມາແລ້ວ {boLoadProgress.loaded.toLocaleString()} ແຖວ...
                      </p>
                    )}
                    <p className="text-xs text-slate-400">ກະລຸນາລໍຖ້າຈັກໜ່ອຍ ລະບົບກຳລັງດຶງຂໍ້ມູນໃຫ້ຄົບຖ້ວນ</p>
                  </div>
                </div>
              ) : !boHasSearched ? (
                <div className="p-16 text-center space-y-4">
                  <div className="w-16 h-16 bg-indigo-50 text-indigo-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
                    <Filter size={32} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-black text-slate-800 text-lg">ຍັງບໍ່ທັນໄດ້ອ່ານຂໍ້ມູນ</h3>
                    <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                      ກະລຸນາເລືອກຊ່ວງວັນທີ (From - To) ແລະ ສາຂາທີ່ຕ້ອງການ ແລ້ວກົດປຸ່ມ <span className="text-indigo-600 font-black">"ຄົ້ນຫາຂໍ້ມູນ (Filter)"</span> ດ້ານເທິງເພື່ອດຶງຂໍ້ມູນ
                    </p>
                  </div>
                  <button
                    onClick={fetchBackOfficeStock}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl shadow-md transition-all cursor-pointer active:scale-95 inline-flex items-center gap-2"
                  >
                    <Search size={15} />
                    <span>ເລີ່ມຕົ້ນຄົ້ນຫາຂໍ້ມູນດຽວນີ້</span>
                  </button>
                </div>
              ) : filteredBoItems.length === 0 ? (
                <div className="p-16 text-center space-y-3">
                  <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto">
                    <Package size={32} />
                  </div>
                  <h3 className="font-black text-slate-700 text-base">ບໍ່ພົບຂໍ້ມູນການນັບສະຕັອກ</h3>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    {boSearchTerm
                      ? 'ບໍ່ມີລາຍການທີ່ຕົງກັບຄຳຄົ້ນຫາຂອງທ່ານ ກະລຸນາລອງຄົ້ນຫາດ້ວຍຄຳອື່ນ'
                      : 'ບໍ່ມີຂໍ້ມູນໃນຊ່ວງວັນທີ ແລະ ສາຂາທີ່ທ່ານເລືອກ ກະລຸນາປ່ຽນຊ່ວງວັນທີແລ້ວກົດ ຄົ້ນຫາຂໍ້ມູນ'}
                  </p>
                </div>
              ) : (
                <div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="bg-gradient-to-r from-slate-700 via-blue-800 to-slate-700 text-white font-bold border-b border-blue-900">
                          <th className="py-4 px-4 text-center w-16 font-black text-xs uppercase tracking-widest">#</th>
                          <th className="py-4 px-4 min-w-[160px] font-black text-xs uppercase tracking-widest">ເລກບາໂຄດ</th>
                          <th className="py-4 px-4 min-w-[260px] font-black text-xs uppercase tracking-widest">ຊື່ສິນຄ້າ</th>
                          <th className="py-4 px-4 text-center min-w-[110px] font-black text-xs uppercase tracking-widest">ຈຳນວນ (QTY)</th>
                          <th className="py-4 px-4 text-center min-w-[90px] font-black text-xs uppercase tracking-widest">ສາຂາ</th>
                          <th className="py-4 px-4 text-center min-w-[110px] font-black text-xs uppercase tracking-widest">ສາຂາເຈົ້າຂອງ</th>
                          <th className="py-4 px-4 text-center min-w-[140px] font-black text-xs uppercase tracking-widest">ເລກບິນ</th>
                          <th className="py-4 px-4 text-center min-w-[160px] font-black text-xs uppercase tracking-widest">RO / SO Reference</th>
                          <th className="py-4 px-4 text-center min-w-[120px] font-black text-xs uppercase tracking-widest">ວັນທີນັບ</th>
                          <th className="py-4 px-4 min-w-[130px] font-black text-xs uppercase tracking-widest">ຜູ້ບັນທຶກ</th>
                          <th className="py-4 px-4 text-center min-w-[100px] font-black text-xs uppercase tracking-widest">ເວລາ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paginatedBoItems.map((item, idx) => {
                          const globalIndex = (boCurrentPage - 1) * boPageSize + idx + 1;
                          return (
                            <tr
                              key={item.id || idx}
                              className="hover:bg-indigo-50/40 transition-colors group"
                            >
                              <td className="py-3.5 px-4 text-center font-mono text-slate-400 font-bold text-sm">
                                {globalIndex}
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="font-mono font-black text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 text-sm">
                                  {item.barcode}
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-slate-800 truncate max-w-[280px]" title={item.name}>
                                  {item.name}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <span className="inline-block px-3 py-1 bg-amber-50 text-amber-900 font-black font-mono rounded-lg border border-amber-200 text-base">
                                  {item.qty}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <span className="px-2.5 py-1 rounded-lg font-black text-xs bg-indigo-100 text-indigo-700 uppercase">
                                  {item.branch}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                {item.owner_branch ? (
                                  <span className="px-2.5 py-1 rounded-lg font-bold text-xs bg-purple-100 text-purple-700">
                                    {item.owner_branch}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                {Array.isArray(item.doc_nos) && item.doc_nos.length > 0 ? (
                                  <div className="flex flex-wrap gap-1 justify-center">
                                    {item.doc_nos.map((doc, dIdx) => (
                                      <span key={dIdx} className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-mono border border-slate-200">
                                        {doc}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                {item.ro_reference ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] bg-blue-50 text-blue-700 px-2.5 py-1 rounded-lg font-bold border border-blue-200 whitespace-nowrap">
                                    📄 {item.ro_reference}
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-center font-medium text-slate-600 font-mono">
                                {item.countDate}
                              </td>
                              <td className="py-3.5 px-4 font-medium text-slate-700">
                                <span className="flex items-center gap-1.5">
                                  <User size={13} className="text-slate-400" />
                                  {item.createdBy}
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center text-slate-400 font-mono text-xs">
                                {item.timestamp}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-gradient-to-r from-slate-700 via-blue-800 to-slate-700 text-white font-bold border-t-2 border-blue-700">
                          <td colSpan={3} className="py-4 px-5 text-right text-sm font-bold">
                            ລວມທັງໝົດທຸກໜ້າ ({filteredBoItems.length.toLocaleString()} ລາຍການ):
                          </td>
                          <td className="py-4 px-4 text-center font-black font-mono text-xl text-amber-300">
                            {boStats.totalQty.toLocaleString()}
                          </td>
                          <td colSpan={7}></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* 📄 PAGINATION CONTROLS */}
                  <div className="px-5 py-4 bg-blue-50/70 border-t border-blue-100 flex flex-row items-center justify-between gap-4">
                    <div className="text-sm font-bold text-slate-500">
                      ໜ້າ <span className="text-indigo-600 font-black text-base">{boCurrentPage}</span> / <span className="text-slate-700 font-black">{boTotalPages}</span>
                      &nbsp;·&nbsp;
                      ລາຍການທີ <span className="font-black text-slate-800">{((boCurrentPage - 1) * boPageSize) + 1}</span> – <span className="font-black text-slate-800">{Math.min(boCurrentPage * boPageSize, filteredBoItems.length)}</span> ຈາກ <span className="font-black text-indigo-700">{filteredBoItems.length.toLocaleString()}</span> ລາຍການ
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setBoCurrentPage(1)}
                        disabled={boCurrentPage === 1}
                        className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        title="ໜ້າທຳອິດ"
                      >
                        ⏮ ທຳອິດ
                      </button>
                      <button
                        onClick={() => setBoCurrentPage(prev => Math.max(1, prev - 1))}
                        disabled={boCurrentPage === 1}
                        className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ChevronLeft size={16} />
                        <span>ກັບຄືນ</span>
                      </button>

                      <div className="px-4 py-2 bg-indigo-600 border border-indigo-700 rounded-xl font-mono font-black text-sm text-white shadow-sm">
                        {boCurrentPage} / {boTotalPages}
                      </div>

                      <button
                        onClick={() => setBoCurrentPage(prev => Math.min(boTotalPages, prev + 1))}
                        disabled={boCurrentPage >= boTotalPages}
                        className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>ຖັດໄປ (+50)</span>
                        <ChevronRight size={16} />
                      </button>
                      <button
                        onClick={() => setBoCurrentPage(boTotalPages)}
                        disabled={boCurrentPage >= boTotalPages}
                        className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        title="ໜ້າສຸດທ້າຍ"
                      >
                        ສຸດທ້າຍ ⏭
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ─────────────────────────────────────────────────────────────
           STAFF SCANNER VIEW (ໂຫມດນັບສະຕັອກປົກກະຕິ)
           ───────────────────────────────────────────────────────────── */
        <div className="max-w-5xl mx-auto px-3 sm:px-4 py-6 space-y-6">

          {/* Only show scanner if NOT in filter mode (Staff mode) */}
          {!isFilterMode ? (
            <div className="bg-white rounded-2xl p-5 shadow-md border-2 border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black uppercase tracking-wider text-slate-600 flex items-center gap-2">
                  <ScanLine size={18} className="text-indigo-600" />
                  ເລືອກໂຫມດການສະແກນ
                </h2>
                <button
                  type="button"
                  onClick={() => setAllowAnyBarcode(v => !v)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border-2 transition-all cursor-pointer select-none ${allowAnyBarcode ? 'bg-amber-400 border-amber-500 text-amber-900 shadow-md' : 'bg-slate-100 border-slate-300 text-slate-500'}`}
                >
                  <span className={`inline-block w-3.5 h-3.5 rounded-full border-2 transition-all ${allowAnyBarcode ? 'bg-amber-700 border-amber-800' : 'bg-slate-300 border-slate-400'}`} />
                  {allowAnyBarcode ? '🔓 ທຸກບາໂຄດ' : '🔒 EAN-13'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => {
                    setScanMode('manual');
                    setTimeout(() => {
                      if (manualQtyInputRef.current) {
                        manualQtyInputRef.current.focus();
                        manualQtyInputRef.current.select?.();
                      }
                    }, 50);
                  }}
                  className={`p-4 rounded-xl border-3 font-bold text-sm flex flex-col items-center justify-center gap-2 transition-all cursor-pointer relative overflow-hidden ${scanMode === 'manual'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-lg'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                >
                  <span className="text-base font-black leading-tight text-center">✏️ ພິມຈຳນວນ</span>
                  <span className="text-xs opacity-75">ສະແກນ + ປ້ອນຈຳນວນ</span>
                </button>

                <button
                  onClick={() => {
                    setScanMode('count');
                    setTimeout(() => {
                      if (inputRef.current) {
                        inputRef.current.focus();
                      }
                    }, 50);
                  }}
                  className={`p-4 rounded-xl border-3 font-bold text-sm flex flex-col items-center justify-center gap-2 transition-all cursor-pointer relative overflow-hidden ${scanMode === 'count'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700 shadow-lg'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                >
                  <span className="text-base font-black leading-tight text-center">🔢 Count ກົງ</span>
                  <span className="text-xs opacity-75">ສະແກນ +1 ທີລະຄັ້ງ</span>
                </button>
              </div>

              {scanMode === 'manual' && (
                <div className="pt-2 flex items-center gap-3 animate-in fade-in duration-200 bg-indigo-50 p-3 rounded-xl border border-indigo-200">
                  <span className="text-sm font-bold text-slate-700 shrink-0">ຕັ້ງຄ່າ QTY:</span>
                  <div className="flex items-center border-2 border-slate-300 rounded-lg overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => {
                        const cur = Number(manualQty) || 1;
                        setManualQty(Math.max(1, cur - 1));
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 transition-colors"
                    >−</button>
                    <input
                      ref={manualQtyInputRef}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={manualQty}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '' || /^\d+$/.test(val)) {
                          setManualQty(val);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (manualQty === '' || Number(manualQty) <= 0) {
                            setManualQty(1);
                          }
                          if (inputRef.current) {
                            inputRef.current.focus();
                            inputRef.current.select?.();
                          }
                        }
                      }}
                      onBlur={() => {
                        if (manualQty === '' || Number(manualQty) <= 0) {
                          setManualQty(1);
                        }
                      }}
                      onFocus={(e) => e.target.select?.()}
                      className="w-20 text-center font-black text-lg bg-white border-none focus:outline-none text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const cur = Number(manualQty) || 1;
                        setManualQty(cur + 1);
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 transition-colors"
                    >+</button>
                  </div>
                </div>
              )}

              <form onSubmit={handleBarcodeSubmit} className="space-y-3">
                <div className="relative">
                  <label className="text-xs font-bold text-slate-600 block mb-2">
                    ເລກບາໂຄດ {allowAnyBarcode ? <span className="text-amber-600">(ທຸກຮູບແບບ)</span> : '(EAN-13)'}
                  </label>
                  <div className="relative flex items-center">
                    <Barcode size={20} className="absolute left-3.5 top-3.5 text-slate-400 pointer-events-none" />
                    <input
                      ref={inputRef}
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      readOnly={isCameraActive || isSubmittingBarcode}
                      inputMode={isCameraActive ? 'none' : 'numeric'}
                      placeholder={isCameraActive ? "ກ້ອງສະແກນກຳລັງທຳງານ..." : "ສະແກນ ຫຼື ພິມເລກບາໂຄດ..."}
                      className="w-full bg-white border-2 border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 rounded-xl py-3 px-4 pl-11 text-base font-bold font-mono text-slate-900 placeholder-slate-500 focus:outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCameraActive(!isCameraActive)}
                    disabled={isSubmittingBarcode}
                    className={`flex-1 px-4 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-all border-2 ${isCameraActive ? 'bg-red-500 text-white border-red-600' : 'bg-emerald-500 text-white border-emerald-600 shadow-lg'}`}
                  >
                    <Camera size={18} />
                    <span>{isCameraActive ? 'ປິດກ້ອງ' : 'ເປີດກ້ອງ'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmittingBarcode || !barcodeInput.trim()}
                    className="flex-1 px-4 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-bold text-sm rounded-xl shadow-lg transition-all active:scale-95 cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {isSubmittingBarcode ? <Loader size={16} className="animate-spin" /> : <Check size={16} />}
                    <span>{isSubmittingBarcode ? 'ກຳລັງບັນທຶກ...' : 'ຢືນຢັນ'}</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="bg-yellow-100/50 border-2 border-yellow-200 rounded-2xl p-6 text-center">
              <div className="w-16 h-16 bg-yellow-200 text-yellow-700 rounded-full flex items-center justify-center mx-auto mb-4">
                <Filter size={32} />
              </div>
              <h3 className="text-xl font-black text-yellow-800">ໂຫມດເບິ່ງຂໍ້ມູນ (GM Mode)</h3>
              <p className="text-yellow-700 font-medium mt-1">ທ່ານກຳລັງເບິ່ງລາຍການທີ່ນັບແລ້ວ ໂດຍສາມາດເລືອກສາຂາ ແລະ ວັນທີໄດ້ຢູ່ດ້ານເທິງ</p>
            </div>
          )}

          {/* CAMERA VIEWPORT */}
          {isCameraActive && (
            <div className="bg-black rounded-2xl overflow-hidden shadow-2xl border-4 border-emerald-500 relative aspect-video">
              <div id="lak8-reader" className="w-full h-full"></div>
              <div className="absolute inset-0 pointer-events-none border-[40px] border-black/40 flex items-center justify-center">
                <div className="w-64 h-32 border-2 border-emerald-400 rounded-lg relative">
                  <div className="absolute top-0 left-0 w-4 h-4 border-t-4 border-l-4 border-emerald-400 -translate-x-1 -translate-y-1"></div>
                  <div className="absolute top-0 right-0 w-4 h-4 border-t-4 border-r-4 border-emerald-400 translate-x-1 -translate-y-1"></div>
                  <div className="absolute bottom-0 left-0 w-4 h-4 border-b-4 border-l-4 border-emerald-400 -translate-x-1 translate-y-1"></div>
                  <div className="absolute bottom-0 right-0 w-4 h-4 border-b-4 border-r-4 border-emerald-400 translate-x-1 translate-y-1"></div>
                  <div className="absolute top-1/2 left-0 w-full h-0.5 bg-emerald-400/50 animate-pulse"></div>
                </div>
              </div>
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-4 py-2 rounded-full text-white text-[10px] font-bold flex items-center gap-2">
                <span className="w-2 h-2 bg-emerald-500 rounded-full animate-ping"></span>
                ວາງບາໂຄດໃຫ້ກົງກັບກອບ
              </div>
            </div>
          )}

          {/* LIST SECTION */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Layers size={20} className="text-indigo-600" />
                  ລາຍການທີ່ນັບແລ້ວ
                </h2>
                <span className="bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full text-[10px] font-black">
                  ທັງໝົດ {filteredItems.length.toLocaleString()} ລາຍການ
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setCountCurrentPage(1);
                    }}
                    placeholder="ຄົ້ນຫາ..."
                    className="pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold focus:outline-none focus:border-indigo-500 w-32 sm:w-48 transition-all"
                  />
                  <ScanLine size={14} className="absolute left-2.5 top-2 text-slate-400" />
                </div>
                <button onClick={() => fetchLak8Stock(true)} className="p-2 hover:bg-slate-200 rounded-lg text-slate-500 transition-colors cursor-pointer">
                  <RefreshCw size={18} />
                </button>
              </div>
            </div>

            {isLoading ? (
              <div className="bg-white rounded-2xl p-12 shadow-sm border border-slate-200 flex flex-col items-center justify-center gap-4">
                <div className="w-12 h-12 border-4 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin"></div>
                <p className="text-slate-500 font-bold animate-pulse">ກຳລັງໂຫຼດຂໍ້ມູນ...</p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="bg-white rounded-2xl p-12 shadow-sm border border-slate-200 text-center space-y-3">
                <div className="w-16 h-16 bg-slate-100 text-slate-300 rounded-full flex items-center justify-center mx-auto">
                  <Barcode size={32} />
                </div>
                <h3 className="font-black text-slate-400">ຍັງບໍ່ມີຂໍ້ມູນການນັບ</h3>
                <p className="text-slate-400 text-sm font-medium">
                  {searchTerm ? 'ບໍ່ພົບລາຍການທີ່ຄົ້ນຫາ' : 'ເລີ່ມສະແກນບາໂຄດເພື່ອບັນທຶກຂໍ້ມູນ'}
                </p>
              </div>
            ) : (
              <div className="grid gap-3">
                {paginatedItems.map((item) => (
                  <div key={item.id} className="group bg-white rounded-2xl p-4 shadow-sm border border-slate-200 hover:border-indigo-300 transition-all flex items-center gap-4 relative overflow-hidden">
                    <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-500 transition-colors shrink-0">
                      <Barcode size={24} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-black text-slate-800 truncate leading-tight">{item.name}</h3>
                        <span className="bg-indigo-100 text-indigo-700 text-[8px] font-black px-1.5 py-0.5 rounded uppercase shrink-0">
                          {item.branch}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-xs font-mono font-bold text-slate-400">{item.barcode}</p>
                        {item.branch === 'LAK8' && item.owner_branch && (
                          <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 rounded-sm font-bold border border-purple-200">
                            👉 {item.owner_branch}
                          </span>
                        )}
                      </div>
                      {item.branch === 'LAK8' && item.doc_nos && item.doc_nos.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.doc_nos.map((doc, idx) => (
                            <span key={idx} className="text-[9px] bg-slate-100 text-slate-500 px-1 rounded border border-slate-200 font-mono">
                              {doc}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                          <Clock size={10} /> {item.timestamp}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                          <User size={10} /> {item.createdBy}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                      <button
                        onClick={() => updateItemQty(item.id, item.qty, -1)}
                        disabled={isUpdatingQty[item.id] || isFilterMode}
                        className="w-8 h-8 flex items-center justify-center bg-white hover:bg-red-50 text-slate-600 hover:text-red-600 rounded-lg transition-all shadow-sm active:scale-90 disabled:opacity-50"
                      >
                        <Minus size={16} />
                      </button>
                      <div className="w-10 text-center">
                        {isUpdatingQty[item.id] ? (
                          <Loader size={14} className="animate-spin mx-auto text-indigo-600" />
                        ) : (
                          <span className="text-base font-black font-mono text-slate-900">{item.qty}</span>
                        )}
                      </div>
                      <button
                        onClick={() => updateItemQty(item.id, item.qty, 1)}
                        disabled={isUpdatingQty[item.id] || isFilterMode}
                        className="w-8 h-8 flex items-center justify-center bg-white hover:bg-emerald-50 text-slate-600 hover:text-emerald-600 rounded-lg transition-all shadow-sm active:scale-90 disabled:opacity-50"
                      >
                        <Plus size={16} />
                      </button>
                    </div>
                    <button
                      onClick={() => deleteItem(item.id)}
                      disabled={isDeletingBarcode[item.id] || isFilterMode}
                      className="p-2 text-slate-300 hover:text-red-500 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {isDeletingBarcode[item.id] ? <Loader size={16} className="animate-spin" /> : <Trash2 size={18} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!isLoading && filteredItems.length > 0 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <p className="text-xs sm:text-sm font-bold text-slate-500">
                  ສະແດງ {((displayedCountPage - 1) * countPageSize + 1).toLocaleString()}–{Math.min(displayedCountPage * countPageSize, filteredItems.length).toLocaleString()} ຈາກທັງໝົດ {filteredItems.length.toLocaleString()} ລາຍການ
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCountCurrentPage(Math.max(1, displayedCountPage - 1))}
                    disabled={displayedCountPage === 1}
                    className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft size={16} className="inline" /> ກ່ອນໜ້າ
                  </button>
                  <span className="px-3 py-2 bg-indigo-600 rounded-lg font-mono font-black text-sm text-white">
                    {displayedCountPage} / {countTotalPages}
                  </span>
                  <button
                    onClick={() => setCountCurrentPage(Math.min(countTotalPages, displayedCountPage + 1))}
                    disabled={displayedCountPage >= countTotalPages}
                    className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-sm font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    ຖັດໄປ <ChevronRight size={16} className="inline" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SESSION DETAIL MODAL */}
      {showDetailModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300">
            <div className="p-6 space-y-5">
              <div className="flex items-center justify-between border-b pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center font-bold text-lg">
                    📊
                  </div>
                  <div>
                    <h3 className="font-black text-lg text-slate-800">ລາຍລະອຽດເຊັດຊັນການນັບ</h3>
                    <p className="text-xs text-slate-400 font-medium">ຂໍ້ມູນສະຫຼຸບ ແລະ ສະຖານະປະຈຸບັນ</p>
                  </div>
                </div>
                <button onClick={() => setShowDetailModal(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl">
                  <X size={20} />
                </button>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="font-bold text-slate-500 text-xs">ສະຖານະ (Status)</span>
                  <button
                    onClick={toggleSessionStatus}
                    className={`px-3 py-1 rounded-full text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm ${sessionStatus === 'completed'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-amber-500 text-white'
                      }`}
                  >
                    <span>{sessionStatus === 'completed' ? '✅ ນັບສຳເລັດແລ້ວ (Completed)' : '⏳ ກຳລັງນັບ... (In Progress)'}</span>
                  </button>
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="font-bold text-slate-500 text-xs">ສາຂາຫຼັກ (Main Branch)</span>
                  <span className="font-black text-slate-800">{selectedBranch}</span>
                </div>

                {selectedBranch === 'LAK8' && (
                  <div className="flex justify-between items-center bg-indigo-50/70 p-3 rounded-xl border border-indigo-100">
                    <span className="font-bold text-indigo-600 text-xs">ສາຂາເຈົ້າຂອງສິນຄ້າ (Owner Branch)</span>
                    <span className="font-black text-indigo-900 bg-indigo-200 px-2 py-0.5 rounded-lg text-xs">{lak8OwnerBranch || 'ຍັງບໍ່ໄດ້ລະບຸ'}</span>
                  </div>
                )}

                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="font-bold text-slate-500 text-xs">ວັນທີນັບ (Date)</span>
                  <span className="font-bold text-slate-800 font-mono">{selectedDate}</span>
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="font-bold text-slate-500 text-xs">RO / SO Reference</span>
                  <span className="font-bold text-indigo-600 text-xs font-mono">
                    {selectedRoRef && selectedRoRef !== 'NONE' ? `📄 ${selectedRoRef}` : 'ບໍ່ໄດ້ລະບຸ (ນັບທົ່ວໄປ)'}
                  </span>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-2">
                  <span className="font-bold text-slate-500 text-xs block">ລາຍການບິນທີ່ກ່ຽວຂ້ອງ (Doc Nos)</span>
                  {docNos && docNos.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {docNos.map((doc, idx) => (
                        <span key={idx} className="bg-white border border-indigo-200 text-indigo-700 text-xs font-bold font-mono px-2.5 py-1 rounded-lg shadow-sm">
                          📄 {doc}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">ບໍ່ມີຂໍ້ມູນເລກບິນ</p>
                  )}
                </div>

                <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="font-bold text-slate-500 text-xs">ຈຳນວນລວມ (Total Qty / Items)</span>
                  <span className="font-black text-indigo-600 font-mono text-base">{totalQtySum} Qty ({filteredItems.length} ລາຍການ)</span>
                </div>

                <div className="bg-purple-50/70 p-3 rounded-xl border border-purple-100 space-y-2">
                  <span className="font-bold text-purple-700 text-xs block">ເຫດການ/ອຸປະກອນທີ່ບັນທຶກ ({events.length})</span>
                  {events && events.length > 0 ? (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {events.map((evt, idx) => (
                        <div key={idx} className="bg-white p-2 rounded-lg border border-purple-100 flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-700 truncate">{evt.title}</span>
                          <span className="font-black text-purple-600 font-mono shrink-0 ml-2">x{evt.qty}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">ບໍ່ມີເຫດການທີ່ຖືກບັນທຶກ</p>
                  )}
                </div>
              </div>

              <button
                onClick={() => setShowDetailModal(false)}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-3 rounded-2xl transition-all"
              >
                ປິດໜ້າຕ່າງ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED EVENT MODAL */}
      {showEventModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 max-h-[90vh] flex flex-col">
            <div className="p-6 border-b flex items-center justify-between bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center font-bold text-lg">
                  📝
                </div>
                <div>
                  <h3 className="font-black text-lg text-slate-800">ບັນທຶກເຫດການ / ອຸປະກອນ (Event Log)</h3>
                  <p className="text-xs text-slate-400 font-medium">ບັນທຶກຂໍ້ມູນອຸປະກອນ ຫຼື ເຫດການປະຈຳວັນ</p>
                </div>
              </div>
              <button onClick={() => setShowEventModal(false)} className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-xl">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto">
              {!isFilterMode && (
                <form onSubmit={handleSaveEvent} className="bg-purple-50/60 p-4 rounded-2xl border border-purple-100 space-y-3">
                  <h4 className="font-black text-xs uppercase tracking-wider text-purple-800">+ ເພີ່ມເຫດການໃໝ່</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold text-slate-500 mb-1 block">ລາຍລະອຽດເຫດການ / ອຸປະກອນ</label>
                      <input
                        type="text"
                        value={eventTitle}
                        onChange={(e) => setEventTitle(e.target.value)}
                        placeholder="ເຊັ່ນ: ສົ່ງກ່ອງ, ອຸປະກອນຊຳຣຸດ..."
                        className="w-full bg-white border border-purple-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-purple-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1 block">ຈຳນວນ (Qty)</label>
                      <input
                        type="number"
                        min="1"
                        value={eventQty}
                        onChange={(e) => setEventQty(e.target.value)}
                        className="w-full bg-white border border-purple-200 rounded-xl px-3 py-2 text-sm font-bold focus:border-purple-500 outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-3">
                      <label className="px-3 py-2 bg-white border border-purple-200 hover:bg-purple-100 rounded-xl text-xs font-bold text-purple-700 cursor-pointer flex items-center gap-2 transition-all">
                        <Camera size={16} />
                        <span>{eventImage ? 'ປ່ຽນຮູບ' : 'ແນບຮູບພາບ'}</span>
                        <input type="file" accept="image/*" onChange={handleImageChange} className="hidden" />
                      </label>
                      {eventImage && (
                        <div className="relative group">
                          <img src={eventImage} alt="Event Preview" className="w-10 h-10 object-cover rounded-lg border border-purple-300" />
                          <button
                            type="button"
                            onClick={() => setEventImage(null)}
                            className="absolute -top-1 -right-1 bg-red-500 text-white rounded-full p-0.5"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmittingEvent || !eventTitle.trim()}
                      className="w-full sm:w-auto px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {isSubmittingEvent ? <Loader size={14} className="animate-spin" /> : <Plus size={14} />}
                      <span>ບັນທຶກເຫດການ</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-3">
                <h4 className="font-black text-xs uppercase tracking-wider text-slate-400">ລາຍການທີ່ບັນທຶກແລ້ວ ({events.length})</h4>
                {events.length === 0 ? (
                  <p className="text-xs text-slate-400 italic text-center py-6">ບໍ່ມີເຫດການທີ່ຖືກບັນທຶກໃນມື້ນີ້</p>
                ) : (
                  <div className="space-y-2">
                    {events.map((evt, idx) => (
                      <div key={evt.id || idx} className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex gap-3 items-start group">
                        {evt.image_url ? (
                          <button
                            type="button"
                            onClick={() => setLightboxImage(evt.image_url)}
                            className="w-14 h-14 shrink-0 rounded-xl border border-slate-300 overflow-hidden cursor-zoom-in hover:ring-2 hover:ring-purple-400 transition-all"
                            title="ກົດເພື່ອດູຮູບใຫຍ່"
                          >
                            <img src={evt.image_url} alt="Event" className="w-full h-full object-cover" />
                          </button>
                        ) : (
                          <div className="w-14 h-14 bg-purple-100 text-purple-600 rounded-xl flex items-center justify-center text-xl shrink-0 font-bold">
                            📦
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-bold text-sm text-slate-800 truncate">{evt.title}</h4>
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="bg-purple-100 text-purple-800 text-[11px] font-black px-2 py-0.5 rounded-full">
                                x{evt.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteEvent(evt.id)}
                                className="p-1 text-slate-300 hover:text-red-500 transition-colors rounded-lg"
                                title="ລຶບເຫດການ"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-3">
                            <span>👤 {evt.created_by || 'Staff'}</span>
                            <span>🕒 {new Date(evt.created_at).toLocaleTimeString('lo-LA')}</span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t bg-slate-50 shrink-0">
              <button
                onClick={() => setShowEventModal(false)}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-3 rounded-2xl transition-all cursor-pointer"
              >
                ປິດໜ້າຕ່າງ
              </button>
            </div>
          </div>
        </div>
      )}
      {/* LIGHTBOX */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-black/90 backdrop-blur-sm cursor-zoom-out"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh] w-full p-4" onClick={e => e.stopPropagation()}>
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute -top-1 -right-1 z-10 bg-white/20 hover:bg-white/40 text-white rounded-full p-2 transition-all"
            >
              <X size={22} />
            </button>
            <img
              src={lightboxImage}
              alt="Event Full"
              className="w-full h-auto max-h-[85vh] object-contain rounded-2xl shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* ⚠️ DUPLICATE BARCODE CONFIRMATION MODAL (FOR MANUAL QTY MODE) */}
      {duplicateAlertData && (
        <div className="fixed inset-0 z-[350] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden border-2 border-amber-300 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                  <AlertTriangle size={24} className="text-white" />
                </div>
                <div>
                  <h3 className="font-black text-lg leading-tight">ພົບສິນຄ້າຊ້ຳ! (ເຄີຍຍິງໄປແລ້ວ)</h3>
                  <p className="text-xs text-amber-100 font-medium">ທ່ານແນ່ໃຈບໍວ່າຕ້ອງການເພີ່ມຈຳນວນສິນຄ້ານີ້?</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateAlertData(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/25 text-white transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              {/* Product Image from Supabase product-images bucket */}
              <div className="flex flex-col items-center justify-center bg-slate-50 rounded-2xl p-4 border border-slate-200 relative min-h-[160px]">
                <img
                  src={duplicateAlertData.customImageUrl || getProductImageUrl(duplicateAlertData.barcode)}
                  alt={duplicateAlertData.barcode}
                  onError={(e) => handleImageError(e, duplicateAlertData.barcode)}
                  className="max-h-44 w-auto object-contain rounded-xl drop-shadow-md"
                />
                <div
                  style={{ display: 'none' }}
                  className="flex-col items-center justify-center text-slate-400 py-6 gap-2"
                >
                  <Package size={40} className="text-slate-300" />
                  <span className="text-xs font-bold text-slate-400">ບໍ່ພົບຮູບພາບສິນຄ້າໃນລະບົບ</span>
                </div>

                <span className="mt-3 px-3 py-1 bg-slate-200/80 text-slate-700 rounded-lg font-mono text-xs font-black tracking-wider">
                  {duplicateAlertData.barcode}
                </span>
              </div>

              {/* Product Name & Price from price_checker (only shown if found in price_checker) */}
              {isLoadingDuplicateInfo ? (
                <div className="flex items-center justify-center gap-2 py-2 text-xs font-bold text-slate-400">
                  <Loader size={14} className="animate-spin text-indigo-500" />
                  <span>ກຳລັງດຶງຂໍ້ມູນສິນຄ້າ...</span>
                </div>
              ) : (duplicateAlertData.productName || duplicateAlertData.price !== null) ? (
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3.5 text-center space-y-1">
                  {duplicateAlertData.productName && (
                    <div className="font-black text-slate-800 text-sm sm:text-base leading-snug">
                      {duplicateAlertData.productName}
                    </div>
                  )}
                  {duplicateAlertData.price !== null && (
                    <div className="text-base sm:text-lg font-black text-indigo-600 font-mono">
                      ລາຄາ: {new Intl.NumberFormat('lo-LA').format(duplicateAlertData.price)} ກີບ
                    </div>
                  )}
                </div>
              ) : null}

              {/* 👤 ຂໍ້ມູນການຍິງລ່າສຸດ (Who scanned last & When) */}
              {(duplicateAlertData.lastScannedBy || duplicateAlertData.lastScannedAt) && (
                <div className="bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/90 rounded-2xl p-3 shadow-xs">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-800 flex items-center justify-center shrink-0">
                        <User size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                          ຜູ້ຍິງລ່າສຸດ
                        </div>
                        <div className="font-black text-slate-800 truncate text-sm">
                          {duplicateAlertData.lastScannedBy || 'ບໍ່ລະບຸ (Staff)'}
                        </div>
                      </div>
                    </div>

                    {duplicateAlertData.lastScannedAt && (
                      <div className="text-right shrink-0">
                        <div className="flex items-center gap-1 justify-end text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                          <Clock size={11} />
                          <span>ເວລາຍິງລ່າສຸດ</span>
                        </div>
                        <div className="font-black text-slate-800 font-mono text-xs">
                          {formatScanTimestamp(duplicateAlertData.lastScannedAt)}
                        </div>
                        {getRelativeScanTime(duplicateAlertData.lastScannedAt) && (
                          <div className="text-[10px] font-bold text-amber-600">
                            {getRelativeScanTime(duplicateAlertData.lastScannedAt)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Count Comparison Summary */}
              <div className="grid grid-cols-3 gap-2 bg-amber-50/80 border border-amber-200 rounded-2xl p-3 text-center">
                <div>
                  <div className="text-[10px] font-bold text-slate-500 uppercase">ເຄີຍນັບແລ້ວ</div>
                  <div className="text-lg font-black text-slate-800 font-mono">
                    {duplicateAlertData.existingQty.toLocaleString()}
                  </div>
                </div>
                <div className="border-x border-amber-200/80">
                  <div className="text-[10px] font-bold text-amber-700 uppercase">ກຳລັງເພີ່ມອີກ</div>
                  <div className="text-lg font-black text-amber-600 font-mono">
                    +{duplicateAlertData.addAmount.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">ລວມເປັນ</div>
                  <div className="text-lg font-black text-emerald-600 font-mono">
                    {(duplicateAlertData.existingQty + duplicateAlertData.addAmount).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDuplicateAlertData(null);
                    setBarcodeInput('');
                    setTimeout(() => {
                      if (inputRef.current) inputRef.current.focus();
                    }, 50);
                  }}
                  className="py-3 px-4 rounded-2xl border-2 border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-sm transition cursor-pointer active:scale-95"
                >
                  ❌ ຍົກເລີກ (ບໍ່ເພີ່ມ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { barcode, clearInput } = duplicateAlertData;
                    setDuplicateAlertData(null);
                    processScanCode(barcode, clearInput, true, true);
                  }}
                  className="py-3 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-black text-sm shadow-lg shadow-emerald-200 transition cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <Check size={18} />
                  <span>ຢືນຢັນເພີ່ມ (+{duplicateAlertData.addAmount})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── MISSING MASTER_DATA WARNING MODAL (ANTI-BOGUS BARCODE) ─── */}
      {missingMasterAlert && (
        <div
          className="fixed inset-0 z-[100001] bg-slate-950/75 flex items-center justify-center p-4 font-lao"
          onClick={() => {
            setMissingMasterAlert(null);
            setBarcodeInput('');
            setTimeout(() => {
              if (inputRef.current) inputRef.current.focus();
            }, 50);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-3xl shadow-2xl border-2 border-rose-200 overflow-hidden"
          >
            {/* Warning Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-rose-600 to-red-600 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                  <AlertCircle size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black leading-tight">
                    ບໍ່ພົບບາໂຄດໃນ Master Data!
                  </h3>
                  <p className="text-[11px] text-rose-100 font-bold mt-0.5">
                    ລະບົບປ້ອງກັນບາໂຄດຜິດ / ບາໂຄດມົ້ວ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMissingMasterAlert(null);
                  setBarcodeInput('');
                  setTimeout(() => {
                    if (inputRef.current) inputRef.current.focus();
                  }, 50);
                }}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-1">
                <div className="text-[11px] font-bold text-rose-500 uppercase tracking-wider flex items-center justify-center gap-1.5">
                  <Barcode size={14} />
                  <span>ບາໂຄດທີ່ສະແກນ</span>
                </div>
                <div className="text-2xl font-black font-mono text-rose-700 tracking-wider break-all">
                  {missingMasterAlert.barcode}
                </div>
                <div className="text-xs font-bold text-slate-500 pt-1">
                  ຈຳນວນທີ່ຈະຮັບເຂົ້າ:{' '}
                  <span className="font-mono font-black text-rose-600">
                    +{missingMasterAlert.addAmount.toLocaleString()} QTY
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold leading-relaxed">
                ⚠️ ບາໂຄດນີ້<strong>ບໍ່ມີຂໍ້ມູນໃນໄຟລ໌ Master Data</strong> ຂອງລະບົບ (ອາດຈະສະແກນຜິດ ຫຼື ເປັນບາໂຄດມົ້ວ).
                <br />
                ທ່ານແນ່ໃຈວ່າຕ້ອງການຮັບເຂົ້າ ຫຼື ບໍ່?
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMissingMasterAlert(null);
                    setBarcodeInput('');
                    setTimeout(() => {
                      if (inputRef.current) inputRef.current.focus();
                    }, 50);
                  }}
                  className="py-3 px-4 rounded-2xl border-2 border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-sm transition cursor-pointer active:scale-95"
                >
                  ❌ ຍົກເລີກ (ບໍ່ຮັບເຂົ້າ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { barcode, clearInput } = missingMasterAlert;
                    approvedMissingBarcodesRef.current.add(barcode);
                    setMissingMasterAlert(null);
                    processScanCode(barcode, clearInput, false, true);
                  }}
                  className="py-3 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-black text-sm shadow-lg shadow-orange-200 transition cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <Check size={18} />
                  <span>ຢືນຢັນຮັບເຂົ້າ (+{missingMasterAlert.addAmount})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
