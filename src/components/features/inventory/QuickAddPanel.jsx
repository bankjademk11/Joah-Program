import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Edit2, Database, MapPin, Info, User, Save, Loader2, Eye, AlertTriangle, CheckCircle, ChevronDown, ChevronRight, CornerDownRight, Sparkles, ScanLine, Hash, Zap, Trash2, Link2, ShieldAlert } from 'lucide-react';
import { CATEGORY_RACK_RULES, getRackSuggestions, BRANCH_RACK_RULES, getBranchCategories } from '../../../utils/rackUtils';
import LocationInspector from './LocationInspector';
import { supabase } from '../../../utils/supabaseClient';
import technoHubLogo from '../../../assets/technohublogo.png';
import notCorrectSound from '../../../assets/Sound/Notcorrect.wav';

const QuickAddPanel = ({
    isOpen,
    onClose,
    quickAddForm,
    setQuickAddForm,
    isFoundInMaster,
    setIsFoundInMaster,
    isSaving,
    onSave,
    masterData = [],
    results = [],
    allResults = [],
    t,
    setInspectedLocation,
    onAddNewProduct,
    currentBranch
}) => {
    // Custom Dropdown States
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [customMode, setCustomMode] = useState(true);
    const [selectedCategory, setSelectedCategory] = useState('');
    const [viewingCategories, setViewingCategories] = useState(false); // New state to toggle Category Selection View
    const [dcQty, setDcQty] = useState(0); // 🆕 DC Qty state
    const [localInspectedLocation, setLocalInspectedLocation] = useState(null); // Local inspector state
    const dropdownRef = useRef(null);
    const [locationSearch, setLocationSearch] = useState('');
    // TECHNOHUB Scan-to-Count Mode
    const [isTechnoHubMode, setIsTechnoHubMode] = useState(false);
    const [scanLog, setScanLog] = useState([]);
    const [scanInput, setScanInput] = useState('');
    const scanInputRef = useRef(null);
    // Master Data Link & Anti-Bogus Warning States
    const [isCheckingMaster, setIsCheckingMaster] = useState(false);
    const [masterLinkInfo, setMasterLinkInfo] = useState(null);
    const [confirmUnlinkedSave, setConfirmUnlinkedSave] = useState(false);
    const warnedMissingBarcodeRef = useRef('');
    const submitLockRef = useRef(false);

    useEffect(() => {
        if (!isOpen || !isSaving) {
            submitLockRef.current = false;
        }
    }, [isOpen, isSaving]);

    const formatMasterSourceLabel = (source) => {
        if (!source) return 'Master Catalog';
        const s = String(source).trim();
        if (s === 'odoo_import') return 'Odoo Catalog';
        if (s.toUpperCase() === 'TECHNOHUB') return 'TECHNOHUB';
        if (s.toLowerCase().includes('mr_kim')) return 'Mr.Kim Catalog';
        return s;
    };

    // Reason Logic
    const [selectedReasonOption, setSelectedReasonOption] = useState(t('reasons.newStock') || '');
    const [otherReasonText, setOtherReasonText] = useState('');

    // Recent Racks History
    const [recentRacks, setRecentRacks] = useState(() => {
        try {
            const saved = localStorage.getItem('joah_inventory_recent_racks');
            return saved ? JSON.parse(saved) : [];
        } catch (e) {
            return [];
        }
    });

    // Sync reason to form
    useEffect(() => {
        if (selectedReasonOption === 'Other') {
            setQuickAddForm(prev => ({ ...prev, remarks: otherReasonText ? `Other: ${otherReasonText}` : 'Other' }));
        } else {
            setQuickAddForm(prev => ({ ...prev, remarks: selectedReasonOption }));
        }
    }, [selectedReasonOption, otherReasonText, setQuickAddForm]);

    // Persist Rack Location to localStorage and History whenever it changes
    useEffect(() => {
        if (quickAddForm.rack_location) {
            const loc = quickAddForm.rack_location.toUpperCase();
            localStorage.setItem('joah_inventory_last_rack_location', loc);

            // Update Recent Racks (Keep last 5 unique)
            setRecentRacks(prev => {
                const filtered = prev.filter(r => r !== loc);
                const updated = [loc, ...filtered].slice(0, 5);
                localStorage.setItem('joah_inventory_recent_racks', JSON.stringify(updated));
                return updated;
            });
        }
    }, [quickAddForm.rack_location]);

    // Reset reason when panel opens/closes
    useEffect(() => {
        if (isOpen) {
            // Set Default Reason and Restore Last Rack when opened
            const defaultReason = t('reasons.newStock');
            setSelectedReasonOption(defaultReason);
            const lastRack = localStorage.getItem('joah_inventory_last_rack_location') || '';
            setQuickAddForm(prev => ({
                ...prev,
                remarks: defaultReason,
                rack_location: prev.rack_location || lastRack
            }));

            // Refresh Recent Racks from storage
            try {
                const saved = localStorage.getItem('joah_inventory_recent_racks');
                if (saved) setRecentRacks(JSON.parse(saved));
            } catch (e) { }
        } else {
            setSelectedReasonOption('');
            setOtherReasonText('');
            setDropdownOpen(false);
            setLocationSearch('');
            setCustomMode(true);
            setSelectedCategory('');
            setViewingCategories(false);
            setLocalInspectedLocation(null);
            setIsTechnoHubMode(false);
            setScanLog([]);
            setScanInput('');
            setIsCheckingMaster(false);
            setMasterLinkInfo(null);
            setConfirmUnlinkedSave(false);
            warnedMissingBarcodeRef.current = '';
        }
    }, [isOpen, t, setQuickAddForm]);

    // Reset search when dropdown closes
    useEffect(() => {
        if (!dropdownOpen) {
            setLocationSearch('');
        }
    }, [dropdownOpen]);

    useEffect(() => {
        if (!isOpen || !quickAddForm.barcode_no) {
            setIsCheckingMaster(false);
            setMasterLinkInfo(null);
            return;
        }

        const barcode = String(quickAddForm.barcode_no).trim();
        setConfirmUnlinkedSave(false);

        if (barcode.length < 2) {
            setIsCheckingMaster(false);
            return;
        }

        let cancelled = false;

        // 🆕 Fetch DC Qty whenever barcode changes
        supabase.from('table_dc_stock')
            .select('qty')
            .eq('barcode', barcode)
            .eq('branch_id', currentBranch || localStorage.getItem('joah_branch_id') || 'ຕະຫຼາດລາວ')
            .maybeSingle()
            .then(({ data }) => {
                if (!cancelled) setDcQty(data?.qty || 0);
            })
            .catch(err => console.error("Error fetching DC qty:", err));

        // 1. Check in-memory masterData first (instant response if preloaded)
        const localMasterItem = Array.isArray(masterData) && masterData.length > 0
            ? masterData.find(m => String(m.barcode || m.Barcode || m['Barcode No.'] || '').trim() === barcode)
            : null;

        if (localMasterItem) {
            setIsFoundInMaster(true);
            setIsCheckingMaster(false);
            const itemNameValue = localMasterItem.product_name_la || localMasterItem.item_name || localMasterItem['Product Name(LA)'] || localMasterItem['Item Name'] || '';
            const cat1Value = localMasterItem.category_1 || localMasterItem['CATEGORIES 1'] || localMasterItem['Category 1'] || '';
            const cat2Value = localMasterItem.category_2 || localMasterItem['CATEGORIES 2'] || localMasterItem['Category 2'] || '';

            setMasterLinkInfo({
                branchId: localMasterItem.branch_id || 'ໂພນສີນວນ',
                source: localMasterItem.source || null
            });
            setQuickAddForm(prev => ({
                ...prev,
                item_name: String(itemNameValue).trim(),
                category_1_actual: String(cat1Value).trim(),
                category_2_actual: String(cat2Value).trim()
            }));
        } else {
            setIsCheckingMaster(true);
        }

        // 2. Query Supabase master_data directly (prioritizing Global 'ໂພນສີນວນ' catalog + retrieving source without .maybeSingle() multi-branch error)
        const lookupMasterFromDb = async () => {
            try {
                const { data: dbItems, error } = await supabase
                    .from('master_data')
                    .select('barcode, product_name_la, item_name, category_1, category_2, branch_id, source')
                    .eq('barcode', barcode);

                if (cancelled) return;

                let masterItem = localMasterItem;
                if (!error && dbItems && dbItems.length > 0) {
                    masterItem = dbItems.find(i => i.branch_id === 'ໂພນສີນວນ') || dbItems[0];
                }

                if (masterItem) {
                    setIsFoundInMaster(true);
                    const matchedSource = masterItem.source || null;
                    setMasterLinkInfo({
                        branchId: masterItem.branch_id || 'ໂພນສີນວນ',
                        source: matchedSource
                    });

                    const itemNameValue = masterItem.product_name_la || masterItem.item_name || masterItem['Product Name(LA)'] || masterItem['Item Name'] || '';
                    const cat1Value = masterItem.category_1 || masterItem['CATEGORIES 1'] || masterItem['Category 1'] || '';
                    const cat2Value = masterItem.category_2 || masterItem['CATEGORIES 2'] || masterItem['Category 2'] || '';
                    const isTH = String(matchedSource || '').toUpperCase() === 'TECHNOHUB';

                    setIsTechnoHubMode(isTH);
                    if (isTH) {
                        setScanLog([]);
                        setScanInput('');
                        setQuickAddForm(prev => ({
                            ...prev,
                            qty: 0,
                            item_name: String(itemNameValue).trim(),
                            category_1_actual: String(cat1Value).trim(),
                            category_2_actual: String(cat2Value).trim()
                        }));
                        setTimeout(() => scanInputRef.current?.focus(), 300);
                    } else {
                        setQuickAddForm(prev => ({
                            ...prev,
                            item_name: String(itemNameValue).trim(),
                            category_1_actual: String(cat1Value).trim(),
                            category_2_actual: String(cat2Value).trim()
                        }));
                    }
                } else {
                    setIsFoundInMaster(false);
                    setMasterLinkInfo(null);
                    setIsTechnoHubMode(false);
                    setQuickAddForm(prev => ({
                        ...prev,
                        item_name: '',
                        category_1_actual: '',
                        category_2_actual: '',
                        qty: 0,
                        // ✅ PRESERVE Rack Location: Don't reset it to empty
                        rack_location: prev.rack_location || localStorage.getItem('joah_inventory_last_rack_location') || ''
                    }));

                    if (warnedMissingBarcodeRef.current !== barcode) {
                        warnedMissingBarcodeRef.current = barcode;
                        const audio = new Audio(notCorrectSound);
                        audio.play().catch(e => console.error("Error playing sound:", e));
                    }
                }
            } catch (err) {
                console.error('Master Lookup Error:', err);
            } finally {
                if (!cancelled) {
                    setIsCheckingMaster(false);
                }
            }
        };

        lookupMasterFromDb();

        return () => {
            cancelled = true;
        };
    }, [quickAddForm.barcode_no, isOpen, masterData, currentBranch, setIsFoundInMaster, setQuickAddForm]);

    // Lock body scroll
    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [isOpen]);

    // Close on Escape & Click Outside Logic (For Custom Dropdown)
    useEffect(() => {
        const handleEsc = (e) => {
            if (e.key === 'Escape') {
                if (dropdownOpen) setDropdownOpen(false);
                else if (!isSaving) onClose();
            }
        };

        const handleClickOutside = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
                setDropdownOpen(false);
            }
        };

        if (isOpen) {
            document.addEventListener('keydown', handleEsc);
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => {
            document.removeEventListener('keydown', handleEsc);
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isOpen, onClose, isSaving, dropdownOpen]);

    // Use branch-specific rules
    const branchCategories = getBranchCategories(currentBranch);

    const getAllLocations = () => {
        const allLocs = [];
        branchCategories.forEach(cat => {
            allLocs.push(...getRackSuggestions(cat, currentBranch));
        });
        return [...new Set(allLocs)].sort(); // Unique and Sorted
    };

    // Helper to get Rack Suggestions based on current mode
    const currentSuggestions = !customMode
        ? getRackSuggestions(quickAddForm.category_1_actual || selectedCategory, currentBranch)
        : (selectedCategory ? getRackSuggestions(selectedCategory, currentBranch) : getAllLocations());

    // 🆕 Auto-select Rack if search matches a suggestion (for Barcode Scanners)
    useEffect(() => {
        if (!locationSearch || !dropdownOpen) return;

        const searchUpper = locationSearch.trim().toUpperCase();
        // Check if it's an exact match in current suggestions
        const match = currentSuggestions.find(loc => loc.toUpperCase() === searchUpper);

        if (match) {
            setQuickAddForm(prev => ({ ...prev, rack_location: match }));
            setDropdownOpen(false);
            setLocationSearch('');
        }
    }, [locationSearch, currentSuggestions, dropdownOpen, setQuickAddForm]);

    const isSaveDisabled = isSaving || !quickAddForm.qty || parseFloat(quickAddForm.qty) <= 0 || (selectedReasonOption === t('reasons.newStock') && parseFloat(quickAddForm.qty) <= 0);

    const latestOnSave = useRef(onSave);
    useEffect(() => {
        latestOnSave.current = onSave;
    });

    const playErrorSound = () => {
        const audio = new Audio(notCorrectSound);
        audio.play().catch(e => console.error("Error playing sound:", e));
    };

    // Check if this exact (barcode + rack_location) already exists in current branch inventory
    const existingSameLocationRow = (() => {
        const bc = String(quickAddForm.barcode_no || '').trim();
        const loc = String(quickAddForm.rack_location || '').trim().toUpperCase();
        if (!bc || !loc) return null;
        return allResults.find(
            r => String(r.barcode || '').trim() === bc &&
                 String(r.rackLocation || '').trim().toUpperCase() === loc
        ) || null;
    })();

    const handleSaveClick = () => {
        if (submitLockRef.current || isSaving || isCheckingMaster) return;

        // Validation Checks
        if (!quickAddForm.barcode_no) {
            playErrorSound();
            alert("ກະລຸນາສະແກນບາໂຄດກ່ອນ (Please scan barcode)");
            return;
        }
        if (!isFoundInMaster && !confirmUnlinkedSave) {
            playErrorSound();
            alert("⚠️ ບາໂຄດນີ້ບໍ່ມີໃນ Master Data!\nກະລຸນາກວດສອບສິນຄ້າຕົວຈິງ ແລະ ຕິກຊ່ອງຢືນຢັນສີແດງດ້ານເທິງກ່ອນບັນທຶກ");
            return;
        }
        if (!quickAddForm.qty || parseFloat(quickAddForm.qty) <= 0) {
            playErrorSound();
            alert("ກະລຸນາໃສ່ຈຳນວນທີ່ຖືກຕ້ອງ (Please enter valid quantity)");
            return;
        }
        if (!quickAddForm.rack_location) {
            playErrorSound();
            alert("ກະລຸນາເລືອກໂລເຄຊັ້ນ (Please select a location)");
            return;
        }
        if (existingSameLocationRow) {
            playErrorSound();
            alert(
                `⚠️ ບໍ່ສາມາດເພີ່ມຊ້ຳໄດ້!\nສິນຄ້າ ${quickAddForm.barcode_no} ມີຢູ່ໃນໂລເຄຊັ້ນ ${quickAddForm.rack_location} ແລ້ວ (QTY: ${existingSameLocationRow.qty || 0})\nກະລຸນາໃຊ້ປຸ່ມ "ແກ້ໄຂ" ແຖວເດີມ ຫຼື ເລືອກໂລເຄຊັ້ນອື່ນ`
            );
            return;
        }
        if (!selectedReasonOption) {
            playErrorSound();
            alert("ກະລຸນາເລືອກເຫດຜົນ (Please select a reason)");
            return;
        }
        if (selectedReasonOption === 'Other' && !otherReasonText.trim()) {
            playErrorSound();
            alert("ກະລຸນາລະບຸເຫດຜົນອື່ນໆ (Please specify other reason)");
            return;
        }

        // Synchronous lock to prevent double-click / double-Enter duplicate inserts
        submitLockRef.current = true;
        try {
            if (latestOnSave.current) {
                Promise.resolve(latestOnSave.current()).finally(() => {
                    submitLockRef.current = false;
                });
            } else {
                submitLockRef.current = false;
            }
        } catch (err) {
            submitLockRef.current = false;
            throw err;
        }
    };

    // Prevent bubbled Enter key from opening the modal and immediately triggering save
    const mountTime = useRef(Date.now());
    useEffect(() => {
        mountTime.current = Date.now();
    }, [isOpen]);

    const handleSaveClickRef = useRef(handleSaveClick);
    useEffect(() => {
        handleSaveClickRef.current = handleSaveClick;
    });

    // Global Enter to Save — MUST be before early return to comply with Rules of Hooks
    useEffect(() => {
        const handleGlobalKeyDown = (e) => {
            if (e.key === 'Enter' && isOpen && !dropdownOpen) {
                if (e.repeat || submitLockRef.current) return;
                // Ignore if typing in the barcode scan input or focused on a button (prevents onClick + keydown double-fire)
                if (e.target === scanInputRef.current || e.target?.tagName === 'BUTTON') return;
                // Ignore if the modal just opened (< 300ms) to prevent catching the bubbled Enter key
                if (Date.now() - mountTime.current < 300) return;

                e.preventDefault();
                handleSaveClickRef.current();
            }
        };
        document.addEventListener('keydown', handleGlobalKeyDown);
        return () => document.removeEventListener('keydown', handleGlobalKeyDown);
    }, [isOpen, dropdownOpen]);

    if (!isOpen) return null;

    // Calculate Recommended Locations based on previous scans of this barcode
    const recommendedScannedLocs = quickAddForm.barcode_no
        ? [...new Set(allResults.filter(r => String(r.barcode).trim() === String(quickAddForm.barcode_no).trim() && r.rackLocation).map(r => r.rackLocation))]
        : [];

    const showMissingMasterWarning = !isCheckingMaster && !isFoundInMaster && Boolean(quickAddForm.barcode_no);
    const showLinkedMasterState = !isCheckingMaster && isFoundInMaster && Boolean(quickAddForm.barcode_no);

    return createPortal(
        <div
            className="font-lao"
            style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 99999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            {/* Simple Backdrop */}
            <div
                style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    backgroundColor: 'rgba(0, 0, 0, 0.5)',
                }}
                onClick={!isSaving ? onClose : undefined}
            />

            {/* Container for Side-by-Side Layout */}
            <div className="relative z-10 flex items-start gap-4 max-h-[86vh] px-3 sm:px-0 w-full sm:w-auto justify-center">

                {/* Compact Modal (Matched EditPanel Style + Master Data Status Accent) */}
                <div
                    style={{
                        width: '100%',
                        maxWidth: '480px',
                        backgroundColor: 'white',
                        borderRadius: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        overflow: 'hidden',
                    }}
                    className={`max-h-[86vh] dark:!bg-slate-900 shadow-xl transition-colors ${showMissingMasterWarning
                        ? 'border-2 border-rose-500 dark:border-rose-500'
                        : showLinkedMasterState
                            ? 'border border-emerald-300 dark:border-emerald-800'
                            : 'border border-slate-200 dark:border-slate-800'
                        }`}
                >
                    {/* Top Status Accent Bar */}
                    <div
                        className={`h-1.5 w-full flex-shrink-0 ${isCheckingMaster
                            ? 'bg-slate-300 dark:bg-slate-700 animate-pulse'
                            : showMissingMasterWarning
                                ? 'bg-rose-600'
                                : isTechnoHubMode
                                    ? 'bg-[#3899c8]'
                                    : 'bg-emerald-500'
                            }`}
                    />

                    {/* Header — changes based on TECHNOHUB mode & Master Data status */}
                    <div
                        className={`flex items-center justify-between px-5 py-3.5 border-b flex-shrink-0 transition-colors duration-300 ${isTechnoHubMode
                            ? 'bg-[#3899c8] border-[#2d7ba8]'
                            : showMissingMasterWarning
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                    >
                        <div className="flex items-center gap-3 min-w-0">
                            {isTechnoHubMode ? (
                                /* TECHNOHUB Logo Mode */
                                <div className="flex items-center gap-3">
                                    <img
                                        src={technoHubLogo}
                                        alt="TECHNOHUB"
                                        style={{ mixBlendMode: 'multiply', width: '80px', height: 'auto' }}
                                    />
                                    <div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="bg-white/20 text-white text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider border border-white/30">Scan to Count</span>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500 text-white">
                                                <Link2 size={10} /> Linked Master
                                            </span>
                                        </div>
                                        <p className="text-[10px] text-white/80 font-semibold mt-0.5">⚡ High Value Product — ນັບເທື່ອລະຊິ້ນ</p>
                                    </div>
                                </div>
                            ) : (
                                /* Normal / Missing Master Mode */
                                <>
                                    <div
                                        className={`p-2 rounded-lg text-white shadow-sm flex-shrink-0 ${showMissingMasterWarning ? 'bg-rose-600' : 'bg-emerald-600'
                                            }`}
                                    >
                                        {showMissingMasterWarning ? <ShieldAlert size={18} /> : <Plus size={18} />}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="text-base sm:text-lg font-bold text-slate-800 dark:text-white leading-tight">
                                                {t('quickAdd.title')}
                                            </h3>
                                            {showLinkedMasterState && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/60">
                                                    <Link2 size={11} /> Linked Master
                                                </span>
                                            )}
                                            {showMissingMasterWarning && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-600 text-white tracking-wide">
                                                    <AlertTriangle size={11} /> ບໍ່ມີໃນ MASTER DATA
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                        <button
                            onClick={onClose}
                            disabled={isSaving}
                            className={`p-2 rounded-lg transition-colors disabled:opacity-50 flex-shrink-0 ${isTechnoHubMode
                                ? 'text-white/80 hover:bg-white/10'
                                : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                        >
                            <X size={20} />
                        </button>
                    </div>

                    {/* Compact Content */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 custom-scrollbar">

                        {/* STATE 1: Checking Master Data */}
                        {isCheckingMaster && quickAddForm.barcode_no && (
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center gap-3">
                                <Loader2 className="text-emerald-600 dark:text-emerald-400 animate-spin shrink-0" size={18} />
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                        ກຳລັງກວດສອບ ແລະ ເຊື່ອມຕໍ່ຂໍ້ມູນກັບ Master Data...
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                        Barcode: {quickAddForm.barcode_no}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* STATE 2: Linked with Master Data */}
                        {showLinkedMasterState && (
                            <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/80 dark:bg-emerald-950/30 px-3.5 py-3 flex items-center gap-3">
                                <div className="p-2 rounded-lg bg-emerald-600 text-white shrink-0">
                                    <CheckCircle size={16} />
                                </div>
                                <div className="min-w-0">
                                    <h4 className="text-xs sm:text-sm font-black text-emerald-800 dark:text-emerald-200 leading-tight">
                                        ມີຂໍ້ມູນໃນ Master Data ແລ້ວ
                                    </h4>
                                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300/90 mt-0.5">
                                        ສິນຄ້ານີ້ຖືກຕ້ອງແລ້ວ
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* STATE 3: Prominent Warning Banner when NOT found in Master Data */}
                        {showMissingMasterWarning && (
                            <div className="rounded-xl border-2 border-rose-500 dark:border-rose-500 overflow-hidden shadow-sm">
                                <div className="bg-rose-600 px-3.5 py-2 text-white flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <AlertTriangle size={16} className="shrink-0" />
                                        <span className="text-xs sm:text-sm font-black tracking-wide">
                                            ແຈ້ງເຕືອນສຳຄັນ: ບໍ່ພົບບາໂຄດນີ້ໃນ Master Data!
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/20 text-white shrink-0">
                                        UNLINKED
                                    </span>
                                </div>
                                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 space-y-2.5">
                                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-800">
                                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                            ບາໂຄດທີ່ສະແກນ:
                                        </span>
                                        <span className="font-mono text-sm sm:text-base font-black text-rose-600 dark:text-rose-400 tracking-wider">
                                            {quickAddForm.barcode_no}
                                        </span>
                                    </div>

                                    <div className="space-y-1 text-xs text-rose-800 dark:text-rose-200 font-medium leading-relaxed">
                                        <p>• ບາໂຄດນີ້ <strong>ບໍ່ມີຢູ່ໃນຖານຂໍ້ມູນ Master Data ກາງ</strong> (ອາດສະແກນຜິດ ຫຼື ເປັນບາໂຄດນອກລະບົບ)</p>
                                        <p>• ກະລຸນາກວດສອບຕົວເລກບາໂຄດກັບສິນຄ້າຕົວຈິງໃຫ້ແນ່ໃຈກ່ອນເພີ່ມເຂົ້າສາງຫຼັງຮ້ານ</p>
                                    </div>

                                    <label
                                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors select-none ${confirmUnlinkedSave
                                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200'
                                            : 'bg-white dark:bg-slate-900 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 hover:bg-rose-100/60 dark:hover:bg-rose-900/30'
                                            }`}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={confirmUnlinkedSave}
                                            onChange={(e) => setConfirmUnlinkedSave(e.target.checked)}
                                            className="mt-0.5 h-4 w-4 rounded border-rose-400 text-rose-600 focus:ring-rose-500 shrink-0 cursor-pointer"
                                        />
                                        <span className="text-xs font-bold leading-snug">
                                            ຂ້ອຍກວດສອບສິນຄ້າຕົວຈິງແລ້ວ ຢືນຢັນວ່າຕ້ອງການເພີ່ມບາໂຄດນີ້ (ບໍ່ມີໃນ Master Data)
                                        </span>
                                    </label>
                                </div>
                            </div>
                        )}

                        {/* Item Info Input Group */}
                        <div
                            className={`p-4 rounded-xl border space-y-3 transition-colors ${showMissingMasterWarning
                                ? 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800/80'
                                : showLinkedMasterState
                                    ? 'bg-emerald-50/30 dark:bg-slate-800/60 border-emerald-200 dark:border-emerald-800/60'
                                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                                }`}
                        >
                            <div className="flex justify-between items-center text-xs text-slate-500 gap-2">
                                <span className="font-semibold">{t('quickAdd.itemDetails')}</span>
                                {showLinkedMasterState && (
                                    <span className="text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-700/60 px-2 py-0.5 rounded-md text-[11px] font-bold flex items-center gap-1">
                                        <CheckCircle size={12} /> ເຊື່ອມຕໍ່ Master Data ແລ້ວ
                                    </span>
                                )}
                                {showMissingMasterWarning && (
                                    <span className="text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/50 border border-rose-300 dark:border-rose-700 px-2 py-0.5 rounded-md text-[11px] font-black flex items-center gap-1">
                                        <AlertTriangle size={12} /> ບໍ່ພົບໃນ Master Data
                                    </span>
                                )}
                            </div>

                            {/* Barcode Input */}
                            <div className="relative">
                                <input
                                    type="text"
                                    value={quickAddForm.barcode_no}
                                    readOnly
                                    className={`w-full bg-transparent text-lg font-bold font-mono outline-none cursor-not-allowed select-none ${showMissingMasterWarning
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-slate-700 dark:text-slate-200'
                                        }`}
                                    placeholder="Scan Barcode..."
                                />
                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                    <p className="text-[10px] text-slate-400">{t('quickAdd.barcode')}</p>
                                    <span className="text-[9px] bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300 px-1.5 py-0.5 rounded-sm font-bold tracking-wider">ອ່ານໄດ້ເທົ່ານັ້ນ (Read-only)</span>
                                </div>
                            </div>

                            <div className="h-px bg-slate-200 dark:bg-slate-700 w-full" />

                            {/* Name Input */}
                            <div>
                                <input
                                    type="text"
                                    value={quickAddForm.item_name}
                                    readOnly={isFoundInMaster}
                                    disabled={!isFoundInMaster}
                                    onChange={(e) => setQuickAddForm(prev => ({ ...prev, item_name: e.target.value }))}
                                    className={`w-full bg-transparent text-sm outline-none ${isFoundInMaster
                                        ? 'font-bold text-slate-800 dark:text-slate-100 cursor-default'
                                        : 'font-medium text-rose-600 dark:text-rose-400 placeholder:text-rose-400 dark:placeholder:text-rose-500'
                                        }`}
                                    placeholder={
                                        isCheckingMaster
                                            ? 'ກຳລັງດຶງຊື່ສິນຄ້າ...'
                                            : isFoundInMaster
                                                ? t('quickAdd.itemName')
                                                : '— ບໍ່ມີຊື່ສິນຄ້າ (ບໍ່ພົບຂໍ້ມູນໃນ Master Data) —'
                                    }
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                    {showLinkedMasterState
                                        ? `${t('quickAdd.itemName')} · ດຶງຂໍ້ມູນຈາກ Master Data`
                                        : t('quickAdd.itemName')}
                                </p>
                            </div>
                        </div>

                        {/* Quantity Section — Normal or TECHNOHUB Scan-to-Count */}
                        {isTechnoHubMode ? (
                            <div className="rounded-xl border-2 border-sky-300 dark:border-sky-700 overflow-hidden shadow-sm">
                                {/* TECHNOHUB Header */}
                                <div className="flex items-center gap-2 px-4 py-2.5 bg-[#3899c8] text-white border-b border-[#2d7ba8]">
                                    <Zap size={14} className="shrink-0" />
                                    <span className="text-xs font-black uppercase tracking-wider">TECHNOHUB — Scan-to-Count Mode</span>
                                    <span className="ml-auto text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-bold">High Value</span>
                                </div>

                                <div className="p-4 space-y-3 bg-sky-50 dark:bg-sky-950/20">
                                    {/* Count Display */}
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <Hash size={16} className="text-[#3899c8]" />
                                            <span className="text-xs font-bold text-sky-700 dark:text-sky-300">ຈຳນວນທີ່ສະແກນ</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <div className="text-4xl font-black text-[#3899c8] dark:text-sky-400 tabular-nums min-w-[3rem] text-right">
                                                {quickAddForm.qty}
                                            </div>
                                            <span className="text-xs text-sky-400 font-bold">ຊິ້ນ</span>
                                        </div>
                                    </div>

                                    {/* Scan Input */}
                                    <div className="relative">
                                        <ScanLine size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-sky-400" />
                                        <input
                                            ref={scanInputRef}
                                            type="text"
                                            value={scanInput}
                                            onChange={(e) => setScanInput(e.target.value.replace(/\s+/g, ''))}
                                            onKeyDown={(e) => {
                                                if (e.key === ' ') e.preventDefault();
                                                if (e.key === 'Enter') {
                                                    const scanned = scanInput.trim();
                                                    if (scanned === String(quickAddForm.barcode_no).trim()) {
                                                        setScanLog(prev => [...prev, new Date()]);
                                                        setQuickAddForm(prev => ({ ...prev, qty: prev.qty + 1 }));
                                                        setScanInput('');
                                                    } else {
                                                        // Wrong barcode — flash red briefly
                                                        setScanInput('❌ ບາໂຄດບໍ່ຕົງ!');
                                                        setTimeout(() => setScanInput(''), 1000);
                                                    }
                                                    e.preventDefault();
                                                }
                                            }}
                                            placeholder="ສະແກນ Barcode ຊ້ຳ (+1 ຕໍ່ຄັ້ງ)..."
                                            autoFocus
                                            className="w-full pl-9 pr-3 py-2.5 text-sm font-mono font-bold bg-white dark:bg-slate-800 border-2 border-sky-200 dark:border-sky-800 rounded-lg outline-none focus:border-[#3899c8] focus:ring-2 focus:ring-sky-500/20 transition-all placeholder:text-slate-300 placeholder:font-normal shadow-sm"
                                        />
                                    </div>

                                    {/* Scan Log */}
                                    {scanLog.length > 0 && (
                                        <div className="max-h-28 overflow-y-auto space-y-1 custom-scrollbar">
                                            <div className="text-[10px] font-bold text-sky-500 uppercase tracking-widest mb-1.5">ປະຫວັດການສະແກນ ({scanLog.length} ຄັ້ງ)</div>
                                            {[...scanLog].reverse().map((ts, i) => (
                                                <div key={i} className="flex items-center justify-between px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-lg border border-sky-100 dark:border-sky-900/50 shadow-sm">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-4 h-4 rounded-full bg-[#3899c8] text-white text-[9px] font-black flex items-center justify-center">{scanLog.length - i}</div>
                                                        <span className="text-xs text-sky-700 dark:text-sky-300 font-mono">{quickAddForm.barcode_no}</span>
                                                    </div>
                                                    <span className="text-[10px] text-slate-400">{ts.toLocaleTimeString('lo-LA')}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}

                                    {/* Undo Last Scan */}
                                    {scanLog.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setScanLog(prev => prev.slice(0, -1));
                                                setQuickAddForm(prev => ({ ...prev, qty: Math.max(0, prev.qty - 1) }));
                                            }}
                                            className="flex items-center gap-1.5 text-[11px] font-bold text-rose-500 hover:text-rose-600 transition-colors"
                                        >
                                            <Trash2 size={11} /> ຍົກເລີກການສະແກນຄັ້ງລ່າສຸດ
                                        </button>
                                    )}

                                    {/* 🆕 DC hint — only when New Stock In OR First-time record */}
                                    {(selectedReasonOption === t('reasons.newStock') || selectedReasonOption === t('reasons.firstTimeRecord')) && (
                                        <p className="text-[10px] text-violet-500 font-bold mt-2 text-center animate-in fade-in duration-200 bg-violet-50 dark:bg-violet-900/20 py-1.5 rounded-lg border border-violet-100 dark:border-violet-900">
                                            ⚡ ຈຳນວນນີ້ຈະລຸດ QTY DC ອັດຕະໂນມັດ (DC ເຫຼືອ: {dcQty})
                                        </p>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div className="p-4 rounded-lg border-2 border-slate-200 dark:border-slate-800 space-y-3">
                                <div className="flex items-center gap-2">
                                    <Database size={16} className="text-emerald-500" />
                                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">{t('quickAdd.quantity')}</p>
                                </div>

                                <div className="relative">
                                    <input
                                        type="number"
                                        value={quickAddForm.qty === 0 ? '' : quickAddForm.qty}
                                        onChange={(e) => {
                                            const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                                            setQuickAddForm(prev => ({ ...prev, qty: val }));
                                        }}
                                        placeholder="0"
                                        className="w-full p-3 bg-slate-50 dark:bg-slate-800 border-2 border-emerald-100 dark:border-emerald-900/50 rounded-xl text-3xl font-bold text-emerald-600 dark:text-emerald-400 text-center outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all placeholder:text-slate-300 number-input-no-arrows"
                                    />
                                    <p className="text-[10px] text-slate-400 mt-2 text-center">{t('quickAdd.identifyQty')}</p>

                                    {/* 🆕 DC hint — only when New Stock In OR First-time record */}
                                    {(selectedReasonOption === t('reasons.newStock') || selectedReasonOption === t('reasons.firstTimeRecord')) && (
                                        <p className="text-[10px] text-violet-500 font-bold mt-2 text-center animate-in fade-in duration-200">
                                            ⚡ ຈຳນວນນີ້ຈະລຸດ QTY DC ອັດຕະໂນມັດ (DC ເຫຼືອ: {dcQty})
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Location Section (CUSTOM DROPDOWN) */}
                        <div>
                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2 flex items-center gap-1.5">
                                <MapPin size={14} className="text-emerald-500" />
                                {t('quickAdd.targetLocation')}
                                {customMode && <span className="text-[10px] text-emerald-500 font-normal">{t('quickAdd.customMode')}</span>}
                            </p>

                            {/* Recommended Locations Chips */}
                            {recommendedScannedLocs.length > 0 && (
                                <div className="mb-3">
                                    <div className="flex items-center gap-1.5 mb-1.5 text-[10px] uppercase font-bold text-amber-500">
                                        <Sparkles size={10} /> ໂລເຄຊັ້ນແນະນຳ (ເຄີຍສະແກນແລ້ວ)
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {recommendedScannedLocs.map(loc => (
                                            <button
                                                key={`rec-${loc}`}
                                                onClick={() => {
                                                    setQuickAddForm(prev => ({ ...prev, rack_location: loc }));
                                                }}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${quickAddForm.rack_location === loc
                                                    ? 'bg-amber-100 border-amber-300 text-amber-700 dark:bg-amber-900/40 dark:border-amber-700 dark:text-amber-400'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300 hover:bg-amber-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-amber-600/50 dark:hover:bg-amber-900/20'}`}
                                            >
                                                {loc}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Recently Used Racks (History) */}
                            {recentRacks.length > 0 && (
                                <div className="mb-3">
                                    <div className="flex items-center gap-1.5 mb-1.5 text-[10px] uppercase font-bold text-slate-400">
                                        <Zap size={10} className="text-emerald-500" /> ໂລເຄຊັ້ນທີ່ໃຊ້ຫຼ້າສຸດ (History)
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {recentRacks.map(loc => (
                                            <button
                                                key={`recent-${loc}`}
                                                onClick={() => {
                                                    setQuickAddForm(prev => ({ ...prev, rack_location: loc }));
                                                }}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${quickAddForm.rack_location === loc
                                                    ? 'bg-emerald-100 border-emerald-300 text-emerald-700 dark:bg-emerald-900/40 dark:border-emerald-700 dark:text-emerald-400'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:border-amber-300 hover:bg-amber-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:border-emerald-600/50 dark:hover:bg-amber-900/20'}`}
                                            >
                                                {loc}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="flex gap-2" ref={dropdownRef}>
                                {/* CUSTOM SELECT TRIGGER */}
                                <div
                                    className={`flex-1 relative cursor-pointer select-none`}
                                    onClick={() => setDropdownOpen(!dropdownOpen)}
                                >
                                    <div className={`w-full py-2.5 px-3 flex items-center justify-between text-sm font-medium bg-white dark:bg-slate-800 border ${dropdownOpen ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-700'} rounded-lg transition-all`}>
                                        <span className={quickAddForm.rack_location || selectedCategory ? 'text-slate-800 dark:text-white' : 'text-slate-400'}>
                                            {customMode && viewingCategories
                                                ? t('quickAdd.selectCategory')
                                                : (customMode && !viewingCategories && !quickAddForm.rack_location)
                                                    ? (selectedCategory ? `${t('quickAdd.selectLocationIn')} ${selectedCategory}...` : t('quickAdd.selectLocationAll'))
                                                    : (quickAddForm.rack_location || t('quickAdd.selectLocationPlaceholder'))
                                            }
                                        </span>
                                        <ChevronDown size={16} className={`text-slate-400 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
                                    </div>

                                    {/* CUSTOM DROPDOWN MENU */}
                                    {dropdownOpen && (
                                        <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl max-h-60 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-100 flex flex-col">
                                            {/* Search Input */}
                                            <div className="p-2 border-b border-slate-100 dark:border-slate-700 sticky top-0 bg-white dark:bg-slate-800 z-20 flex-shrink-0">
                                                <input
                                                    type="text"
                                                    value={locationSearch}
                                                    onChange={(e) => setLocationSearch(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                            e.preventDefault();
                                                            const searchUpper = locationSearch.trim().toUpperCase();
                                                            const filtered = currentSuggestions.filter(loc => !searchUpper || loc.toUpperCase().includes(searchUpper));
                                                            const exactMatch = filtered.find(loc => loc.toUpperCase() === searchUpper);

                                                            if (exactMatch) {
                                                                setQuickAddForm(prev => ({ ...prev, rack_location: exactMatch }));
                                                                setDropdownOpen(false);
                                                                setLocationSearch('');
                                                            } else if (filtered.length > 0) {
                                                                setQuickAddForm(prev => ({ ...prev, rack_location: filtered[0] }));
                                                                setDropdownOpen(false);
                                                                setLocationSearch('');
                                                            }
                                                            // Removed manual creation: do not allow setting arbitrary location
                                                        }
                                                    }}
                                                    placeholder="🔍 ຄົ້ນຫາ Location..."
                                                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-md outline-none focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400/30 transition-all"
                                                    autoFocus
                                                    onClick={(e) => e.stopPropagation()}
                                                />
                                            </div>
                                            <div className="overflow-y-auto flex-1">

                                                {/* State 1: Custom Mode - Select Category (Only if VIEWING CATEGORIES) */}
                                                {customMode && viewingCategories && (
                                                    <>
                                                        <div
                                                            className="px-3 py-2 text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/40 sticky top-0 z-10 border-b border-emerald-100 flex items-center gap-2"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setViewingCategories(false); // Back to All Locations
                                                            }}
                                                        >
                                                            <ChevronDown size={14} className="rotate-90" />
                                                            {t('quickAdd.backToAll')}
                                                        </div>

                                                        <div className="px-3 py-2 text-xs font-bold text-slate-400 bg-slate-50 dark:bg-slate-800/50 border-b dark:border-slate-700">
                                                            {t('quickAdd.selectCategoryFilter')}
                                                        </div>

                                                        {branchCategories.map(cat => (
                                                            <div
                                                                key={cat}
                                                                className="px-3 py-2.5 text-sm hover:bg-emerald-50 dark:hover:bg-emerald-900/20 cursor-pointer flex items-center gap-2 group transition-colors"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setSelectedCategory(cat);
                                                                    setViewingCategories(false); // Switch to Location View
                                                                    // Logic: Set Category 1/2 to NULL
                                                                    setQuickAddForm(prev => ({ ...prev, category_1_actual: '', category_2_actual: '' }));
                                                                }}
                                                            >
                                                                <span className="group-hover:text-emerald-600 dark:group-hover:text-emerald-400">📦 {cat}</span>
                                                                <ChevronRight size={14} className="ml-auto text-slate-300 group-hover:text-emerald-500" />
                                                            </div>
                                                        ))}
                                                    </>
                                                )}

                                                {/* State 2: Select Location (Normal, or Custom All, or Custom Filtered) */}
                                                {(!customMode || (customMode && !viewingCategories)) && (
                                                    <>
                                                        {/* Custom Mode Header Actions */}
                                                        {customMode && (
                                                            <div className="sticky top-0 z-10">
                                                                {/* If Filtered by Category -> Show Back to All */}
                                                                {selectedCategory && (
                                                                    <div
                                                                        className="px-3 py-2 text-xs font-bold text-rose-500 bg-rose-50 dark:bg-rose-900/20 cursor-pointer hover:bg-rose-100 dark:hover:bg-rose-900/40 border-b border-rose-100 flex items-center gap-2"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setSelectedCategory(''); // Clear Filter
                                                                            // Show All Locations again
                                                                        }}
                                                                    >
                                                                        <X size={12} /> {t('quickAdd.clearFilter')} ({selectedCategory})
                                                                    </div>
                                                                )}

                                                                {/* Filter Button (To Category View) */}
                                                                <div
                                                                    className="px-3 py-2 text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border-b border-emerald-100 flex items-center justify-between"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setViewingCategories(true); // Switch to Category View
                                                                    }}
                                                                >
                                                                    <span className="flex items-center gap-2"><Database size={12} /> {selectedCategory ? t('quickAdd.changeCategory') : t('quickAdd.customSelf')}</span>
                                                                    <ChevronRight size={12} />
                                                                </div>
                                                            </div>
                                                        )}



                                                        {(() => {
                                                            const filtered = currentSuggestions.filter(loc => !locationSearch || loc.toUpperCase().includes(locationSearch.toUpperCase()));

                                                            return (
                                                                <>
                                                                    {filtered.length > 0 ? (
                                                                        filtered.map(loc => {
                                                                            const count = allResults.filter(r => r.rackLocation === loc).length;
                                                                            return (
                                                                                <div
                                                                                    key={loc}
                                                                                    className={`px-3 py-2.5 text-sm cursor-pointer flex items-center justify-between ${quickAddForm.rack_location === loc ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 font-medium' : 'hover:bg-slate-50 dark:hover:bg-slate-700/50'}`}
                                                                                    onClick={() => {
                                                                                        setQuickAddForm(prev => ({ ...prev, rack_location: loc }));
                                                                                        setDropdownOpen(false);
                                                                                        setLocationSearch('');
                                                                                    }}
                                                                                >
                                                                                    <span>{loc}</span>
                                                                                    {count > 0 && <span className="text-[10px] bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded-full text-slate-500">{count} SKU</span>}
                                                                                </div>
                                                                            );
                                                                        })
                                                                    ) : (
                                                                        <div className="px-3 py-4 text-center text-sm text-slate-400 italic">
                                                                            {locationSearch ? `ບໍ່ພົບ "${locationSearch}"` : t('quickAdd.noLocationsFound')}<br />
                                                                            <span className="text-xs">{t('quickAdd.tryCustomMode')}</span>
                                                                        </div>
                                                                    )}
                                                                </>
                                                            );
                                                        })()}

                                                        {/* Start Custom Mode Option (Only in Normal Mode) */}
                                                        {!customMode && (
                                                            <div
                                                                className="border-t border-slate-100 dark:border-slate-700 mt-1 pt-1"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setCustomMode(true);
                                                                    setSelectedCategory('');
                                                                    setViewingCategories(false); // Default to ALL LOCATIONS view
                                                                    setDropdownOpen(true);
                                                                }}
                                                            >
                                                                <div className="px-3 py-2.5 text-sm text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 cursor-pointer flex items-center gap-2 font-medium">
                                                                    <CornerDownRight size={14} />
                                                                    {t('quickAdd.customOption')}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        if (quickAddForm.rack_location) {
                                            setLocalInspectedLocation(localInspectedLocation === quickAddForm.rack_location ? null : quickAddForm.rack_location);
                                        }
                                    }}
                                    disabled={!quickAddForm.rack_location}
                                    className={`px-3 py-2.5 rounded-lg transition-colors border ${localInspectedLocation ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 border-emerald-200 dark:border-emerald-800' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 border-transparent disabled:opacity-50'}`}
                                >
                                    <Eye size={18} />
                                </button>
                            </div>

                            {existingSameLocationRow && (
                                <div className="mt-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-start gap-2 text-rose-700 dark:text-rose-300">
                                    <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                                    <div className="text-[11px] font-bold leading-snug">
                                        ສິນຄ້ານີ້ມີຢູ່ໃນໂລເຄຊັ້ນ <span className="font-mono underline">{quickAddForm.rack_location}</span> ແລ້ວ (QTY ປັດຈຸບັນ: {existingSameLocationRow.qty || 0}) — ກະລຸນາໃຊ້ປຸ່ມ "ແກ້ໄຂ" ແທນການເພີ່ມໃໝ່ ຫຼື ເລືອກໂລເຄຊັ້ນອື່ນ
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Category Display (Compact & Read-Only / Auto-filled) */}
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <p className="text-xs text-slate-500 mb-1.5 flex items-center justify-between">
                                    <span>{t('results.category1')}</span>
                                    {showLinkedMasterState && quickAddForm.category_1_actual && (
                                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">Master</span>
                                    )}
                                </p>
                                <div className={`px-3 py-2 border rounded-lg ${isFoundInMaster ? 'bg-emerald-50/40 dark:bg-slate-800/80 border-emerald-200 dark:border-emerald-900/60 cursor-not-allowed' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'}`}>
                                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                        {quickAddForm.category_1_actual || '-'}
                                    </span>
                                </div>
                            </div>
                            <div>
                                <p className="text-xs text-slate-500 mb-1.5 flex items-center justify-between">
                                    <span>{t('results.category2')}</span>
                                    {showLinkedMasterState && quickAddForm.category_2_actual && (
                                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400">Master</span>
                                    )}
                                </p>
                                <div className={`px-3 py-2 border rounded-lg ${isFoundInMaster ? 'bg-emerald-50/40 dark:bg-slate-800/80 border-emerald-200 dark:border-emerald-900/60 cursor-not-allowed' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'}`}>
                                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                                        {quickAddForm.category_2_actual || '-'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Reason/Remarks Dropdown */}
                        <div className="p-3 rounded-lg bg-orange-50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/30">
                            <div className="flex items-center justify-between mb-2">
                                <div className="flex items-center gap-1.5">
                                    <Info size={14} className="text-joah-orange" />
                                    <span className="text-xs font-semibold text-joah-orange">{t('quickAdd.reasonPrompt')}</span>
                                </div>
                                <span className="text-[9px] font-semibold text-rose-500">Required</span>
                            </div>
                            <select
                                value={selectedReasonOption}
                                onChange={(e) => setSelectedReasonOption(e.target.value)}
                                className="w-full py-2 px-3 text-sm font-medium bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-800/50 rounded-lg focus:border-joah-orange outline-none"
                            >
                                <option value="">{t('quickAdd.selectReason')}</option>
                                <option value={t('reasons.newStock')}>{t('reasons.newStock')}</option>
                                <option value={t('reasons.stockOut')}>{t('reasons.stockOut')}</option>
                                <option value={t('reasons.actualCount')}>{t('reasons.actualCount')}</option>
                                <option value={t('reasons.noSpace')}>{t('reasons.noSpace')}</option>
                                <option value={t('reasons.actualLocation')}>{t('reasons.actualLocation')}</option>
                                <option value={t('reasons.defective')}>{t('reasons.defective')}</option>
                                <option value={t('reasons.supplyChainDelay')}>{t('reasons.supplyChainDelay')}</option>
                                <option value={t('reasons.itemAtFront')}>{t('reasons.itemAtFront')}</option>
                                <option value={t('reasons.checkList')}>{t('reasons.checkList')}</option>
                                <option value="Other">{t('reasons.other')}</option>
                            </select>

                            {/* Conditional Other Reason Input */}
                            {selectedReasonOption === 'Other' && (
                                <div className="mt-2 animate-in fade-in slide-in-from-top-1 duration-200">
                                    <input
                                        type="text"
                                        value={otherReasonText}
                                        onChange={(e) => setOtherReasonText(e.target.value)}
                                        placeholder={t('quickAdd.otherReasonPlaceholder')}
                                        className="w-full py-2 px-3 text-sm bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-800 custom-input-focus rounded-lg outline-none"
                                        autoFocus
                                    />
                                </div>
                            )}
                        </div>

                        {/* Verifier */}
                        <div>
                            <p className="text-xs text-slate-500 mb-1.5">{t('results.verifier')}</p>
                            <div className="flex items-center gap-2 px-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                                <User size={16} className="text-slate-400" />
                                <input
                                    type="text"
                                    value={localStorage.getItem('joah_employee_name') || 'Unknown Staff'}
                                    readOnly
                                    className="flex-1 bg-transparent text-sm font-medium text-slate-500 outline-none"
                                />
                            </div>
                        </div>

                    </div>

                    {/* Compact Footer */}
                    <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/30 grid grid-cols-2 gap-3 flex-shrink-0">
                        <button
                            onClick={onClose}
                            disabled={isSaving}
                            className="px-4 py-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
                        >
                            {t('quickAdd.cancel')}
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveClick}
                            disabled={isSaving || isCheckingMaster || Boolean(existingSameLocationRow)}
                            className={`px-4 py-2.5 rounded-lg text-sm font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${existingSameLocationRow
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-800'
                                : showMissingMasterWarning
                                    ? confirmUnlinkedSave
                                        ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm'
                                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-800 hover:bg-rose-200/70'
                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                                }`}
                        >
                            {isSaving || isCheckingMaster ? (
                                <Loader2 className="animate-spin" size={16} />
                            ) : existingSameLocationRow || showMissingMasterWarning ? (
                                <AlertTriangle size={16} />
                            ) : (
                                <Save size={16} />
                            )}
                            <span>
                                {isCheckingMaster
                                    ? 'ກຳລັງກວດສອບ...'
                                    : isSaving
                                        ? t('quickAdd.saving')
                                        : existingSameLocationRow
                                            ? 'ມີໃນໂລເຄຊັ້ນນີ້ແລ້ວ'
                                            : showMissingMasterWarning
                                                ? (confirmUnlinkedSave ? 'ຢືນຢັນເພີ່ມ (ບໍ່ມີ Master)' : 'ຕິກຢືນຢັນກ່ອນບັນທຶກ')
                                                : t('quickAdd.save')}
                            </span>
                        </button>
                    </div>

                </div>

                {/* ATTACHED LOCATION INSPECTOR (Side Panel) */}
                {localInspectedLocation && (
                    <LocationInspector
                        inspectedLocation={localInspectedLocation}
                        onClose={() => setLocalInspectedLocation(null)}
                        allResults={allResults}
                        className="w-80 max-h-[85vh] shadow-2xl border border-slate-200 dark:border-slate-800 rounded-xl flex-shrink-0"
                    />
                )}
            </div>
        </div>,
        document.body
    );
};

export default QuickAddPanel;
