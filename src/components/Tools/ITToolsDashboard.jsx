import React, { useState, useEffect, useCallback } from 'react';
import {
  FileSpreadsheet,
  Play,
  Activity,
  Clock,
  ChevronRight,
  X,
  Search,
  Database,
  Camera,
  Sparkles,
  Award,
  Users,
  ShieldCheck,
  Scissors,
} from 'lucide-react';
import ITOpIcon from '../../assets/Icons_AppJoah/it_oparationIcon.webp';
import VisualLensCardImg from '../../assets/Icons_AppJoah/VisualLensSearch_card_image.webp';
import imgManagerEval from '../../assets/Icons_AppJoah/manager_evaluation_retail_lao.webp';
import ManagerVoteSummaryModal from './ManagerVoteSummaryModal';
import EmployeeManagerModal from './EmployeeManagerModal';
import DeleteRequestApprovalModal from './DeleteRequestApprovalModal';
import WarehouseBulkCleanupModal from './WarehouseBulkCleanupModal';
import { supabase } from '../../utils/supabaseClient';

const IT_SERVICES = [
  {
    id: 'warehouse-bulk-cleanup',
    title: 'ຕັດສະຕ໋ອກ & ລຶບໂລເຄຊັ້ນຫຼັງສາງຈາກ Excel (Bulk Cleanup)',
    category: 'DATA MANAGEMENT',
    badge: 'BACKUP + ROLLBACK',
    badgeColor: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    icon: Scissors,
    iconColor: 'text-amber-600 dark:text-amber-400',
    iconBg: 'bg-amber-100 dark:bg-amber-950/60',
    desc: 'ນຳເຂົ້າໄຟລ໌ Excel ເພື່ອຕັດຈຳນວນ ຫຼື ລຶບບາໂຄດໃນ location_inventory ສະເພາະສາຂາ ແລະ ໂລເຄຊັ້ນທີ່ຕົງກັນ: ຖ້າ DB ≤ Excel ລຶບແຖວອອກ / ຖ້າ DB > Excel ຫັກສະເພາະຈຳນວນ ພ້ອມ Preview, Backup Excel ແລະ ກູ້ຄືນ Rollback.',
    metrics: [
      { label: 'Target', val: 'location_inventory' },
      { label: 'Safety', val: 'Dry-Run + Rollback' },
      { label: 'Match', val: 'Branch+BC+Rack' }
    ],
    tags: ['Excel Import', 'Bulk Deduct', 'Safe Delete', 'Backup Snapshot', 'Rollback'],
    isReady: true
  },
  {
    id: 'delete-request-approval',
    title: 'ອະນຸມັດຄຳຂໍແຈ້ງລຶບໂລເຄຊັ້ນ (Location Delete Queue)',
    category: 'DATA AUDIT',
    badge: 'APPROVAL QUEUE',
    badgeColor: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    icon: ShieldCheck,
    iconColor: 'text-rose-600 dark:text-rose-400',
    iconBg: 'bg-rose-100 dark:bg-rose-950/60',
    desc: 'ກວດສອບຄຳຂໍແຈ້ງລຶບໂລເຄຊັ້ນສິນຄ້າທີ່ພະນັກງານໜ້າຮ້ານສົ່ງເຂົ້າມາ (ແທນການແຄັບຮູບສົ່ງແຊັດ): ເບິ່ງສາຂາ, ໂລເຄຊັ້ນ, ເຫດຜົນ, ຜູ້ແຈ້ງ ແລະ ກົດ Approve ລຶບອອກຈາກ store_inventory ພ້ອມບັນທຶກປະຫວັດອັດຕະໂນມັດ.',
    metrics: [
      { label: 'Target', val: 'store_inventory' },
      { label: 'Actions', val: 'Approve / Reject' },
      { label: 'Audit', val: 'Auto History' }
    ],
    tags: ['Delete Request', 'Approval Queue', 'Store Front', 'Realtime', 'Bulk Approve'],
    isReady: true
  },
  {
    id: 'employee-manager',
    title: 'ຈັດການບັນຊີພະນັກງານ (Employee Account Manager)',
    category: 'EVALUATION & HR',
    badge: 'ACCOUNT & HR',
    badgeColor: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800',
    icon: Users,
    iconColor: 'text-cyan-600 dark:text-cyan-400',
    iconBg: 'bg-cyan-100 dark:bg-cyan-950/60',
    desc: 'ຈັດການຂໍ້ມູນພະນັກງານໃນຕາຕະລາງ employees ຄົບວົງຈອນ: ສະໝັກໄອດີໃໝ່, ແກ້ໄຂຊື່/ສິດ/ແຜນກ, ຍ້າຍສາຂາ (ລາຍຄົນ ຫຼື ແບບກຸ່ມ), ປ່ຽນລະຫັດຜ່ານ ແລະ ລຶບບັນຊີພະນັກງານ.',
    metrics: [
      { label: 'Target', val: 'employees' },
      { label: 'Actions', val: 'CRUD + Pass' },
      { label: 'Transfer', val: 'Single / Bulk' }
    ],
    tags: ['Employee ID', 'Reset Password', 'Branch Transfer', 'Register', 'Delete Account'],
    isReady: true
  },
  {
    id: 'manager-vote-summary',
    title: 'ສະຫຼຸບຜົນໂຫວດ Manager & ລາຍລະອຽດຜູ້ໂຫວດ (GM / HQ)',
    category: 'EVALUATION & HR',
    badge: 'GM CONFIDENTIAL',
    badgeColor: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    coverImage: imgManagerEval,
    icon: Award,
    iconColor: 'text-amber-500 dark:text-amber-400',
    iconBg: 'bg-amber-100 dark:bg-amber-950/60',
    desc: 'ໜ້າສະຫຼຸບຜົນການໂຫວດ ແລະ ປະເມີນຜູ້ຈັດການສາຂາທັງໝົດ: ເບິ່ງຄະແນນດາວສະເລ່ຍລວມແຕ່ລະສາຂາ, ຄະແນນຍ່ອຍ 6 ດ້ານ, ຂໍ້ສະເໜີແນະ/ຄຳເຫັນ ແລະ ກວດສອບລາຍລະອຽດຜູ້ໂຫວດ (Voter ID / Name) ຢ່າງລະອຽດ ສຳລັບ GM ແລະ ຜູ້ບໍລິຫານ.',
    metrics: [
      { label: 'Evaluation', val: '6 Criteria + Star' },
      { label: 'Voter Check', val: 'ID & Role Match' },
      { label: 'Access', val: 'GM & HQ Only' }
    ],
    tags: ['Manager Vote', 'GM Portal', 'Voter Identity', 'Branch Rating', 'Confidential'],
    isReady: true
  },
  {
    id: 'barcode-inspector',
    title: 'Barcode & Inventory Integrity Inspector',
    category: 'DATA AUDIT',
    badge: 'ACTIVE TOOL',
    badgeColor: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    icon: FileSpreadsheet,
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    iconBg: 'bg-emerald-100 dark:bg-emerald-950/60',
    desc: 'ກວດສອບບາໂຄ້ດຜິດປົກກະຕິ, ບາໂຄ້ດບໍ່ຄົບ 13 ຫຼັກ, ອັກຂະລະແປກປອມ ໃນຄັງສາງ (location_inventory) ແລະ ໜ້າຮ້ານ (store_inventory) ແຍກຕາມສາຂາ ພ້ອມ Export Excel ໃຫ້ສາຂາກວດກາ.',
    metrics: [
      { label: 'Scope', val: 'WH & Store Front' },
      { label: 'Branches', val: '6 ສາຂາ' },
      { label: 'Status', val: '100%' }
    ],
    tags: ['EAN-13 Audit', 'Branch Filter', 'Excel Export', 'Auto-Whitelist'],
    isReady: true
  },
  {
    id: 'employee-activity',
    title: 'Employee Activity & Movement Log',
    category: 'MONITORING',
    badge: 'ACTIVE TOOL',
    badgeColor: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    icon: Activity,
    iconColor: 'text-indigo-600 dark:text-indigo-400',
    iconBg: 'bg-indigo-100 dark:bg-indigo-950/60',
    desc: 'ຕິດຕາມການເຄື່ອນໄຫວຂອງພະນັກງານໃນລະບົບ: ໃຜ ແກ້ໄຂສິນຄ້າໃດ, ເວລາໃດ, ສາຂາໃດ — ດຶງຂໍ້ມູນຈາກ inventory_history ແລະ store_inventory_history ເພື່ອກວດສອບ Accountability ຂອງພະນັກງານແຕ່ລະຄົນ.',
    metrics: [
      { label: 'Data Source', val: 'History Tables' },
      { label: 'Tracked Fields', val: 'Qty, Rack, Cat' },
      { label: 'Filter By', val: 'Branch / Staff' }
    ],
    tags: ['updated_by Tracking', 'Branch Filter', 'Staff Audit', 'Change History'],
    isReady: true
  },
  {
    id: 'master-data-import',
    title: 'Master Data Excel Importer',
    category: 'DATA MANAGEMENT',
    badge: 'ACTIVE TOOL',
    badgeColor: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300 border-teal-200 dark:border-teal-800',
    icon: Database,
    iconColor: 'text-teal-600 dark:text-teal-400',
    iconBg: 'bg-teal-100 dark:bg-teal-950/60',
    desc: 'ອັບໂຫຼດຂໍ້ມູນສິນຄ້າ Master Data ຈາກໄຟລ໌ Excel/CSV ເຂົ້າສູ່ຖານຂໍ້ມູນ Supabase (ຕາຕະລາງ master_data) ແຍກຕາມສາຂາ ພ້ອມກວດສອບ Barcode ຊ້ຳຊ້ອນ ແລະ Auto Upsert.',
    metrics: [
      { label: 'Target', val: 'master_data' },
      { label: 'Key', val: 'barcode + branch' },
      { label: 'Format', val: '.xlsx / .csv' }
    ],
    tags: ['Excel Import', 'Supabase Upsert', 'Branch Filter', 'Store Sync'],
    isReady: true
  },
  {
    id: 'visual-lens-search',
    title: 'Visual Product Search (Joah Lens)',
    category: 'AI & SEARCH',
    badge: 'AI LENS READY',
    badgeColor: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 border-violet-200 dark:border-violet-800',
    coverImage: VisualLensCardImg,
    icon: Camera,
    iconColor: 'text-violet-600 dark:text-violet-400',
    iconBg: 'bg-violet-100 dark:bg-violet-950/60',
    desc: 'ຄົ້ນຫາສິນຄ້າດ້ວຍຮູບພາບອັດສະລິຍະ: ຖ່າຍຮູບສິນຄ້າ ຫຼື ເລືອກຮູບເພື່ອ Match ກັບຖານຂໍ້ມູນສິນຄ້າໃນລະບົບອັດຕະໂນມັດ ໂດຍບໍ່ຕ້ອງສະແກນບາໂຄ້ດ.',
    metrics: [
      { label: 'Bucket', val: 'product-images' },
      { label: 'Engine', val: 'Visual Match' },
      { label: 'Input', val: 'Live Cam / Upload' }
    ],
    tags: ['Google Lens Style', 'Supabase Bucket', 'Live Camera', 'Visual Match'],
    isReady: true
  }
];

