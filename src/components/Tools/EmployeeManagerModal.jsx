import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Users,
  UserPlus,
  Search,
  RefreshCw,
  X,
  Pencil,
  KeyRound,
  Trash2,
  ArrowRightLeft,
  Eye,
  EyeOff,
  Building2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  Dices,
  ChevronRight,
} from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';

const DEFAULT_BRANCHES = [
  'ໂພນສີນວນ',
  'ຕະຫຼາດລາວ',
  'ສີວິໄລ',
  'ວັງຊາຍ',
  'ເມກ້າມໍ',
  'ໂພນຕ້ອງ',
  'ດົງໂດກ',
  'ສົມຫວັງ',
  'ຫົວຂົວ',
  'HQ',
  'ເທຣນນິ້ງ (Training)',
];

const ROLE_OPTIONS = [
  { value: 'staff', label: 'staff — ພະນັກງານທົ່ວໄປ' },
  { value: 'cashier', label: 'cashier — ແຄັດເຊຍ' },
  { value: 'manager', label: 'manager — ຜູ້ຈັດການສາຂາ' },
  { value: 'HQ', label: 'HQ — ຜູ້ດູແລລະບົບ (Admin)' },
];

const WORKPLACE_OPTIONS = [
  { value: 'front', label: 'ໜ້າຮ້ານ (front)' },
  { value: 'back', label: 'ຫຼັງຮ້ານ / ສາງ (back)' },
];

function formatDateShort(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function getInitials(name, empId) {
  const src = String(name || empId || '?').trim();
  if (!src) return '?';
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

function generateQuickPassword(length = 6) {
  const digits = '0123456789';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += digits[Math.floor(Math.random() * digits.length)];
  }
  return out;
}

function getRoleStyle(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'hq' || r === 'admin') {
    return 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white';
  }
  if (r === 'manager') {
    return 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60';
  }
  if (r === 'cashier') {
    return 'bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60';
  }
  return 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700';
}