export default function ITToolsDashboard({ onBack, onLaunchTool, user }) {
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showManagerVoteSummary, setShowManagerVoteSummary] = useState(false);
  const [showEmployeeManager, setShowEmployeeManager] = useState(false);
  const [showDeleteApproval, setShowDeleteApproval] = useState(false);
  const [showWarehouseBulkCleanup, setShowWarehouseBulkCleanup] = useState(false);
  const [pendingDeleteCount, setPendingDeleteCount] = useState(0);

  const fetchPendingDeleteCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('location_delete_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');

      if (!error && typeof count === 'number') {
        setPendingDeleteCount(count);
      }
    } catch {
      // Ignore if table not yet created
    }
  }, []);

  useEffect(() => {
    fetchPendingDeleteCount();
    const channel = supabase
      .channel('it_hub_delete_requests_count')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'location_delete_requests' },
        () => {
          fetchPendingDeleteCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchPendingDeleteCount]);

  const isHQ = user?.role === 'HQ';
  const categories = ['ALL', 'EVALUATION & HR', 'DATA AUDIT', 'MONITORING', 'DATA MANAGEMENT', 'AI & SEARCH'];

  const filteredServices = IT_SERVICES.filter(service => {

    if (selectedCategory !== 'ALL' && service.category !== selectedCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = service.title.toLowerCase().includes(q);
      const matchDesc = service.desc.toLowerCase().includes(q);
      const matchTag = service.tags.some(t => t.toLowerCase().includes(q));
      if (!matchTitle && !matchDesc && !matchTag) return false;
    }
    return true;
  });

  const handleLaunch = (toolId) => {
    if (toolId === 'warehouse-bulk-cleanup') {
      setShowWarehouseBulkCleanup(true);
      return;
    }
    if (toolId === 'delete-request-approval') {
      setShowDeleteApproval(true);
      return;
    }
    if (toolId === 'employee-manager') {
      setShowEmployeeManager(true);
      return;
    }
    if (toolId === 'manager-vote-summary') {
      setShowManagerVoteSummary(true);
      return;
    }
    if (onLaunchTool) {
      onLaunchTool(toolId);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-lao flex flex-col">
      {/* Top Header */}
      <header className="px-8 py-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              onClick={onBack}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
              title="Return to Main Dashboard"
            >
              <X size={18} />
            </button>
            <div className="flex items-center gap-3">
              <img src={ITOpIcon} alt="IT Hub" className="w-10 h-10 rounded-xl object-cover shadow-sm" />
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                    IT Operations &amp; Routine Hub
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    IT Tools
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ສູນລວມເຄື່ອງມືບຳລຸງຮັກສາລະບົບ, ກວດສອບຄວາມຖືກຕ້ອງຂອງຂໍ້ມູນ ແລະ ວຽກ Routine ອັດຕະໂນມັດ
                </p>
              </div>
            </div>
          </div>

          {/* Quick System Badge */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Database &amp; Sync Online</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto w-full p-8 space-y-6 flex-1">
        {/* Search & Category Tabs */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          {/* Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 sm:pb-0 scrollbar-none">
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${selectedCategory === cat
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm font-semibold'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              placeholder="Search tools, tags, routines..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:border-slate-400 dark:focus:border-slate-600 focus:outline-none shadow-sm"
            />
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>

        {/* Tools Grid Layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredServices.map(service => {
            const IconComponent = service.icon;

            return (
              <div
                key={service.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 transition-all group"
              >
                {/* Optional Cover Banner */}
                {service.coverImage && (
                  <div className="w-full h-32 relative overflow-hidden bg-slate-950 border-b border-slate-100 dark:border-slate-800">
                    <img
                      src={service.coverImage}
                      alt={service.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent pointer-events-none" />
                  </div>
                )}

                {/* Card Body */}
                <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${service.iconBg} ${service.iconColor} border border-slate-200/50 dark:border-slate-800`}>
                      <IconComponent size={24} />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {service.id === 'delete-request-approval' && pendingDeleteCount > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white shadow-sm">
                          {pendingDeleteCount} ລໍຖ້າອະນຸມັດ
                        </span>
                      )}
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${service.badgeColor}`}>
                        {service.badge}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] font-mono font-bold tracking-wider text-slate-400 uppercase">
                      {service.category}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors mt-0.5">
                      {service.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                      {service.desc}
                    </p>
                  </div>

                  {/* Metrics Row */}
                  <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 dark:border-slate-800 text-center">
                    {service.metrics.map((m, idx) => (
                      <div key={idx} className="space-y-0.5">
                        <div className="text-[9px] font-mono text-slate-400 uppercase truncate">
                          {m.label}
                        </div>
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 font-mono">
                          {m.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tags */}
                  <div className="flex flex-wrap gap-1.5">
                    {(Array.isArray(service.tags) ? service.tags : []).map((t, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700/60"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Launch Action */}
                <div className="pt-5 mt-4">
                  {service.isReady ? (
                    <button
                      onClick={() => handleLaunch(service.id)}
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                    >
                      <Play size={14} className="fill-current" />
                      <span>ເປີດໃຊ້ງານເຄື່ອງມື (Open Tool)</span>
                      <ChevronRight size={14} />
                    </button>
                  ) : (
                    <button
                      disabled
                      className="w-full py-2.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-400 text-xs font-medium flex items-center justify-center gap-2 cursor-not-allowed border border-dashed border-slate-200 dark:border-slate-800"
                    >
                      <Clock size={13} />
                      <span>ກຳລັງພັດທະນາ (In Development)</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
            );
          })}
        </div>
      </main>

      {/* GM Manager Vote Summary Modal */}
      <ManagerVoteSummaryModal
        isOpen={showManagerVoteSummary}
        onClose={() => setShowManagerVoteSummary(false)}
      />

      {/* Employee Account Manager Modal */}
      <EmployeeManagerModal
        isOpen={showEmployeeManager}
        onClose={() => setShowEmployeeManager(false)}
        currentUser={user}
      />

      {/* Location Delete Request Approval Queue Modal */}
      <DeleteRequestApprovalModal
        isOpen={showDeleteApproval}
        onClose={() => {
          setShowDeleteApproval(false);
          fetchPendingDeleteCount();
        }}
        currentUser={user}
        onApprovedAny={fetchPendingDeleteCount}
      />

      {/* Warehouse Bulk Excel Cleanup & Deduction Modal */}
      <WarehouseBulkCleanupModal
        isOpen={showWarehouseBulkCleanup}
        onClose={() => setShowWarehouseBulkCleanup(false)}
        currentUser={user}
      />
    </div>
  );
}