export default function EmployeeManagerModal({ isOpen, onClose, currentUser }) {
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [workplaceFilter, setWorkplaceFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [onlyMissingPwd, setOnlyMissingPwd] = useState(false);

  // Row utilities
  const [revealedIds, setRevealedIds] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  // Selection for bulk transfer
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [showBulkTransfer, setShowBulkTransfer] = useState(false);
  const [bulkTargetBranch, setBulkTargetBranch] = useState('ໂພນສີນວນ');
  const [bulkTargetWorkplace, setBulkTargetWorkplace] = useState('KEEP');
  const [isBulkSaving, setIsBulkSaving] = useState(false);

  // Slide-over Drawer (Create / Edit)
  const [drawer, setDrawer] = useState({ open: false, mode: 'create', target: null });
  const [formState, setFormState] = useState({
    employee_id: '',
    name: '',
    role: 'staff',
    customRole: '',
    workplace: 'front',
    branch_id: 'ໂພນສີນວນ',
    customBranch: '',
    password: '',
  });
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [isFormSaving, setIsFormSaving] = useState(false);

  // Quick Change Password Dialog
  const [pwdDialog, setPwdDialog] = useState({ open: false, target: null });
  const [newPassword, setNewPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(true);
  const [pwdError, setPwdError] = useState('');
  const [isPwdSaving, setIsPwdSaving] = useState(false);

  // Quick Transfer Dialog
  const [transferDialog, setTransferDialog] = useState({ open: false, target: null });
  const [transferBranch, setTransferBranch] = useState('ໂພນສີນວນ');
  const [transferCustomBranch, setTransferCustomBranch] = useState('');
  const [transferWorkplace, setTransferWorkplace] = useState('front');
  const [isTransferSaving, setIsTransferSaving] = useState(false);

  // Delete Confirmation Dialog
  const [deleteDialog, setDeleteDialog] = useState({ open: false, target: null });
  const [isDeleting, setIsDeleting] = useState(false);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  };

  const fetchEmployees = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data, error } = await supabase
        .from('employees')
        .select('id, employee_id, name, role, created_at, workplace, branch_id, password')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setEmployees(data || []);
      setSelectedIds(new Set());
    } catch (err) {
      console.error('[EmployeeManager] Fetch error:', err);
      setErrorMsg('ບໍ່ສາມາດໂຫຼດຂໍ້ມູນພະນັກງານໄດ້: ' + (err?.message || 'Unknown error'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchEmployees();
    }
  }, [isOpen]);

  // Close drawer/dialogs on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (deleteDialog.open) setDeleteDialog({ open: false, target: null });
      else if (pwdDialog.open) setPwdDialog({ open: false, target: null });
      else if (transferDialog.open) setTransferDialog({ open: false, target: null });
      else if (showBulkTransfer) setShowBulkTransfer(false);
      else if (drawer.open) setDrawer({ open: false, mode: 'create', target: null });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, deleteDialog.open, pwdDialog.open, transferDialog.open, showBulkTransfer, drawer.open]);

  const allBranches = useMemo(() => {
    const set = new Set(DEFAULT_BRANCHES);
    employees.forEach((e) => {
      if (e.branch_id && String(e.branch_id).trim()) {
        set.add(String(e.branch_id).trim());
      }
    });
    return Array.from(set);
  }, [employees]);

  const branchCounts = useMemo(() => {
    const map = {};
    employees.forEach((e) => {
      const key = String(e.branch_id || '').trim() || '—';
      map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [employees]);

  const allRoles = useMemo(() => {
    const set = new Set(ROLE_OPTIONS.map((r) => r.value));
    employees.forEach((e) => {
      if (e.role && String(e.role).trim()) {
        set.add(String(e.role).trim());
      }
    });
    return Array.from(set);
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees.filter((e) => {
      if (branchFilter !== 'ALL' && (e.branch_id || '') !== branchFilter) return false;
      if (workplaceFilter !== 'ALL' && (e.workplace || '') !== workplaceFilter) return false;
      if (roleFilter !== 'ALL' && (e.role || '') !== roleFilter) return false;
      if (onlyMissingPwd && e.password && String(e.password).trim() !== '') return false;
      if (q) {
        const hay = `${e.employee_id || ''} ${e.name || ''} ${e.branch_id || ''} ${e.role || ''} ${e.workplace || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, searchQuery, branchFilter, workplaceFilter, roleFilter, onlyMissingPwd]);

  const stats = useMemo(() => {
    let front = 0;
    let back = 0;
    let hq = 0;
    let noPwd = 0;
    employees.forEach((e) => {
      if (e.workplace === 'front') front++;
      else if (e.workplace === 'back') back++;
      if (String(e.role || '').toUpperCase() === 'HQ') hq++;
      if (!e.password || String(e.password).trim() === '') noPwd++;
    });
    return { total: employees.length, front, back, hq, noPwd };
  }, [employees]);

  const currentUserIdUpper = String(currentUser?.id || '').trim().toUpperCase();

  if (!isOpen) return null;

  // --- Drawer Handlers ---
  const openCreateDrawer = () => {
    setFormError('');
    setShowFormPassword(true);
    setFormState({
      employee_id: '',
      name: '',
      role: 'staff',
      customRole: '',
      workplace: 'front',
      branch_id: branchFilter !== 'ALL' ? branchFilter : 'ໂພນສີນວນ',
      customBranch: '',
      password: '',
    });
    setDrawer({ open: true, mode: 'create', target: null });
  };

  const openEditDrawer = (emp) => {
    setFormError('');
    setShowFormPassword(false);
    const isPresetRole = ROLE_OPTIONS.some((r) => r.value === emp.role);
    const isPresetBranch = allBranches.includes(emp.branch_id || '');
    setFormState({
      employee_id: emp.employee_id || '',
      name: emp.name || '',
      role: isPresetRole ? emp.role : '__custom__',
      customRole: isPresetRole ? '' : (emp.role || ''),
      workplace: emp.workplace === 'front' ? 'front' : 'back',
      branch_id: isPresetBranch ? (emp.branch_id || 'ໂພນສີນວນ') : '__custom__',
      customBranch: isPresetBranch ? '' : (emp.branch_id || ''),
      password: '',
    });
    setDrawer({ open: true, mode: 'edit', target: emp });
  };

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    setFormError('');

    const cleanEmpId = formState.employee_id.trim().toUpperCase();
    const cleanName = formState.name.trim();
    const finalRole = (formState.role === '__custom__' ? formState.customRole : formState.role).trim() || 'staff';
    const finalBranch = (formState.branch_id === '__custom__' ? formState.customBranch : formState.branch_id).trim() || 'ໂພນສີນວນ';
    const finalWorkplace = formState.workplace === 'front' ? 'front' : 'back';
    const cleanPassword = formState.password.trim();

    if (!cleanEmpId) {
      setFormError('ກະລຸນາປ້ອນລະຫັດພະນັກງານ (Employee ID)');
      return;
    }
    if (cleanEmpId.length > 50) {
      setFormError('ລະຫັດພະນັກງານຕ້ອງບໍ່ເກີນ 50 ຕົວອັກສອນ');
      return;
    }
    if (!cleanName) {
      setFormError('ກະລຸນາປ້ອນຊື່ພະນັກງານ');
      return;
    }
    if (drawer.mode === 'create' && !cleanPassword) {
      setFormError('ກະລຸນາຕັ້ງລະຫັດຜ່ານສຳລັບບັນຊີໃໝ່');
      return;
    }

    const dup = employees.find(
      (item) =>
        String(item.employee_id || '').trim().toUpperCase() === cleanEmpId &&
        (drawer.mode === 'create' || item.id !== drawer.target?.id)
    );
    if (dup) {
      setFormError(`ລະຫັດພະນັກງານ "${cleanEmpId}" ມີຢູ່ໃນລະບົບແລ້ວ`);
      return;
    }

    setIsFormSaving(true);
    try {
      if (drawer.mode === 'create') {
        const { data, error } = await supabase
          .from('employees')
          .insert([{
            employee_id: cleanEmpId,
            name: cleanName,
            role: finalRole,
            workplace: finalWorkplace,
            branch_id: finalBranch,
            password: cleanPassword,
          }])
          .select();

        if (error) throw error;
        const created = data?.[0];
        if (created) {
          setEmployees((prev) => [created, ...prev]);
        } else {
          await fetchEmployees();
        }
        setDrawer({ open: false, mode: 'create', target: null });
        showToast('success', `ເພີ່ມພະນັກງານ ${cleanEmpId} (${cleanName}) ແລ້ວ`);
      } else {
        const updatePayload = {
          employee_id: cleanEmpId,
          name: cleanName,
          role: finalRole,
          workplace: finalWorkplace,
          branch_id: finalBranch,
        };
        if (cleanPassword) {
          updatePayload.password = cleanPassword;
        }

        const { data, error } = await supabase
          .from('employees')
          .update(updatePayload)
          .eq('id', drawer.target.id)
          .select();

        if (error) throw error;
        if (!data || data.length === 0) {
          throw new Error('ບໍ່ສາມາດບັນທຶກໄດ້ (ກວດສອບສິດ RLS ໃນ Supabase)');
        }
        const updated = data[0];
        setEmployees((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
        setDrawer({ open: false, mode: 'create', target: null });
        showToast('success', `ບັນທຶກການແກ້ໄຂ ${updated.employee_id} ແລ້ວ`);
      }
    } catch (err) {
      console.error('[EmployeeManager] Save error:', err);
      if (err?.code === '23505') {
        setFormError(`ລະຫັດພະນັກງານ "${cleanEmpId}" ຊ້ຳກັບຂໍ້ມູນທີ່ມີຢູ່ແລ້ວ`);
      } else {
        setFormError(err?.message || 'ເກີດຂໍ້ຜິດພາດໃນການບັນທຶກ');
      }
    } finally {
      setIsFormSaving(false);
    }
  };

  // --- Quick Password Reset ---
  const openPwdDialog = (emp) => {
    setPwdError('');
    setNewPassword('');
    setShowNewPwd(true);
    setPwdDialog({ open: true, target: emp });
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    setPwdError('');
    const cleanPwd = newPassword.trim();
    if (!cleanPwd) {
      setPwdError('ກະລຸນາປ້ອນລະຫັດຜ່ານໃໝ່');
      return;
    }

    setIsPwdSaving(true);
    try {
      const { data, error } = await supabase
        .from('employees')
        .update({ password: cleanPwd })
        .eq('id', pwdDialog.target.id)
        .select();

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('ບໍ່ສາມາດປ່ຽນລະຫັດຜ່ານໄດ້ (ກວດສອບສິດ RLS ໃນ Supabase)');
      }

      const updated = data[0];
      setEmployees((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setPwdDialog({ open: false, target: null });
      showToast('success', `ປ່ຽນລະຫັດຜ່ານ ${updated.employee_id} ສຳເລັດ`);
    } catch (err) {
      setPwdError(err?.message || 'ປ່ຽນລະຫັດຜ່ານບໍ່ສຳເລັດ');
    } finally {
      setIsPwdSaving(false);
    }
  };

  // --- Quick Branch Transfer ---
  const openTransferDialog = (emp) => {
    const isPreset = allBranches.includes(emp.branch_id || '');
    setTransferBranch(isPreset ? (emp.branch_id || 'ໂພນສີນວນ') : '__custom__');
    setTransferCustomBranch(isPreset ? '' : (emp.branch_id || ''));
    setTransferWorkplace(emp.workplace === 'front' ? 'front' : 'back');
    setTransferDialog({ open: true, target: emp });
  };

  const handleConfirmTransfer = async (e) => {
    e.preventDefault();
    const targetBranch = (transferBranch === '__custom__' ? transferCustomBranch : transferBranch).trim();
    if (!targetBranch) return;

    setIsTransferSaving(true);
    try {
      const { data, error } = await supabase
        .from('employees')
        .update({
          branch_id: targetBranch,
          workplace: transferWorkplace === 'front' ? 'front' : 'back',
        })
        .eq('id', transferDialog.target.id)
        .select();

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('ບໍ່ສາມາດຍ້າຍສາຂາໄດ້ (ກວດສອບສິດ RLS ໃນ Supabase)');
      }

      const updated = data[0];
      setEmployees((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setTransferDialog({ open: false, target: null });
      showToast('success', `ຍ້າຍ ${updated.employee_id} ໄປສາຂາ ${updated.branch_id} ແລ້ວ`);
    } catch (err) {
      showToast('error', err?.message || 'ຍ້າຍສາຂາບໍ່ສຳເລັດ');
    } finally {
      setIsTransferSaving(false);
    }
  };

  // --- Bulk Transfer ---
  const toggleSelectRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected =
      filteredEmployees.length > 0 && filteredEmployees.every((e) => selectedIds.has(e.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEmployees.map((e) => e.id)));
    }
  };

  const handleBulkTransfer = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || !bulkTargetBranch.trim()) return;

    setIsBulkSaving(true);
    try {
      const payload = { branch_id: bulkTargetBranch.trim() };
      if (bulkTargetWorkplace === 'front' || bulkTargetWorkplace === 'back') {
        payload.workplace = bulkTargetWorkplace;
      }

      const { data, error } = await supabase
        .from('employees')
        .update(payload)
        .in('id', ids)
        .select();

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('ບໍ່ສາມາດອັບເດດໄດ້ (ກວດສອບສິດ RLS ໃນ Supabase)');
      }

      const updatedMap = new Map(data.map((r) => [r.id, r]));
      setEmployees((prev) => prev.map((row) => updatedMap.get(row.id) || row));
      setSelectedIds(new Set());
      setShowBulkTransfer(false);
      showToast('success', `ຍ້າຍພະນັກງານ ${data.length} ຄົນ ໄປສາຂາ ${bulkTargetBranch} ແລ້ວ`);
    } catch (err) {
      showToast('error', err?.message || 'ຍ້າຍສາຂາແບບກຸ່ມບໍ່ສຳເລັດ');
    } finally {
      setIsBulkSaving(false);
    }
  };

  // --- Delete ---
  const handleConfirmDelete = async () => {
    const target = deleteDialog.target;
    if (!target) return;

    if (String(target.employee_id || '').trim().toUpperCase() === currentUserIdUpper) {
      showToast('error', 'ບໍ່ສາມາດລຶບບັນຊີທີ່ກຳລັງເຂົ້າສູ່ລະບົບຢູ່ໄດ້');
      setDeleteDialog({ open: false, target: null });
      return;
    }

    setIsDeleting(true);
    try {
      const { data, error } = await supabase
        .from('employees')
        .delete()
        .eq('id', target.id)
        .select();

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error('ບໍ່ສາມາດລຶບບັນຊີໄດ້ (ກວດສອບສິດ RLS ໃນ Supabase)');
      }

      setEmployees((prev) => prev.filter((row) => row.id !== target.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      setDeleteDialog({ open: false, target: null });
      if (drawer.open && drawer.target?.id === target.id) {
        setDrawer({ open: false, mode: 'create', target: null });
      }
      showToast('success', `ລຶບບັນຊີ ${target.employee_id} ອອກຈາກລະບົບແລ້ວ`);
    } catch (err) {
      showToast('error', err?.message || 'ລຶບບັນຊີບໍ່ສຳເລັດ');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyCredentials = (emp) => {
    const text = `ID: ${emp.employee_id} | Pass: ${emp.password || '-'} | Branch: ${emp.branch_id || '-'}`;
    navigator.clipboard?.writeText(text);
    setCopiedId(emp.id);
    setTimeout(() => setCopiedId((prev) => (prev === emp.id ? null : prev)), 1500);
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setBranchFilter('ALL');
    setWorkplaceFilter('ALL');
    setRoleFilter('ALL');
    setOnlyMissingPwd(false);
  };

  const hasActiveFilter =
    searchQuery.trim() !== '' ||
    branchFilter !== 'ALL' ||
    workplaceFilter !== 'ALL' ||
    roleFilter !== 'ALL' ||
    onlyMissingPwd;

  const allFilteredSelected =
    filteredEmployees.length > 0 && filteredEmployees.every((e) => selectedIds.has(e.id));

  const modalContent = (
    <div className="fixed inset-0 z-[99999] bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-lao antialiased">
      {/* === TOP APPLICATION BAR (Clean Neutral Enterprise Header) === */}
      <header className="h-14 px-4 sm:px-6 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title="ກັບຄືນ IT Hub"
          >
            <X size={16} />
          </button>

          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-400">
            <span>IT Operations Hub</span>
            <ChevronRight size={13} />
          </div>

          <h1 className="text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-white truncate">
            ຈັດການບັນຊີພະນັກງານ
          </h1>

          <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            employees
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchEmployees}
            disabled={loading}
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">ໂຫຼດໃໝ່</span>
          </button>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="h-8 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <UserPlus size={14} />
            <span>ເພີ່ມພະນັກງານ</span>
          </button>
        </div>
      </header>

      {/* === SUBTLE METRICS STRIP (Single Divider Bar, Zero Pastel Clutter) === */}
      <div className="bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 shrink-0">
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800">
          <button
            type="button"
            onClick={clearAllFilters}
            className="py-2.5 sm:pr-4 text-left hover:bg-slate-100/60 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">ທັງໝົດ</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {stats.total.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyMissingPwd(false);
              setRoleFilter('ALL');
              setWorkplaceFilter(workplaceFilter === 'front' ? 'ALL' : 'front');
            }}
            className={`py-2.5 sm:px-4 text-left transition-colors cursor-pointer ${
              workplaceFilter === 'front'
                ? 'bg-slate-200/60 dark:bg-slate-800/80'
                : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
              <span>ໜ້າຮ້ານ (front)</span>
            </div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {stats.front.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyMissingPwd(false);
              setRoleFilter('ALL');
              setWorkplaceFilter(workplaceFilter === 'back' ? 'ALL' : 'back');
            }}
            className={`py-2.5 sm:px-4 text-left transition-colors cursor-pointer ${
              workplaceFilter === 'back'
                ? 'bg-slate-200/60 dark:bg-slate-800/80'
                : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              <span>ຫຼັງຮ້ານ (back)</span>
            </div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {stats.back.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyMissingPwd(false);
              setWorkplaceFilter('ALL');
              setRoleFilter(roleFilter === 'HQ' ? 'ALL' : 'HQ');
            }}
            className={`py-2.5 sm:px-4 text-left transition-colors cursor-pointer ${
              roleFilter === 'HQ'
                ? 'bg-slate-200/60 dark:bg-slate-800/80'
                : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Admin / HQ</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {stats.hq.toLocaleString()}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setOnlyMissingPwd((v) => !v)}
            className={`py-2.5 sm:pl-4 text-left col-span-2 sm:col-span-1 transition-colors cursor-pointer ${
              onlyMissingPwd
                ? 'bg-amber-100/70 dark:bg-amber-950/50'
                : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${stats.noPwd > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`} />
              <span>ຍັງບໍ່ມີລະຫັດ</span>
            </div>
            <div className={`text-lg font-semibold tabular-nums leading-tight mt-0.5 ${stats.noPwd > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
              {stats.noPwd.toLocaleString()}
            </div>
          </button>
        </div>
      </div>

      {/* === MAIN 2-PANE DIRECTORY WORKSPACE === */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR: Branch Directory (Desktop) */}
        <aside className="hidden lg:flex w-56 xl:w-60 border-r border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950 flex-col shrink-0">
          <div className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            ສາຂາ ({allBranches.length})
          </div>
          <nav className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
            <button
              type="button"
              onClick={() => setBranchFilter('ALL')}
              className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-colors cursor-pointer ${
                branchFilter === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 font-medium'
              }`}
            >
              <span className="truncate">ທຸກສາຂາ</span>
              <span className={`text-[11px] tabular-nums ${branchFilter === 'ALL' ? 'opacity-80' : 'text-slate-400'}`}>
                {employees.length}
              </span>
            </button>

            <div className="my-2 border-t border-slate-200/70 dark:border-slate-800/80" />

            {allBranches.map((branch) => {
              const active = branchFilter === branch;
              const count = branchCounts[branch] || 0;
              return (
                <button
                  key={branch}
                  type="button"
                  onClick={() => setBranchFilter(branch)}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 font-medium'
                  }`}
                >
                  <span className="truncate">{branch}</span>
                  <span className={`text-[11px] tabular-nums shrink-0 ${active ? 'opacity-80' : 'text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* RIGHT MAIN AREA: Filter Bar + Data Table */}
        <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-950">
          {/* Toolbar */}
          <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ຄົ້ນຫາ Employee ID ຫຼື ຊື່..."
                  className="w-full h-9 pl-9 pr-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400 dark:focus:border-slate-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Mobile/Tablet Branch Select */}
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="lg:hidden h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="ALL">ທຸກສາຂາ</option>
                {allBranches.map((b) => (
                  <option key={b} value={b}>{b} ({branchCounts[b] || 0})</option>
                ))}
              </select>

              <select
                value={workplaceFilter}
                onChange={(e) => setWorkplaceFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="ALL">ທຸກແຜນກ</option>
                <option value="front">ໜ້າຮ້ານ (front)</option>
                <option value="back">ຫຼັງຮ້ານ (back)</option>
              </select>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-slate-400 cursor-pointer"
              >
                <option value="ALL">ທຸກສິດ (Role)</option>
                {allRoles.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="h-9 px-2.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  ລ້າງຕົວກອງ
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {selectedIds.size > 0 && (
                <div className="flex items-center gap-2 pl-3 pr-1.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs">
                  <span className="font-medium tabular-nums">ເລືອກ {selectedIds.size} ຄົນ</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkTargetBranch(allBranches[0] || 'ໂພນສີນວນ');
                      setBulkTargetWorkplace('KEEP');
                      setShowBulkTransfer(true);
                    }}
                    className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 dark:bg-slate-900/10 dark:hover:bg-slate-900/20 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ArrowRightLeft size={12} />
                    <span>ຍ້າຍສາຂາ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                    title="ຍົກເລີກການເລືອກ"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              <span className="text-xs text-slate-400 tabular-nums">
                {filteredEmployees.length.toLocaleString()} / {employees.length.toLocaleString()} ລາຍການ
              </span>
            </div>
          </div>

          {/* Inline Error */}
          {errorMsg && (
            <div className="mx-4 sm:mx-6 mt-3 px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2 shrink-0">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Data Table */}
          <div className="flex-1 overflow-auto">
            {loading && employees.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2.5 py-20">
                <Loader2 size={24} className="animate-spin text-slate-400" />
                <span className="text-xs font-medium">ກຳລັງໂຫຼດລາຍຊື່ພະນັກງານ...</span>
              </div>
            ) : filteredEmployees.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2 py-20">
                <Users size={28} className="text-slate-300 dark:text-slate-700" />
                <p className="text-xs font-medium text-slate-500">ບໍ່ພົບພະນັກງານທີ່ຕົງກັບເງື່ອນໄຂ</p>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="mt-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer"
                  >
                    ສະແດງທັງໝົດ
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
                  <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 sm:pl-6 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAllFiltered}
                        className="w-3.5 h-3.5 rounded border-slate-300 accent-slate-900 dark:accent-white cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">ພະນັກງານ</th>
                    <th className="py-2.5 px-3">ສາຂາ / ແຜນກ</th>
                    <th className="py-2.5 px-3">ສິດ</th>
                    <th className="py-2.5 px-3">ລະຫັດຜ່ານ</th>
                    <th className="py-2.5 px-3 hidden md:table-cell">ວັນທີສ້າງ</th>
                    <th className="py-2.5 pl-3 pr-4 sm:pr-6 text-right">ຈັດການ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredEmployees.map((emp) => {
                    const isSelf = String(emp.employee_id || '').trim().toUpperCase() === currentUserIdUpper;
                    const isRevealed = Boolean(revealedIds[emp.id]);
                    const hasPassword = Boolean(emp.password && String(emp.password).trim() !== '');
                    const isSelected = selectedIds.has(emp.id);

                    return (
                      <tr
                        key={emp.id}
                        className={`group transition-colors ${
                          isSelected
                            ? 'bg-slate-100/80 dark:bg-slate-900'
                            : 'hover:bg-slate-50/90 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <td className="py-2.5 pl-4 sm:pl-6 pr-2 align-middle">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(emp.id)}
                            className="w-3.5 h-3.5 rounded border-slate-300 accent-slate-900 dark:accent-white cursor-pointer"
                          />
                        </td>

                        {/* Employee Name + Monospace ID */}
                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex items-center gap-2.5 min-w-[180px]">
                            <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold flex items-center justify-center shrink-0">
                              {getInitials(emp.name, emp.employee_id)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditDrawer(emp)}
                                  className="font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate max-w-[200px] text-left cursor-pointer"
                                >
                                  {emp.name || '—'}
                                </button>
                                {isSelf && (
                                  <span className="px-1.5 py-px rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                                    ຕົນເອງ
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {emp.employee_id}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Branch + Workplace */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <Building2 size={12} className="text-slate-400 shrink-0" />
                            <span>{emp.branch_id || '—'}</span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                emp.workplace === 'front' ? 'bg-orange-500' : 'bg-blue-500'
                              }`}
                            />
                            <span>{emp.workplace === 'front' ? 'ໜ້າຮ້ານ (front)' : 'ຫຼັງຮ້ານ (back)'}</span>
                          </div>
                        </td>

                        {/* Role */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${getRoleStyle(emp.role)}`}
                          >
                            {emp.role || 'staff'}
                          </span>
                        </td>

                        {/* Password */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          {hasPassword ? (
                            <div className="inline-flex items-center gap-1">
                              <span className="font-mono text-xs text-slate-700 dark:text-slate-300 min-w-[62px]">
                                {isRevealed ? emp.password : '••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedIds((prev) => ({ ...prev, [emp.id]: !prev[emp.id] }))
                                }
                                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                title={isRevealed ? 'ເຊື່ອງລະຫັດ' : 'ສະແດງລະຫັດ'}
                              >
                                {isRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyCredentials(emp)}
                                className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                title="ຄັດລອກ ID & ລະຫັດຜ່ານ"
                              >
                                {copiedId === emp.id ? (
                                  <Check size={13} className="text-emerald-600" />
                                ) : (
                                  <Copy size={13} />
                                )}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openPwdDialog(emp)}
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              <span>ຍັງບໍ່ຕັ້ງລະຫັດ</span>
                            </button>
                          )}
                        </td>

                        {/* Created Date */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap hidden md:table-cell text-[11px] text-slate-400 tabular-nums">
                          {formatDateShort(emp.created_at)}
                        </td>

                        {/* Quiet Enterprise Row Actions */}
                        <td className="py-2.5 pl-3 pr-4 sm:pr-6 align-middle whitespace-nowrap text-right">
                          <div className="inline-flex items-center justify-end gap-0.5">
                            <button
                              type="button"
                              onClick={() => openTransferDialog(emp)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title="ຍ້າຍສາຂາ / ແຜນກ"
                            >
                              <ArrowRightLeft size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPwdDialog(emp)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title="ປ່ຽນລະຫັດຜ່ານ"
                            >
                              <KeyRound size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditDrawer(emp)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title="ແກ້ໄຂຂໍ້ມູນ"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => setDeleteDialog({ open: true, target: emp })}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed"
                              title={isSelf ? 'ບໍ່ສາມາດລຶບບັນຊີຕົນເອງໄດ້' : 'ລຶບບັນຊີ'}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* === FLOATING SUBTLE TOAST (Bottom-Right) === */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[100020] px-4 py-2.5 rounded-lg shadow-lg border text-xs font-medium flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-slate-900 text-white border-slate-800 dark:bg-white dark:text-slate-900 dark:border-slate-200'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 size={15} className="text-emerald-400 dark:text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle size={15} className="shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* === RIGHT SLIDE-OVER DRAWER: CREATE / EDIT EMPLOYEE === */}
      {drawer.open && (
        <div
          className="fixed inset-0 z-[100000] bg-slate-950/40 backdrop-blur-[1px] flex justify-end"
          onClick={() => !isFormSaving && setDrawer({ open: false, mode: 'create', target: null })}
        >
          <form
            onSubmit={handleSaveEmployee}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
          >
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {drawer.mode === 'create' ? 'ສະໝັກບັນຊີພະນັກງານໃໝ່' : 'ແກ້ໄຂຂໍ້ມູນພະນັກງານ'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {drawer.mode === 'create'
                    ? 'ກຳນົດລະຫັດພະນັກງານ, ສາຂາ ແລະ ລະຫັດຜ່ານເພື່ອເຂົ້າໃຊ້ລະບົບ'
                    : `ID: ${drawer.target?.employee_id} · ສ້າງເມື່ອ ${formatDateShort(drawer.target?.created_at)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer({ open: false, mode: 'create', target: null })}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Section 1: Identity */}
              <div className="space-y-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  ຂໍ້ມູນບັນຊີ
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    ລະຫັດພະນັກງານ (employee_id) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={50}
                    value={formState.employee_id}
                    onChange={(e) => setFormState((s) => ({ ...s, employee_id: e.target.value }))}
                    placeholder="ເຊັ່ນ EMP001"
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:border-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    ຊື່ພະນັກງານ (name) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={255}
                    value={formState.name}
                    onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                    placeholder="ຊື່-ນາມສະກຸນ"
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-500"
                  />
                </div>
              </div>

              {/* Section 2: Assignment */}
              <div className="pt-5 border-t border-slate-100 dark:border-slate-800/80 space-y-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  ສັງກັດສາຂາ ແລະ ສິດການໃຊ້ງານ
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    ສາຂາ (branch_id)
                  </label>
                  <select
                    value={formState.branch_id}
                    onChange={(e) => setFormState((s) => ({ ...s, branch_id: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-500 cursor-pointer"
                  >
                    {allBranches.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                    <option value="__custom__">+ ລະບຸຊື່ສາຂາອື່ນ...</option>
                  </select>
                  {formState.branch_id === '__custom__' && (
                    <input
                      type="text"
                      required
                      value={formState.customBranch}
                      onChange={(e) => setFormState((s) => ({ ...s, customBranch: e.target.value }))}
                      placeholder="ພິມຊື່ສາຂາ..."
                      className="w-full h-9 mt-2 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-400 dark:border-slate-600 text-xs focus:outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    ແຜນກ (workplace)
                  </label>
                  <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 gap-1">
                    {WORKPLACE_OPTIONS.map((opt) => {
                      const active = formState.workplace === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFormState((s) => ({ ...s, workplace: opt.value }))}
                          className={`h-8 rounded-md text-xs font-medium transition-all cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    ສິດ (role)
                  </label>
                  <select
                    value={formState.role}
                    onChange={(e) => setFormState((s) => ({ ...s, role: e.target.value }))}
                    className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-500 cursor-pointer"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                    <option value="__custom__">+ ກຳນົດ Role ອື່ນ...</option>
                  </select>
                  {formState.role === '__custom__' && (
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={formState.customRole}
                      onChange={(e) => setFormState((s) => ({ ...s, customRole: e.target.value }))}
                      placeholder="ພິມຊື່ role..."
                      className="w-full h-9 mt-2 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-400 dark:border-slate-600 text-xs focus:outline-none"
                    />
                  )}
                </div>
              </div>

              {/* Section 3: Security / Password */}
              <div className="pt-5 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    ຄວາມປອດໄພ
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFormState((s) => ({ ...s, password: generateQuickPassword(6) }));
                      setShowFormPassword(true);
                    }}
                    className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    <Dices size={12} />
                    <span>ສຸ່ມລະຫັດ 6 ຫຼັກ</span>
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {drawer.mode === 'create'
                      ? 'ລະຫັດຜ່ານ (password)'
                      : 'ຕັ້ງລະຫັດຜ່ານໃໝ່ (ປະວ່າງຖ້າບໍ່ຕ້ອງການປ່ຽນ)'}
                    {drawer.mode === 'create' && <span className="text-rose-500"> *</span>}
                  </label>
                  <div className="relative">
                    <input
                      type={showFormPassword ? 'text' : 'password'}
                      required={drawer.mode === 'create'}
                      value={formState.password}
                      onChange={(e) => setFormState((s) => ({ ...s, password: e.target.value }))}
                      placeholder={drawer.mode === 'create' ? 'ປ້ອນລະຫັດຜ່ານ...' : '••••••••'}
                      className="w-full h-9 pl-3 pr-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showFormPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Section 4: Danger Zone (Edit mode only, non-self) */}
              {drawer.mode === 'edit' &&
                drawer.target &&
                String(drawer.target.employee_id || '').trim().toUpperCase() !== currentUserIdUpper && (
                  <div className="pt-5 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="p-3.5 rounded-lg border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                          ລຶບບັນຊີພະນັກງານນີ້
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          ລຶບຖາວອນອອກຈາກຕາຕະລາງ employees
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeleteDialog({ open: true, target: drawer.target })}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-rose-600 dark:text-rose-400 text-xs font-medium transition-colors cursor-pointer shrink-0"
                      >
                        ລຶບບັນຊີ
                      </button>
                    </div>
                  </div>
                )}
            </div>

            {/* Drawer Footer */}
            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isFormSaving}
                onClick={() => setDrawer({ open: false, mode: 'create', target: null })}
                className="h-9 px-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="submit"
                disabled={isFormSaving}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isFormSaving && <Loader2 size={14} className="animate-spin" />}
                <span>{drawer.mode === 'create' ? 'ສ້າງບັນຊີ' : 'ບັນທຶກການປ່ຽນແປງ'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === CLEAN DIALOG: QUICK PASSWORD RESET === */}
      {pwdDialog.open && pwdDialog.target && (
        <div
          className="fixed inset-0 z-[100010] bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !isPwdSaving && setPwdDialog({ open: false, target: null })}
        >
          <form
            onSubmit={handleSavePassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">ປ່ຽນລະຫັດຜ່ານ</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <span className="font-mono">{pwdDialog.target.employee_id}</span> · {pwdDialog.target.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPwdDialog({ open: false, target: null })}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-3">
              {pwdError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs">
                  {pwdError}
                </div>
              )}

              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  ລະຫັດຜ່ານໃໝ່
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewPassword(generateQuickPassword(6));
                    setShowNewPwd(true);
                  }}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <Dices size={12} /> ສຸ່ມ 6 ຫຼັກ
                </button>
              </div>

              <div className="relative">
                <input
                  type={showNewPwd ? 'text' : 'password'}
                  required
                  autoFocus
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="ປ້ອນລະຫັດຜ່ານໃໝ່..."
                  className="w-full h-10 pl-3 pr-9 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:border-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPwd((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isPwdSaving}
                onClick={() => setPwdDialog({ open: false, target: null })}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="submit"
                disabled={isPwdSaving}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isPwdSaving && <Loader2 size={13} className="animate-spin" />}
                <span>ບັນທຶກລະຫັດໃໝ່</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === CLEAN DIALOG: QUICK BRANCH TRANSFER === */}
      {transferDialog.open && transferDialog.target && (
        <div
          className="fixed inset-0 z-[100010] bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !isTransferSaving && setTransferDialog({ open: false, target: null })}
        >
          <form
            onSubmit={handleConfirmTransfer}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">ຍ້າຍສາຂາ / ແຜນກ</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  <span className="font-mono">{transferDialog.target.employee_id}</span> · {transferDialog.target.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferDialog({ open: false, target: null })}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between">
                <span>ສາຂາປັດຈຸບັນ</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {transferDialog.target.branch_id || '—'} ({transferDialog.target.workplace || 'back'})
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ຍ້າຍໄປສາຂາ
                </label>
                <select
                  value={transferBranch}
                  onChange={(e) => setTransferBranch(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-slate-500 cursor-pointer"
                >
                  {allBranches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                  <option value="__custom__">+ ລະບຸຊື່ສາຂາອື່ນ...</option>
                </select>
                {transferBranch === '__custom__' && (
                  <input
                    type="text"
                    required
                    value={transferCustomBranch}
                    onChange={(e) => setTransferCustomBranch(e.target.value)}
                    placeholder="ພິມຊື່ສາຂາ..."
                    className="w-full h-9 mt-2 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-400 text-xs focus:outline-none"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ແຜນກ (workplace)
                </label>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 gap-1">
                  {WORKPLACE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setTransferWorkplace(opt.value)}
                      className={`h-8 rounded-md text-xs font-medium transition-all cursor-pointer ${
                        transferWorkplace === opt.value
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isTransferSaving}
                onClick={() => setTransferDialog({ open: false, target: null })}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="submit"
                disabled={isTransferSaving}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isTransferSaving && <Loader2 size={13} className="animate-spin" />}
                <span>ຢືນຢັນຍ້າຍສາຂາ</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === CLEAN DIALOG: BULK TRANSFER === */}
      {showBulkTransfer && (
        <div
          className="fixed inset-0 z-[100010] bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !isBulkSaving && setShowBulkTransfer(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  ຍ້າຍສາຂາແບບກຸ່ມ ({selectedIds.size} ຄົນ)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">ອັບເດດສາຂາໃຫ້ພະນັກງານທີ່ເລືອກພ້ອມກັນ</p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkTransfer(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ສາຂາປາຍທາງ
                </label>
                <select
                  value={bulkTargetBranch}
                  onChange={(e) => setBulkTargetBranch(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white cursor-pointer"
                >
                  {allBranches.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ແຜນກ (workplace)
                </label>
                <select
                  value={bulkTargetWorkplace}
                  onChange={(e) => setBulkTargetWorkplace(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white cursor-pointer"
                >
                  <option value="KEEP">ຄົງຄ່າເດີມຂອງແຕ່ລະຄົນ</option>
                  <option value="front">ປ່ຽນເປັນ ໜ້າຮ້ານ (front)</option>
                  <option value="back">ປ່ຽນເປັນ ຫຼັງຮ້ານ (back)</option>
                </select>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isBulkSaving}
                onClick={() => setShowBulkTransfer(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="button"
                disabled={isBulkSaving}
                onClick={handleBulkTransfer}
                className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isBulkSaving && <Loader2 size={13} className="animate-spin" />}
                <span>ຢືນຢັນຍ້າຍ {selectedIds.size} ຄົນ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === CLEAN DIALOG: DELETE CONFIRMATION === */}
      {deleteDialog.open && deleteDialog.target && (
        <div
          className="fixed inset-0 z-[100010] bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !isDeleting && setDeleteDialog({ open: false, target: null })}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="p-5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    ລຶບບັນຊີພະນັກງານ?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    ບັນຊີ <strong className="font-mono text-slate-800 dark:text-slate-200">{deleteDialog.target.employee_id}</strong> ({deleteDialog.target.name}) ຈະຖືກລຶບອອກຈາກລະບົບຖາວອນ ແລະ ບໍ່ສາມາດກູ້ຄືນໄດ້.
                  </p>
                </div>
              </div>

              {String(deleteDialog.target.role || '').toUpperCase() === 'HQ' && (
                <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs">
                  ບັນຊີນີ້ມີສິດເປັນ HQ (Admin) — ກະລຸນາກວດສອບໃຫ້ແນ່ໃຈກ່ອນລຶບ.
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteDialog({ open: false, target: null })}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                ຍົກເລີກ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting && <Loader2 size={13} className="animate-spin" />}
                <span>ລຶບຖາວອນ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
