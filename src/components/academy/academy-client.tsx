"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  CalendarClock,
  GraduationCap,
  UserCheck,
  Wallet,
  Plus,
  Search,
  Edit3,
  Trash2,
  IndianRupee,
  Clock,
  MessageCircle,
  Menu,
  Loader2,
  Home,
  MoreHorizontal,
  MoreVertical,
  CalendarOff,
  RotateCcw,
  Ban,
  ShieldAlert,
  ChevronRight,
  ClipboardCheck,
  X,
} from "lucide-react";
import type { AcademyInitialData } from "@/lib/academy/get-academy-data";
import {
  ACADEMY_NAV_ITEMS,
  AcademySidebar,
} from "@/components/academy/academy-sidebar";
import { TutorModal } from "@/components/academy/modals/tutor-modal";
import { CourseModal } from "@/components/academy/modals/course-modal";
import { BatchModal } from "@/components/academy/modals/batch-modal";
import { EnrollModal } from "@/components/academy/modals/enroll-modal";
import { EnrollmentActionsModal } from "@/components/academy/modals/enrollment-actions-modal";
import { AcademyExpenseModal } from "@/components/academy/modals/academy-expense-modal";
import { TodayScheduleModal } from "@/components/academy/modals/today-schedule-modal";
import { TodayAttendanceModal } from "@/components/academy/modals/today-attendance-modal";
import { StudentDetailView } from "@/components/academy/student-detail-view";
import { BatchDetailView } from "@/components/academy/batch-detail-view";
import { CourseDetailView } from "@/components/academy/course-detail-view";
import { AcademyAnalyticsPanel } from "@/components/academy/academy-analytics-panel";
import { RoleKeypadModal } from "@/components/auth/role-keypad-modal";
import { ChangePinModal } from "@/components/dashboard/modals/change-pin-modal";
import { ProfileTab } from "@/components/dashboard/tabs/profile-tab";
import type { DashboardSalonProfile } from "@/types/dashboard";
import { lockRoleSessionAction } from "@/app/actions/auth-actions";
import { useTenantSubscription } from "@/lib/realtime/pusher-client";
import {
  deleteAcademyBatchAction,
  deleteAcademyCourseAction,
  deleteAcademyExpenseAction,
  deleteAcademyTutorAction,
  saveAcademyStudentAction,
  toggleAcademyBatchCancelAction,
} from "@/app/academy/actions";
import { useUiLayer } from "@/lib/ui/layer-stack";
import {
  formatMinutesTo12h,
  getEffectiveBatchSlotForDate,
  isAcademyBatchFull,
} from "@/lib/academy/schedule";
import {
  forceRedirectToLogin,
  formatDisplayDate,
  formatPhoneInput,
  formatRupee,
  getPhoneDigits,
} from "@/lib/utils";
import type {
  AcademyBatchRow,
  AcademyCourseRow,
  AcademyEnrollmentRow,
  AcademyRole,
  AcademyStudentRow,
  AcademyTabId,
  AcademyTutorRow,
} from "@/types/academy";

interface AcademyClientProps {
  initialData: AcademyInitialData;
  initialRole: AcademyRole;
  initialActiveSessionId?: string;
  isRoleLocked: boolean;
  isEvicted: boolean;
  initialTab: AcademyTabId;
  isAcademySubdomain: boolean;
}

const VALID_TABS: AcademyTabId[] = [
  "overview",
  "courses",
  "batches",
  "students",
  "tutors",
  "expenses",
  "analytics",
  "profile",
];

function buildTabUrl(isAcademySubdomain: boolean, tab: AcademyTabId): string {
  if (isAcademySubdomain) {
    return tab === "overview" ? "/" : `/${tab}`;
  }
  return tab === "overview" ? "/academy" : `/academy/${tab}`;
}

export function AcademyClient({
  initialData,
  initialRole,
  initialActiveSessionId,
  isRoleLocked,
  isEvicted,
  initialTab,
  isAcademySubdomain,
}: AcademyClientProps) {
  const router = useRouter();
  const [role, setRole] = useState<AcademyRole>(initialRole);
  const [showPinGate, setShowPinGate] = useState<boolean>(isRoleLocked);
  const [pinEvicted, setPinEvicted] = useState<boolean>(isEvicted);
  const [currentSessionId, setCurrentSessionId] = useState<string | undefined>(
    initialActiveSessionId,
  );
  const roleRef = useRef(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);
  const currentSessionIdRef = useRef(currentSessionId);
  useEffect(() => {
    currentSessionIdRef.current = currentSessionId;
  }, [currentSessionId]);
  const showPinGateRef = useRef(showPinGate);
  useEffect(() => {
    showPinGateRef.current = showPinGate;
  }, [showPinGate]);

  // Keep local lock/eviction/session state aligned with server-verified props on refresh
  useEffect(() => {
    setRole(initialRole);
    roleRef.current = initialRole;

    if (initialRole === "admin") {
      setShowPinGate(false);
      showPinGateRef.current = false;
      setPinEvicted(false);
      const adminSessionId = initialActiveSessionId || "admin_session";
      setCurrentSessionId(adminSessionId);
      currentSessionIdRef.current = adminSessionId;
      return;
    }

    if (isEvicted) {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
      }
      setShowPinGate(true);
      showPinGateRef.current = true;
      setPinEvicted(true);
      return;
    }

    if (isRoleLocked) {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("galla_role_session");
      }
      setShowPinGate(true);
      showPinGateRef.current = true;
      return;
    }

    setShowPinGate(false);
    showPinGateRef.current = false;
    setPinEvicted(false);
    if (initialActiveSessionId) {
      setCurrentSessionId(initialActiveSessionId);
      currentSessionIdRef.current = initialActiveSessionId;
    }
  }, [initialRole, isRoleLocked, isEvicted, initialActiveSessionId]);

  const tenantId = initialData.resolvedTenantId;

  // Real-time instant displacement: only lock Academy if another device unlocks this role on Academy
  useTenantSubscription<{
    role: AcademyRole;
    workspace?: "shop" | "academy";
    newSessionId: string;
  }>({
    tenantId,
    event: "role_session_displaced",
    onEvent: (data) => {
      if (roleRef.current === "admin") return;
      if (!data || !data.role || !data.newSessionId) return;
      if (data.workspace && data.workspace !== "academy") return;
      if (
        !showPinGateRef.current &&
        data.role === roleRef.current &&
        Boolean(currentSessionIdRef.current) &&
        data.newSessionId !== currentSessionIdRef.current
      ) {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("galla_role_session");
        }
        setShowPinGate(true);
        showPinGateRef.current = true;
        setPinEvicted(true);
        lockRoleSessionAction().catch(() => {});
      }
    },
  });

  useTenantSubscription<{ message?: string }>({
    tenantId,
    event: "shop_password_changed",
    onEvent: () => {
      if (typeof window === "undefined") return;
      try {
        const bc = new BroadcastChannel("galla_role_channel");
        bc.postMessage({ type: "PASSWORD_CHANGED" });
        bc.close();
      } catch {}
      forceRedirectToLogin("password_changed=1");
    },
  });

  useTenantSubscription<{ reason?: string; message?: string }>({
    tenantId,
    event: "tenant_suspended",
    onEvent: () => {
      if (roleRef.current === "admin" || typeof window === "undefined") return;
      try {
        const bc = new BroadcastChannel("galla_role_channel");
        bc.postMessage({ type: "TENANT_SUSPENDED" });
        bc.close();
      } catch {}
      forceRedirectToLogin("suspended=1");
    },
  });

  useTenantSubscription({
    tenantId,
    event: "features_updated",
    onEvent: () => {
      router.refresh();
    },
  });

  // Cross-tab BroadcastChannel listener for instant same-browser displacement/lock/logout
  useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window))
      return;
    const bc = new BroadcastChannel("galla_role_channel");
    bc.onmessage = (event) => {
      if (roleRef.current === "admin") return;
      const data = event.data;

      if (data?.type === "TENANT_SUSPENDED") {
        forceRedirectToLogin("suspended=1");
        return;
      }

      if (data?.type === "PASSWORD_CHANGED") {
        forceRedirectToLogin("password_changed=1");
        return;
      }

      if (data?.type === "ROLE_LOCK" || data?.type === "ROLE_LOGOUT") {
        sessionStorage.removeItem("galla_role_session");
        setShowPinGate(true);
        showPinGateRef.current = true;
        return;
      }

      if (
        !showPinGateRef.current &&
        data?.type === "ROLE_LOGIN" &&
        (!data.workspace || data.workspace === "academy") &&
        data.role === roleRef.current &&
        Boolean(currentSessionIdRef.current) &&
        Boolean(data.newSessionId) &&
        data.newSessionId !== currentSessionIdRef.current
      ) {
        sessionStorage.removeItem("galla_role_session");
        setShowPinGate(true);
        showPinGateRef.current = true;
        setPinEvicted(true);
        lockRoleSessionAction().catch(() => {});
      }
    };
    return () => {
      bc.close();
    };
  }, []);
  const [activeTab, setActiveTab] = useState<AcademyTabId>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [changePinOpen, setChangePinOpen] = useState(false);

  // Filters & search states per tab
  const [courseSearch, setCourseSearch] = useState("");
  const [batchSearch, setBatchSearch] = useState("");
  const [batchCourseFilter, setBatchCourseFilter] = useState<string>("all");
  const [batchStatusFilter, setBatchStatusFilter] = useState<string>("all");
  const [enrollmentSearch, setEnrollmentSearch] = useState("");
  const [enrollmentFilter, setEnrollmentFilter] = useState<
    "all" | "active" | "pending" | "completed" | "dropped"
  >("all");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState("all");
  const [expenseSearch, setExpenseSearch] = useState("");
  const [overviewSubTab, setOverviewSubTab] = useState<
    "timeline" | "pending_fees"
  >("timeline");
  const [openCourseMenuId, setOpenCourseMenuId] = useState<string | null>(null);
  const [todayScheduleModal, setTodayScheduleModal] = useState<{
    mode: "reschedule" | "holiday";
    batch: AcademyBatchRow | null;
  } | null>(null);
  const [attendanceState, setAttendanceState] = useState<{
    batch: AcademyBatchRow;
    dateYmd?: string;
  } | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    null,
  );
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);

  // Modal states
  const [tutorModalOpen, setTutorModalOpen] = useState(false);
  const [tutorToEdit, setTutorToEdit] = useState<AcademyTutorRow | null>(null);

  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseToEdit, setCourseToEdit] = useState<AcademyCourseRow | null>(
    null,
  );

  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchToEdit, setBatchToEdit] = useState<AcademyBatchRow | null>(null);
  const [defaultBatchCourseId, setDefaultBatchCourseId] = useState<
    string | undefined
  >(undefined);

  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [defaultEnrollBatchId, setDefaultEnrollBatchId] = useState<
    string | undefined
  >(undefined);
  const [defaultEnrollStudentId, setDefaultEnrollStudentId] = useState<
    string | undefined
  >(undefined);

  const [activeEnrollment, setActiveEnrollment] =
    useState<AcademyEnrollmentRow | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);

  // Inline Edit Student Modal
  const [studentToEdit, setStudentToEdit] = useState<AcademyStudentRow | null>(
    null,
  );
  const [editStudentName, setEditStudentName] = useState("");
  const [editStudentPhone, setEditStudentPhone] = useState("");
  const [editStudentEmail, setEditStudentEmail] = useState("");
  const [editStudentAddress, setEditStudentAddress] = useState("");
  const [editGuardianName, setEditGuardianName] = useState("");
  const [editGuardianPhone, setEditGuardianPhone] = useState("");
  const [editStudentSaving, setEditStudentSaving] = useState(false);
  const [editStudentError, setEditStudentError] = useState<string | null>(null);

  // Action feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Profile state (Owner/Admin)
  const [academyProfile, setAcademyProfile] = useState<DashboardSalonProfile>(
    initialData.profile,
  );

  const isOwnerOrAdmin = role === "owner" || role === "admin";
  const hasShopAccess = initialData.enabledModules.shop;

  useEffect(() => {
    setAcademyProfile(initialData.profile);
  }, [initialData.profile]);

  useEffect(() => {
    if (!openCourseMenuId) return;
    const closeMenu = () => setOpenCourseMenuId(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenCourseMenuId(null);
    };
    window.addEventListener("click", closeMenu);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openCourseMenuId]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  const refreshData = useCallback(() => {
    router.refresh();
  }, [router]);

  const selectTab = useCallback(
    (tab: AcademyTabId) => {
      const targetTab =
        !isOwnerOrAdmin && (tab === "analytics" || tab === "profile")
          ? "overview"
          : tab;
      setActiveTab(targetTab);
      setSelectedStudentId(null);
      setSelectedBatchId(null);
      setSelectedCourseId(null);
      if (typeof window !== "undefined") {
        const nextUrl = buildTabUrl(isAcademySubdomain, targetTab);
        if (window.location.pathname !== nextUrl) {
          window.history.pushState({ tab: targetTab }, "", nextUrl);
        }
      }
    },
    [isAcademySubdomain, isOwnerOrAdmin],
  );

  // Browser back/forward button handler
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      const p = window.location.pathname;
      const seg = isAcademySubdomain
        ? p.replace(/^\//, "").split("/")[0]
        : p.replace(/^\/academy\/?/, "").split("/")[0];
      const resolved = VALID_TABS.includes(seg as AcademyTabId)
        ? (seg as AcademyTabId)
        : "overview";
      if (
        !isOwnerOrAdmin &&
        (resolved === "analytics" || resolved === "profile")
      ) {
        setActiveTab("overview");
      } else {
        setActiveTab(resolved);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isAcademySubdomain, isOwnerOrAdmin]);

  useUiLayer(
    Boolean(studentToEdit),
    () => !editStudentSaving && setStudentToEdit(null),
    {
      disabled: editStudentSaving,
    },
  );
  useUiLayer(Boolean(selectedStudentId), () => setSelectedStudentId(null));
  useUiLayer(Boolean(selectedBatchId), () => setSelectedBatchId(null));
  useUiLayer(Boolean(selectedCourseId), () => setSelectedCourseId(null));

  const handleLockCounter = async () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("galla_role_session");
      try {
        const bc = new BroadcastChannel("galla_role_channel");
        bc.postMessage({ type: "ROLE_LOCK" });
        bc.close();
      } catch {}
    }
    await lockRoleSessionAction().catch(() => {});
    setShowPinGate(true);
    showPinGateRef.current = true;
    setPinEvicted(false);
  };

  const openEditStudent = (s: AcademyStudentRow) => {
    setStudentToEdit(s);
    setEditStudentName(s.name);
    setEditStudentPhone(s.phone);
    setEditStudentEmail(s.email || "");
    setEditStudentAddress(s.address || "");
    setEditGuardianName(s.guardianName || "");
    setEditGuardianPhone(s.guardianPhone || "");
    setEditStudentError(null);
  };

  const handleSaveStudentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentToEdit) return;
    setEditStudentSaving(true);
    setEditStudentError(null);
    const res = await saveAcademyStudentAction({
      id: studentToEdit.id,
      name: editStudentName.trim(),
      phone: editStudentPhone.trim(),
      email: editStudentEmail.trim(),
      address: editStudentAddress.trim(),
      guardianName: editGuardianName.trim(),
      guardianPhone: editGuardianPhone.trim(),
    });
    setEditStudentSaving(false);
    if (!res.success) {
      setEditStudentError(res.error || "Failed to update student");
      return;
    }
    setStudentToEdit(null);
    showToast("Student profile updated.");
    refreshData();
  };

  const handleDeleteTutor = async (t: AcademyTutorRow) => {
    if (!window.confirm(`Delete tutor "${t.name}"?`)) return;
    setBusyId(t.id);
    const res = await deleteAcademyTutorAction(t.id);
    setBusyId(null);
    if (!res.success) {
      showToast(res.error || "Cannot delete tutor");
      return;
    }
    showToast("Tutor removed.");
    refreshData();
  };

  const handleDeleteCourse = async (c: AcademyCourseRow) => {
    if (!window.confirm(`Delete course "${c.name}"?`)) return;
    setBusyId(c.id);
    const res = await deleteAcademyCourseAction(c.id);
    setBusyId(null);
    if (!res.success) {
      showToast(res.error || "Cannot delete course");
      return;
    }
    if (selectedCourseId === c.id) setSelectedCourseId(null);
    showToast("Course removed.");
    refreshData();
  };

  const handleDeleteBatch = async (b: AcademyBatchRow) => {
    if (!window.confirm(`Delete batch "${b.name}"?`)) return;
    setBusyId(b.id);
    const res = await deleteAcademyBatchAction(b.id);
    setBusyId(null);
    if (!res.success) {
      showToast(res.error || "Cannot delete batch");
      return;
    }
    showToast("Batch removed.");
    refreshData();
  };

  const handleToggleBatchCancel = async (b: AcademyBatchRow) => {
    const cancel = b.status !== "cancelled";
    const msg = cancel
      ? `Cancel batch "${b.name}"?`
      : `Restore batch "${b.name}" back to auto-schedule?`;
    if (!window.confirm(msg)) return;
    setBusyId(b.id);
    const res = await toggleAcademyBatchCancelAction({ batchId: b.id, cancel });
    setBusyId(null);
    if (!res.success) {
      showToast(res.error || "Unable to update batch status");
      return;
    }
    showToast(cancel ? "Batch cancelled." : "Batch restored.");
    refreshData();
  };

  const handleDeleteExpense = async (
    expenseId: string,
    desc: string,
    hasStockTransfer: boolean,
  ) => {
    const confirmMsg = hasStockTransfer
      ? `Delete "${desc}"? This will restore transferred stock back to Salon Inventory and cancel the linked Salon transfer order.`
      : `Delete expense "${desc}"?`;
    if (!window.confirm(confirmMsg)) return;
    setBusyId(expenseId);
    const res = await deleteAcademyExpenseAction(expenseId);
    setBusyId(null);
    if (!res.success) {
      showToast(res.error || "Failed to delete expense");
      return;
    }
    showToast(
      hasStockTransfer
        ? "Expense deleted & Salon stock restored."
        : "Expense deleted.",
    );
    refreshData();
  };

  const openWhatsAppFeeReminder = (enr: AcademyEnrollmentRow) => {
    const digits = getPhoneDigits(enr.studentPhone);
    if (!digits) return;
    const dueLine = enr.dueDate
      ? `\nDue Date: ${formatDisplayDate(enr.dueDate)}`
      : "";
    const msg =
      `Hello ${enr.studentName},\n` +
      `Greetings from *${initialData.academyName}*! 🎓\n\n` +
      `Reminder for enrollment *${enr.enrollmentNumber}* (${enr.courseName} — ${enr.batchName}):\n` +
      `• Net Course Fee: ${formatRupee(enr.netFee)}\n` +
      `• Paid So Far: ${formatRupee(enr.amountPaid)}\n` +
      `• Pending Balance: *${formatRupee(enr.amountPending)}*${dueLine}\n\n` +
      `Thank you!`;
    window.open(
      `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  // Filtered datasets
  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return initialData.courses;
    return initialData.courses.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.defaultTutorName.toLowerCase().includes(q),
    );
  }, [initialData.courses, courseSearch]);

  const batchCourseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of initialData.courses) {
      map.set(c.id, c.name);
    }
    for (const b of initialData.batches) {
      if (b.courseId && b.courseName && !map.has(b.courseId)) {
        map.set(b.courseId, b.courseName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [initialData.courses, initialData.batches]);

  const expenseCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    if (isOwnerOrAdmin) set.add("Tutor Salary");
    if (hasShopAccess) set.add("Salon Product Usage");
    for (const ex of initialData.expenses) {
      if (!ex.category) continue;
      if (
        !isOwnerOrAdmin &&
        (ex.category === "Tutor Salary" || ex.category === "Tutor Commission")
      ) {
        continue;
      }
      if (!hasShopAccess && ex.category === "Salon Product Usage") continue;
      set.add(ex.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [initialData.expenses, isOwnerOrAdmin, hasShopAccess]);

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return initialData.batches.filter((b) => {
      if (batchCourseFilter !== "all" && b.courseId !== batchCourseFilter)
        return false;
      if (batchStatusFilter !== "all" && b.status !== batchStatusFilter)
        return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.courseName.toLowerCase().includes(q) ||
        b.tutorName.toLowerCase().includes(q)
      );
    });
  }, [initialData.batches, batchSearch, batchCourseFilter, batchStatusFilter]);

  const studentSummaryRows = useMemo(() => {
    const byStudent = new Map<string, AcademyEnrollmentRow[]>();
    for (const enr of initialData.enrollments) {
      const list = byStudent.get(enr.studentId) || [];
      list.push(enr);
      byStudent.set(enr.studentId, list);
    }

    const q = enrollmentSearch.trim().toLowerCase();
    return initialData.students
      .map((student) => {
        const list = byStudent.get(student.id) || [];
        const activeCount = list.filter((e) => e.status === "active").length;
        const completedCount = list.filter(
          (e) => e.status === "completed",
        ).length;
        const droppedCount = list.filter((e) => e.status === "dropped").length;
        const totalNet = list.reduce(
          (s, e) => (e.status !== "dropped" ? s + e.netFee : s),
          0,
        );
        const totalPaid = list.reduce((s, e) => s + e.amountPaid, 0);
        const totalPending = list.reduce(
          (s, e) => (e.status === "active" ? s + e.amountPending : s),
          0,
        );
        return {
          student,
          enrollments: list,
          activeCoursesCount: activeCount,
          completedCoursesCount: completedCount,
          droppedCoursesCount: droppedCount,
          totalNet,
          totalPaid,
          totalPending,
        };
      })
      .filter((row) => {
        if (enrollmentFilter === "active" && row.activeCoursesCount === 0)
          return false;
        if (enrollmentFilter === "pending" && row.totalPending <= 0)
          return false;
        if (enrollmentFilter === "completed" && row.completedCoursesCount === 0)
          return false;
        if (enrollmentFilter === "dropped" && row.droppedCoursesCount === 0)
          return false;
        if (!q) return true;
        return (
          row.student.name.toLowerCase().includes(q) ||
          row.student.phone.toLowerCase().includes(q) ||
          row.student.email.toLowerCase().includes(q) ||
          row.enrollments.some(
            (e) =>
              e.enrollmentNumber.toLowerCase().includes(q) ||
              e.batchName.toLowerCase().includes(q) ||
              e.courseName.toLowerCase().includes(q),
          )
        );
      });
  }, [
    initialData.students,
    initialData.enrollments,
    enrollmentSearch,
    enrollmentFilter,
  ]);

  const selectedStudentObj = useMemo(
    () =>
      selectedStudentId
        ? initialData.students.find((s) => s.id === selectedStudentId) || null
        : null,
    [initialData.students, selectedStudentId],
  );

  const selectedBatchObj = useMemo(
    () =>
      selectedBatchId
        ? initialData.batches.find((b) => b.id === selectedBatchId) || null
        : null,
    [initialData.batches, selectedBatchId],
  );

  const selectedCourseObj = useMemo(
    () =>
      selectedCourseId
        ? initialData.courses.find((c) => c.id === selectedCourseId) || null
        : null,
    [initialData.courses, selectedCourseId],
  );

  const visibleExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    return initialData.expenses.filter((ex) => {
      if (
        !isOwnerOrAdmin &&
        (ex.category === "Tutor Salary" || ex.category === "Tutor Commission")
      ) {
        return false;
      }
      if (
        expenseCategoryFilter !== "all" &&
        ex.category !== expenseCategoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ex.description.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.tutorName.toLowerCase().includes(q) ||
        ex.sourceProductName.toLowerCase().includes(q)
      );
    });
  }, [
    initialData.expenses,
    isOwnerOrAdmin,
    expenseCategoryFilter,
    expenseSearch,
  ]);

  const activeBatches = useMemo(
    () =>
      initialData.batches.filter(
        (b) => b.status === "upcoming" || b.status === "ongoing",
      ),
    [initialData.batches],
  );

  const pendingFeeEnrollments = useMemo(
    () =>
      initialData.enrollments.filter(
        (e) => e.status === "active" && e.amountPending > 0,
      ),
    [initialData.enrollments],
  );

  // Today's IST schedule context for the Overview classes timeline
  const istNow = new Date(Date.now() + 330 * 60 * 1000);
  const istWeekdays = [
    "Sun",
    "Mon",
    "Tue",
    "Wed",
    "Thu",
    "Fri",
    "Sat",
  ] as const;
  const todayWeekday = istWeekdays[istNow.getUTCDay()];
  const todayYmd = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, "0")}-${String(istNow.getUTCDate()).padStart(2, "0")}`;
  const nowIstMinutes = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  const todayLabel = istNow.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });

  const todaysClassBatches = useMemo(() => {
    return initialData.batches
      .filter((b) => {
        if (b.status !== "ongoing" && b.status !== "upcoming") return false;
        if (b.startDate > todayYmd || b.endDate < todayYmd) return false;
        return b.daysOfWeek.includes(todayWeekday);
      })
      .sort((a, b) => {
        const effA = getEffectiveBatchSlotForDate(a, todayYmd);
        const effB = getEffectiveBatchSlotForDate(b, todayYmd);
        return effA.startMinutes - effB.startMinutes;
      });
  }, [initialData.batches, todayYmd, todayWeekday]);

  const upcomingTodayBatches = useMemo(() => {
    return todaysClassBatches.filter((b) => {
      const eff = getEffectiveBatchSlotForDate(b, todayYmd);
      return nowIstMinutes < eff.startMinutes;
    });
  }, [todaysClassBatches, todayYmd, nowIstMinutes]);

  const currentTabMeta =
    ACADEMY_NAV_ITEMS.find((i) => i.id === activeTab) || ACADEMY_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-galla-paper flex">
      <AcademySidebar
        activeTab={activeTab}
        onSelectTab={selectTab}
        role={role}
        academyName={academyProfile.name || initialData.academyName}
        profileImageUrl={academyProfile.profileImageUrl}
        hasShopAccess={hasShopAccess}
        isAcademySubdomain={isAcademySubdomain}
        onLockCounter={handleLockCounter}
        onOpenChangePins={() => setChangePinOpen(true)}
        isOpenMobile={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className="flex-1 min-w-0 pb-24 lg:pb-10">
        {/* Top Header */}
        <header className="sticky top-0 z-10 border-b border-galla-line bg-galla-surface/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="rounded-xl border border-galla-line p-2 text-galla-ink hover:bg-galla-paper lg:hidden cursor-pointer"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="font-heading text-lg font-bold text-galla-ink truncate sm:text-xl">
                    {currentTabMeta.label}
                  </h1>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider ${
                      role === "owner"
                        ? "bg-galla-teal-soft text-galla-teal"
                        : role === "admin"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {role}
                  </span>
                </div>
                <p className="text-xs text-galla-ink-soft truncate hidden sm:block">
                  {academyProfile.name || initialData.academyName} · Separate
                  Academy Workspace
                </p>
              </div>
            </div>
          </div>

          {role === "admin" && (
            <div className="border-t border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs font-medium text-amber-900">
              HQ Support Mode active for{" "}
              <strong>{initialData.academyName}</strong>.
            </div>
          )}
        </header>

        {/* Toast Notification */}
        {toastMsg && (
          <div className="fixed bottom-24 right-4 z-40 rounded-xl border border-galla-line bg-galla-ink px-4 py-2.5 text-xs font-semibold text-white shadow-xl lg:bottom-6">
            {toastMsg}
          </div>
        )}

        {/* Main Workspace Container */}
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
          {/* ─── TAB 1: OVERVIEW ─────────────────────────────────────────── */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              {/* Quick Actions Banner */}
              <div className="flex flex-col gap-4 rounded-2xl border border-galla-line bg-galla-surface p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-heading text-xl font-bold text-galla-ink">
                    Today&apos;s Academy Snapshot
                  </h2>
                  <p className="text-xs text-galla-ink-soft">
                    Manage batches, student admissions, tuition installments
                    &amp; tutor scheduling without overlaps.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultEnrollBatchId(undefined);
                      setDefaultEnrollStudentId(undefined);
                      setEnrollModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                  >
                    <GraduationCap className="h-4 w-4" />+ Enroll Student
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBatchToEdit(null);
                      setDefaultBatchCourseId(undefined);
                      setBatchModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-paper px-4 py-2.5 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
                  >
                    <CalendarClock className="h-4 w-4 text-galla-teal" />+ New
                    Batch
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpenseModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-galla-line bg-galla-paper px-4 py-2.5 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
                  >
                    <Wallet className="h-4 w-4 text-galla-teal" />+ Record
                    Expense
                  </button>
                </div>
              </div>

              {/* Today's Operational KPI Cards (Staff sees Today only) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    <span>Today&apos;s Fees Collected</span>
                    <IndianRupee className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                    {formatRupee(initialData.todayFeesCollected)}
                  </div>
                  <div className="mt-1 text-xs text-galla-ink-soft">
                    Admission &amp; installments received today
                  </div>
                </div>

                <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    <span>Today&apos;s Expenses</span>
                    <Wallet className="h-4 w-4 text-red-600" />
                  </div>
                  <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                    {formatRupee(initialData.todayExpensesTotal)}
                  </div>
                  <div className="mt-1 text-xs text-galla-ink-soft">
                    {isOwnerOrAdmin
                      ? "Includes today's payouts & supplies"
                      : "Today's operational supplies"}
                  </div>
                </div>

                <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    <span>Pending Tuition Dues</span>
                    <Clock className="h-4 w-4 text-amber-600" />
                  </div>
                  <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                    {formatRupee(initialData.pendingFeesTotal)}
                  </div>
                  <div className="mt-1 text-xs text-galla-ink-soft">
                    {pendingFeeEnrollments.length} student
                    {pendingFeeEnrollments.length === 1 ? "" : "s"} with dues
                  </div>
                </div>

                <div className="rounded-2xl border border-galla-line bg-galla-surface p-5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-galla-ink-soft">
                    <span>Active Running Batches</span>
                    <CalendarClock className="h-4 w-4 text-galla-teal" />
                  </div>
                  <div className="mt-2 font-heading text-2xl font-bold text-galla-ink">
                    {activeBatches.length}
                  </div>
                  <div className="mt-1 text-xs text-galla-ink-soft">
                    {initialData.courses.length} course
                    {initialData.courses.length === 1 ? "" : "s"} ·{" "}
                    {initialData.tutors.length} tutor
                    {initialData.tutors.length === 1 ? "" : "s"}
                  </div>
                </div>
              </div>

              {/* Overview 2-Tab Panel: Today's Classes Timeline & Pending Fees */}
              <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-galla-line px-5 pt-3">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setOverviewSubTab("timeline")}
                      className={`inline-flex items-center gap-2 border-b-2 px-3 py-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        overviewSubTab === "timeline"
                          ? "border-galla-teal text-galla-teal"
                          : "border-transparent text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      <CalendarClock className="h-4 w-4" />
                      <span>
                        Today&apos;s Classes Timeline (
                        {todaysClassBatches.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOverviewSubTab("pending_fees")}
                      className={`inline-flex items-center gap-2 border-b-2 px-3 py-3 text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                        overviewSubTab === "pending_fees"
                          ? "border-galla-teal text-galla-teal"
                          : "border-transparent text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      <IndianRupee className="h-4 w-4" />
                      <span>Pending Fees ({pendingFeeEnrollments.length})</span>
                      {initialData.pendingFeesTotal > 0 && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10.5px] font-bold text-red-600">
                          {formatRupee(initialData.pendingFeesTotal)}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="pb-2 text-xs text-galla-ink-soft">
                    {overviewSubTab === "timeline" ? (
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-medium">{todayLabel}</span>
                        {upcomingTodayBatches.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setTodayScheduleModal({
                                mode: "holiday",
                                batch: null,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                          >
                            <CalendarOff className="h-3.5 w-3.5" />
                            Declare Holiday Today
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => selectTab("batches")}
                          className="font-semibold text-galla-teal hover:underline cursor-pointer"
                        >
                          All Batches →
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEnrollmentFilter("pending");
                          selectTab("students");
                        }}
                        className="font-semibold text-galla-teal hover:underline cursor-pointer"
                      >
                        Open Full Ledger →
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-5">
                  {overviewSubTab === "timeline" ? (
                    todaysClassBatches.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-galla-line p-8 text-center space-y-2">
                        <CalendarClock className="mx-auto h-8 w-8 text-galla-ink-soft/60" />
                        <p className="text-sm font-semibold text-galla-ink">
                          No Classes Scheduled Today ({todayLabel})
                        </p>
                        <p className="text-xs text-galla-ink-soft">
                          Only ongoing/upcoming batches with a {todayWeekday}{" "}
                          class slot within their date range appear here.
                        </p>
                        <button
                          type="button"
                          onClick={() => selectTab("batches")}
                          className="mt-2 inline-flex items-center gap-1 rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
                        >
                          Browse All Batches ({activeBatches.length})
                        </button>
                      </div>
                    ) : (
                      <div className="relative ml-2 border-l-2 border-galla-line pl-6 space-y-4">
                        {todaysClassBatches.map((b) => {
                          const effSlot = getEffectiveBatchSlotForDate(
                            b,
                            todayYmd,
                          );
                          const isHoliday = effSlot.overrideType === "holiday";
                          const isRescheduled =
                            effSlot.overrideType === "rescheduled";
                          const isLiveNow =
                            !isHoliday &&
                            nowIstMinutes >= effSlot.startMinutes &&
                            nowIstMinutes < effSlot.endMinutes;
                          const isDoneToday =
                            !isHoliday && nowIstMinutes >= effSlot.endMinutes;
                          const canModifyToday =
                            nowIstMinutes < effSlot.startMinutes;
                          const slotStateLabel = isHoliday
                            ? "Holiday Declared"
                            : isLiveNow
                              ? "Live Now"
                              : isDoneToday
                                ? "Completed Today"
                                : isRescheduled
                                  ? "Rescheduled Today"
                                  : "Upcoming Slot";
                          return (
                            <div
                              key={b.id}
                              className={`relative rounded-xl border p-4 transition ${
                                isHoliday
                                  ? "border-amber-200 bg-amber-50/40"
                                  : isLiveNow
                                    ? "border-emerald-300 bg-emerald-50/40"
                                    : "border-galla-line bg-galla-paper/50"
                              }`}
                            >
                              <span
                                className={`absolute -left-[31px] top-5 h-3.5 w-3.5 rounded-full border-2 border-galla-surface ${
                                  isHoliday
                                    ? "bg-amber-500"
                                    : isLiveNow
                                      ? "bg-emerald-600 ring-4 ring-emerald-500/20"
                                      : isDoneToday
                                        ? "bg-slate-400"
                                        : "bg-galla-teal"
                                }`}
                              />
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`font-mono text-xs font-bold ${
                                        isHoliday
                                          ? "line-through text-galla-ink-soft"
                                          : "text-galla-teal"
                                      }`}
                                    >
                                      {formatMinutesTo12h(effSlot.startMinutes)}{" "}
                                      – {formatMinutesTo12h(effSlot.endMinutes)}
                                    </span>
                                    {isRescheduled && (
                                      <span className="text-[11px] text-galla-ink-soft line-through">
                                        {formatMinutesTo12h(b.startMinutes)} –{" "}
                                        {formatMinutesTo12h(b.endMinutes)}
                                      </span>
                                    )}
                                    <span
                                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                                        isHoliday
                                          ? "bg-amber-100 text-amber-800"
                                          : isLiveNow
                                            ? "bg-emerald-100 text-emerald-800"
                                            : isDoneToday
                                              ? "bg-slate-100 text-slate-600"
                                              : isRescheduled
                                                ? "bg-blue-100 text-blue-800"
                                                : "bg-galla-teal-soft text-galla-teal"
                                      }`}
                                    >
                                      {slotStateLabel}
                                    </span>
                                  </div>
                                  <h4 className="font-heading text-base font-bold text-galla-ink truncate">
                                    {b.name}
                                  </h4>
                                  <p className="text-xs text-galla-ink-soft">
                                    {b.courseName} · Tutor:{" "}
                                    <strong className="text-galla-ink">
                                      {b.tutorName}
                                    </strong>
                                    {effSlot.reason
                                      ? ` · ${effSlot.reason}`
                                      : ""}
                                  </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <div className="text-right text-xs mr-1">
                                    <div className="font-bold text-galla-ink">
                                      {b.maxSeats
                                        ? `${b.enrolledCount} / ${b.maxSeats} seats`
                                        : `${b.enrolledCount} students`}
                                    </div>
                                  </div>
                                  {canModifyToday && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setTodayScheduleModal({
                                            mode: "reschedule",
                                            batch: b,
                                          })
                                        }
                                        title="Change Today's Batch Timing Only"
                                        className="inline-flex items-center gap-1 rounded-xl border border-galla-line bg-galla-surface px-2.5 py-1.5 text-xs font-semibold text-galla-ink hover:border-galla-teal cursor-pointer"
                                      >
                                        <Clock className="h-3.5 w-3.5 text-galla-teal" />
                                        Change Time
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setTodayScheduleModal({
                                            mode: "holiday",
                                            batch: b,
                                          })
                                        }
                                        title="Declare Holiday for Today"
                                        className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                                      >
                                        <CalendarOff className="h-3.5 w-3.5" />
                                        {isHoliday ? "Holiday Set" : "Holiday"}
                                      </button>
                                    </>
                                  )}
                                  {!isHoliday && b.enrolledCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAttendanceState({
                                          batch: b,
                                          dateYmd: todayYmd,
                                        })
                                      }
                                      title="Optional: Mark Today's Attendance"
                                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                                        b.todayPresentEnrollmentIds
                                          ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20"
                                          : "border-galla-line bg-galla-surface text-galla-ink hover:border-galla-teal"
                                      }`}
                                    >
                                      <ClipboardCheck className="h-3.5 w-3.5" />
                                      {b.todayPresentEnrollmentIds
                                        ? `Present (${b.todayPresentEnrollmentIds.length})`
                                        : "Attendance"}
                                    </button>
                                  )}
                                  {!isAcademyBatchFull(b) ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDefaultEnrollBatchId(b.id);
                                        setDefaultEnrollStudentId(undefined);
                                        setEnrollModalOpen(true);
                                      }}
                                      className="rounded-xl bg-galla-teal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                                    >
                                      Enroll
                                    </button>
                                  ) : (
                                    <span className="rounded-xl border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-600">
                                      Batch Full
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : pendingFeeEnrollments.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-galla-line p-8 text-center text-xs text-galla-ink-soft">
                      All active student enrollments are settled in full.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {pendingFeeEnrollments.map((enr) => (
                        <div
                          key={enr.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-galla-line bg-galla-paper/60 p-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] font-bold text-galla-teal bg-galla-teal-soft px-2 py-0.5 rounded">
                                {enr.enrollmentNumber}
                              </span>
                              <span className="font-semibold text-sm text-galla-ink truncate">
                                {enr.studentName}
                              </span>
                              <span className="text-xs text-galla-ink-soft">
                                ({enr.studentPhone})
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-galla-ink-soft truncate">
                              {enr.courseName} · {enr.batchName}
                              {enr.dueDate
                                ? ` · Due ${formatDisplayDate(enr.dueDate)}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <div className="text-sm font-bold text-red-600">
                                {formatRupee(enr.amountPending)}
                              </div>
                              <div className="text-[11px] text-galla-ink-soft">
                                Paid {formatRupee(enr.amountPaid)} /{" "}
                                {formatRupee(enr.netFee)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openWhatsAppFeeReminder(enr)}
                              title="Send WhatsApp Reminder"
                              className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 p-2 text-emerald-700 hover:bg-emerald-500/20 cursor-pointer"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveEnrollment(enr)}
                              className="rounded-lg bg-galla-teal px-3 py-2 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                            >
                              Collect
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ─── TAB 2: COURSES ──────────────────────────────────────────── */}
          {activeTab === "courses" &&
            (selectedCourseObj ? (
              <CourseDetailView
                course={selectedCourseObj}
                defaultTutor={
                  initialData.tutors.find(
                    (t) => t.id === selectedCourseObj.defaultTutorId,
                  ) || null
                }
                batches={initialData.batches.filter(
                  (b) => b.courseId === selectedCourseObj.id,
                )}
                enrollments={initialData.enrollments.filter(
                  (e) => e.courseId === selectedCourseObj.id,
                )}
                busyDelete={busyId === selectedCourseObj.id}
                onBack={() => setSelectedCourseId(null)}
                onNewBatch={(courseId) => {
                  setBatchToEdit(null);
                  setDefaultBatchCourseId(courseId);
                  setBatchModalOpen(true);
                }}
                onEditCourse={(c) => {
                  setCourseToEdit(c);
                  setCourseModalOpen(true);
                }}
                onDeleteCourse={handleDeleteCourse}
                onOpenBatch={(bId) => {
                  setActiveTab("batches");
                  setSelectedCourseId(null);
                  setSelectedBatchId(bId);
                  if (typeof window !== "undefined") {
                    const nextUrl = buildTabUrl(isAcademySubdomain, "batches");
                    window.history.pushState({ tab: "batches" }, "", nextUrl);
                  }
                }}
                onEditBatch={(b) => {
                  setBatchToEdit(b);
                  setBatchModalOpen(true);
                }}
                onEnrollStudent={(bId) => {
                  setDefaultEnrollBatchId(bId);
                  setDefaultEnrollStudentId(undefined);
                  setEnrollModalOpen(true);
                }}
              />
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-galla-ink-soft" />
                    <input
                      type="text"
                      value={courseSearch}
                      onChange={(e) => setCourseSearch(e.target.value)}
                      placeholder="Search course name, category, or default tutor..."
                      className="w-full rounded-xl border border-galla-line bg-galla-surface py-2.5 pl-10 pr-4 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCourseToEdit(null);
                      setCourseModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Add Course
                  </button>
                </div>

                {filteredCourses.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-galla-line bg-galla-surface p-10 text-center">
                    <BookOpen className="mx-auto h-10 w-10 text-galla-ink-soft/60" />
                    <h3 className="mt-3 font-heading text-base font-bold text-galla-ink">
                      No Courses Found
                    </h3>
                    <p className="mt-1 text-xs text-galla-ink-soft">
                      Define your Makeup, Hair, Nails, or Complete Salon Academy
                      courses here.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-visible shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-galla-line bg-galla-paper/70 text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                            <th className="px-4 py-3">Course</th>
                            <th className="px-4 py-3">Category</th>
                            <th className="px-4 py-3">Duration</th>
                            <th className="px-4 py-3">Default Tutor</th>
                            <th className="px-4 py-3 text-right">Fee</th>
                            <th className="px-4 py-3 text-center">Batches</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-galla-line text-sm">
                          {filteredCourses.map((c) => {
                            const courseBatches = initialData.batches.filter(
                              (b) => b.courseId === c.id,
                            );
                            const isMenuOpen = openCourseMenuId === c.id;
                            return (
                              <tr
                                key={c.id}
                                onClick={() => setSelectedCourseId(c.id)}
                                className="hover:bg-galla-paper/40 transition cursor-pointer"
                              >
                                <td className="px-4 py-3.5 min-w-[220px]">
                                  <div className="font-heading font-bold text-galla-ink">
                                    {c.name}
                                  </div>
                                  {c.syllabus && (
                                    <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-galla-ink-soft">
                                      {c.syllabus}
                                    </p>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap">
                                  <span className="inline-block rounded-md bg-galla-teal-soft px-2 py-0.5 text-[11px] font-bold text-galla-teal">
                                    {c.category}
                                  </span>
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap text-xs text-galla-ink-soft">
                                  <strong className="text-galla-ink">
                                    {c.durationValue} {c.durationUnit}
                                  </strong>
                                  {c.totalSessions
                                    ? ` · ${c.totalSessions} sessions`
                                    : ""}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap text-xs text-galla-ink">
                                  {c.defaultTutorName || "Not assigned"}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap text-right font-heading font-bold text-galla-teal">
                                  {formatRupee(c.courseFee)}
                                </td>
                                <td className="px-4 py-3.5 whitespace-nowrap text-center text-xs font-semibold text-galla-ink">
                                  {courseBatches.length}
                                </td>
                                <td
                                  className="px-4 py-3.5 whitespace-nowrap text-right relative"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-block text-left">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenCourseMenuId(
                                          isMenuOpen ? null : c.id,
                                        )
                                      }
                                      aria-label={`Actions for ${c.name}`}
                                      className="rounded-lg border border-galla-line p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
                                    >
                                      <MoreVertical className="h-4 w-4" />
                                    </button>
                                    {isMenuOpen && (
                                      <div className="absolute right-4 top-11 z-30 w-40 rounded-xl border border-galla-line bg-galla-surface py-1.5 shadow-xl">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenCourseMenuId(null);
                                            setBatchToEdit(null);
                                            setDefaultBatchCourseId(c.id);
                                            setBatchModalOpen(true);
                                          }}
                                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-galla-teal hover:bg-galla-paper cursor-pointer"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                          New Batch
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setOpenCourseMenuId(null);
                                            setCourseToEdit(c);
                                            setCourseModalOpen(true);
                                          }}
                                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                                        >
                                          <Edit3 className="h-3.5 w-3.5" />
                                          Edit Course
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busyId === c.id}
                                          onClick={() => {
                                            setOpenCourseMenuId(null);
                                            handleDeleteCourse(c);
                                          }}
                                          className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                          Delete Course
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ))}

          {/* ─── TAB 3: BATCHES & SLOTS ──────────────────────────────────── */}
          {activeTab === "batches" &&
            (selectedBatchObj ? (
              <BatchDetailView
                batch={selectedBatchObj}
                course={
                  initialData.courses.find(
                    (c) => c.id === selectedBatchObj.courseId,
                  ) || null
                }
                tutor={
                  initialData.tutors.find(
                    (t) => t.id === selectedBatchObj.tutorId,
                  ) || null
                }
                enrollments={initialData.enrollments.filter(
                  (e) => e.batchId === selectedBatchObj.id,
                )}
                busyCancel={busyId === selectedBatchObj.id}
                onBack={() => setSelectedBatchId(null)}
                onEnrollStudent={(bId) => {
                  setDefaultEnrollBatchId(bId);
                  setDefaultEnrollStudentId(undefined);
                  setEnrollModalOpen(true);
                }}
                onEditBatch={(b) => {
                  setBatchToEdit(b);
                  setBatchModalOpen(true);
                }}
                onToggleCancel={handleToggleBatchCancel}
                onManageEnrollment={(enr) => setActiveEnrollment(enr)}
                onSendWhatsAppReminder={openWhatsAppFeeReminder}
                onOpenAttendance={(b, dateYmd) =>
                  setAttendanceState({ batch: b, dateYmd: dateYmd || todayYmd })
                }
                onOpenStudent={(sid) => {
                  setActiveTab("students");
                  setSelectedBatchId(null);
                  setSelectedStudentId(sid);
                  if (typeof window !== "undefined") {
                    const nextUrl = buildTabUrl(isAcademySubdomain, "students");
                    window.history.pushState({ tab: "students" }, "", nextUrl);
                  }
                }}
              />
            ) : (
              <div className="space-y-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-1 flex-wrap items-center gap-3">
                    <div className="relative flex-1 min-w-[220px] max-w-sm">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-galla-ink-soft" />
                      <input
                        type="text"
                        value={batchSearch}
                        onChange={(e) => setBatchSearch(e.target.value)}
                        placeholder="Search batch, course or tutor..."
                        className="w-full rounded-xl border border-galla-line bg-galla-surface py-2.5 pl-10 pr-4 text-sm text-galla-ink outline-none focus:border-galla-teal"
                      />
                    </div>
                    <select
                      aria-label="Filter batches by course"
                      value={batchCourseFilter}
                      onChange={(e) => setBatchCourseFilter(e.target.value)}
                      className="rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-sm font-medium text-galla-ink outline-none focus:border-galla-teal cursor-pointer max-w-full sm:max-w-[240px]"
                    >
                      <option value="all">All Courses</option>
                      {batchCourseOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex flex-wrap gap-1 rounded-xl border border-galla-line bg-galla-surface p-1">
                      {[
                        "all",
                        "upcoming",
                        "ongoing",
                        "completed",
                        "cancelled",
                      ].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setBatchStatusFilter(st)}
                          className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold capitalize transition cursor-pointer ${
                            batchStatusFilter === st
                              ? "bg-galla-teal text-white"
                              : "text-galla-ink-soft hover:text-galla-ink"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setBatchToEdit(null);
                      setDefaultBatchCourseId(
                        batchCourseFilter !== "all"
                          ? batchCourseFilter
                          : undefined,
                      );
                      setBatchModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Create Batch
                  </button>
                </div>

                {filteredBatches.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-galla-line bg-galla-surface p-10 text-center">
                    <CalendarClock className="mx-auto h-10 w-10 text-galla-ink-soft/60" />
                    <h3 className="mt-3 font-heading text-base font-bold text-galla-ink">
                      No Batches Scheduled
                    </h3>
                    <p className="mt-1 text-xs text-galla-ink-soft">
                      Schedule a batch with dates, weekdays, and time slots —
                      Galla prevents tutor &amp; student clashes automatically.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {filteredBatches.map((b) => {
                      const seatPct = b.maxSeats
                        ? Math.min(
                            100,
                            Math.round((b.enrolledCount / b.maxSeats) * 100),
                          )
                        : null;
                      return (
                        <div
                          key={b.id}
                          onClick={() => setSelectedBatchId(b.id)}
                          className="flex flex-col justify-between rounded-2xl border border-galla-line bg-galla-surface p-5 shadow-xs space-y-4 cursor-pointer transition hover:border-galla-teal/60 hover:shadow-md"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span
                                  className={`inline-block rounded-md px-2 py-0.5 text-[10.5px] font-bold uppercase ${
                                    b.status === "ongoing"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : b.status === "upcoming"
                                        ? "bg-galla-teal-soft text-galla-teal"
                                        : b.status === "cancelled"
                                          ? "bg-red-50 text-red-600"
                                          : "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {b.status}
                                </span>
                                <h3 className="mt-1 font-heading text-lg font-bold text-galla-ink">
                                  {b.name}
                                </h3>
                                <p className="text-xs font-medium text-galla-ink-soft">
                                  {b.courseName} · Tutor:{" "}
                                  <strong className="text-galla-ink">
                                    {b.tutorName}
                                  </strong>
                                </p>
                              </div>
                              <span className="font-heading text-base font-bold text-galla-teal">
                                {formatRupee(b.batchFee)}
                              </span>
                            </div>

                            <div className="rounded-xl border border-galla-line bg-galla-paper/60 p-3 space-y-1.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-galla-ink">
                                  {formatDisplayDate(b.startDate)} →{" "}
                                  {formatDisplayDate(b.endDate)}
                                </span>
                                <span className="font-bold text-galla-teal">
                                  {formatMinutesTo12h(b.startMinutes)} –{" "}
                                  {formatMinutesTo12h(b.endMinutes)}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {b.daysOfWeek.map((d) => {
                                  const customSlot = b.daySchedules?.find(
                                    (s) => s.day === d,
                                  );
                                  return (
                                    <span
                                      key={d}
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                        customSlot
                                          ? "border-galla-teal/40 bg-galla-teal-soft text-galla-teal"
                                          : "border-galla-line bg-galla-surface text-galla-ink-soft"
                                      }`}
                                    >
                                      {customSlot
                                        ? `${d} · ${formatMinutesTo12h(customSlot.startMinutes)}–${formatMinutesTo12h(customSlot.endMinutes)}`
                                        : d}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>

                            <div>
                              <div className="flex items-center justify-between text-xs text-galla-ink-soft">
                                <span>
                                  Enrolled:{" "}
                                  <strong className="text-galla-ink">
                                    {b.enrolledCount}
                                  </strong>
                                  {b.maxSeats
                                    ? ` / ${b.maxSeats} seats`
                                    : " students"}
                                </span>
                                {seatPct !== null && (
                                  <span>{seatPct}% filled</span>
                                )}
                              </div>
                              {seatPct !== null && (
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-galla-paper">
                                  <div
                                    className={`h-full rounded-full ${
                                      seatPct >= 100
                                        ? "bg-red-600"
                                        : "bg-galla-teal"
                                    }`}
                                    style={{ width: `${seatPct}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </div>

                          <div
                            className="flex flex-wrap items-center justify-between gap-2 border-t border-galla-line pt-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {b.status === "upcoming" ||
                            b.status === "ongoing" ? (
                              !isAcademyBatchFull(b) ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDefaultEnrollBatchId(b.id);
                                    setDefaultEnrollStudentId(undefined);
                                    setEnrollModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-galla-teal px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 cursor-pointer"
                                >
                                  <GraduationCap className="h-3.5 w-3.5" />
                                  Enroll Student
                                </button>
                              ) : (
                                <span className="text-xs font-semibold text-red-600">
                                  Batch Full
                                </span>
                              )
                            ) : (
                              <span className="text-xs text-galla-ink-soft">
                                Enrollment closed
                              </span>
                            )}

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === b.id}
                                onClick={() => handleToggleBatchCancel(b)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                                  b.status === "cancelled"
                                    ? "border-emerald-600/30 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                    : "border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                                }`}
                                title={
                                  b.status === "cancelled"
                                    ? "Restore Batch"
                                    : "Cancel Batch"
                                }
                              >
                                {b.status === "cancelled" ? (
                                  <>
                                    <RotateCcw className="h-3 w-3" />
                                    Restore
                                  </>
                                ) : (
                                  <>
                                    <Ban className="h-3 w-3" />
                                    Cancel
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBatchToEdit(b);
                                  setBatchModalOpen(true);
                                }}
                                className="rounded-lg p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
                                title="Edit Batch"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busyId === b.id}
                                onClick={() => handleDeleteBatch(b)}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                                title="Delete Batch"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

          {/* ─── TAB 4: STUDENTS & FEES (1 Row / Student → Click Detail Page) ─ */}
          {activeTab === "students" &&
            (selectedStudentObj ? (
              <StudentDetailView
                student={selectedStudentObj}
                enrollments={initialData.enrollments.filter(
                  (e) => e.studentId === selectedStudentObj.id,
                )}
                batches={initialData.batches}
                onBack={() => setSelectedStudentId(null)}
                onEditStudent={openEditStudent}
                onEnrollBatch={(sid) => {
                  setDefaultEnrollStudentId(sid);
                  setDefaultEnrollBatchId(undefined);
                  setEnrollModalOpen(true);
                }}
                onManageEnrollment={(enr) => setActiveEnrollment(enr)}
                onSendWhatsAppReminder={openWhatsAppFeeReminder}
              />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-galla-ink-soft" />
                    <input
                      type="text"
                      value={enrollmentSearch}
                      onChange={(e) => setEnrollmentSearch(e.target.value)}
                      placeholder="Search student name, phone, batch or AC#..."
                      className="w-full rounded-xl border border-galla-line bg-galla-surface py-2.5 pl-10 pr-4 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDefaultEnrollBatchId(undefined);
                      setDefaultEnrollStudentId(undefined);
                      setEnrollModalOpen(true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Enroll Student
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "all", label: "All Students" },
                      { id: "active", label: "Active" },
                      { id: "pending", label: "Fee Pending" },
                      { id: "completed", label: "Completed" },
                      { id: "dropped", label: "Dropped" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setEnrollmentFilter(f.id)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                        enrollmentFilter === f.id
                          ? "border-galla-teal bg-galla-teal text-white"
                          : "border-galla-line bg-galla-surface text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {studentSummaryRows.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-galla-line bg-galla-surface p-10 text-center text-sm text-galla-ink-soft">
                    No matching students found.
                  </div>
                ) : (
                  <div className="rounded-2xl border border-galla-line bg-galla-surface overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-galla-line bg-galla-paper/70 text-[11px] font-bold uppercase tracking-wider text-galla-ink-soft">
                            <th className="px-4 py-3">Student</th>
                            <th className="px-4 py-3 text-center">
                              Courses Enrolled
                            </th>
                            <th className="px-4 py-3 text-right">Total Fees</th>
                            <th className="px-4 py-3 text-right">Paid</th>
                            <th className="px-4 py-3 text-right">Pending</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-galla-line text-sm">
                          {studentSummaryRows.map((row) => (
                            <tr
                              key={row.student.id}
                              onClick={() =>
                                setSelectedStudentId(row.student.id)
                              }
                              className="hover:bg-galla-paper/50 transition cursor-pointer"
                            >
                              <td className="px-4 py-3.5 min-w-[210px]">
                                <div className="font-heading font-bold text-galla-ink">
                                  {row.student.name}
                                </div>
                                <div className="text-xs text-galla-ink-soft">
                                  {row.student.phone}
                                  {row.student.address
                                    ? ` · ${row.student.address}`
                                    : ""}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap text-center">
                                <span
                                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
                                    row.activeCoursesCount > 0
                                      ? "bg-galla-teal-soft text-galla-teal"
                                      : "border border-galla-line bg-galla-paper text-galla-ink-soft"
                                  }`}
                                >
                                  {row.activeCoursesCount}{" "}
                                  {row.activeCoursesCount === 1
                                    ? "Course"
                                    : "Courses"}
                                </span>
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-galla-ink">
                                {formatRupee(row.totalNet)}
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-emerald-600">
                                {formatRupee(row.totalPaid)}
                              </td>
                              <td
                                className={`px-4 py-3.5 whitespace-nowrap text-right font-bold ${
                                  row.totalPending > 0
                                    ? "text-red-600"
                                    : "text-galla-ink-soft"
                                }`}
                              >
                                {formatRupee(row.totalPending)}
                              </td>
                              <td
                                className="px-4 py-3.5 whitespace-nowrap text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditStudent(row.student)}
                                    title="Edit Student Profile"
                                    className="rounded-lg border border-galla-line p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDefaultEnrollStudentId(row.student.id);
                                      setDefaultEnrollBatchId(undefined);
                                      setEnrollModalOpen(true);
                                    }}
                                    title="Enroll in Batch"
                                    className="rounded-lg border border-galla-line p-1.5 text-galla-teal hover:bg-galla-teal-soft cursor-pointer"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedStudentId(row.student.id)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-galla-teal-soft px-2.5 py-1.5 text-xs font-semibold text-galla-teal hover:bg-galla-teal/15 cursor-pointer"
                                  >
                                    <span>View</span>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            ))}

          {/* ─── TAB 5: TUTORS ───────────────────────────────────────────── */}
          {activeTab === "tutors" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-heading text-lg font-bold text-galla-ink">
                    Academy Tutors &amp; Faculty
                  </h2>
                  <p className="text-xs text-galla-ink-soft">
                    {isOwnerOrAdmin
                      ? "Tutors cannot be double-booked across overlapping batch schedules."
                      : "Tutor compensation & commission rates are hidden in Staff mode."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTutorToEdit(null);
                    setTutorModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Add Tutor
                </button>
              </div>

              {initialData.tutors.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-galla-line bg-galla-surface p-10 text-center">
                  <UserCheck className="mx-auto h-10 w-10 text-galla-ink-soft/60" />
                  <h3 className="mt-3 font-heading text-base font-bold text-galla-ink">
                    No Tutors Added Yet
                  </h3>
                  <p className="mt-1 text-xs text-galla-ink-soft">
                    Add your instructors first so you can assign them to courses
                    and clash-free batches.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {initialData.tutors.map((t) => {
                    const assignedBatches = initialData.batches.filter(
                      (b) =>
                        b.tutorId === t.id &&
                        (b.status === "upcoming" || b.status === "ongoing"),
                    ).length;
                    return (
                      <div
                        key={t.id}
                        className="flex flex-col justify-between rounded-2xl border border-galla-line bg-galla-surface p-5 space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-heading text-lg font-bold text-galla-ink">
                                {t.name}
                              </h3>
                              <p className="text-xs font-medium text-galla-teal">
                                {t.specialization || "Academy Instructor"}
                              </p>
                            </div>
                            <span className="rounded-md bg-galla-paper px-2 py-0.5 text-xs font-semibold text-galla-ink-soft">
                              {assignedBatches} active batch
                              {assignedBatches === 1 ? "" : "es"}
                            </span>
                          </div>

                          {(t.phone || t.email) && (
                            <p className="text-xs text-galla-ink-soft">
                              {[t.phone, t.email].filter(Boolean).join(" · ")}
                            </p>
                          )}

                          {isOwnerOrAdmin && (
                            <div className="rounded-xl border border-galla-line bg-galla-paper/60 px-3 py-2 text-xs">
                              <span className="text-galla-ink-soft">
                                Pay Model:{" "}
                              </span>
                              <strong className="text-galla-ink">
                                {t.payType === "salary"
                                  ? `Fixed Salary · ${formatRupee(t.payRate)}/mo`
                                  : t.payType === "commission_pct"
                                    ? `${t.payRate}% Batch Commission`
                                    : `${formatRupee(t.payRate)} / student`}
                              </strong>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-1 border-t border-galla-line pt-3">
                          <button
                            type="button"
                            onClick={() => {
                              setTutorToEdit(t);
                              setTutorModalOpen(true);
                            }}
                            className="rounded-lg p-1.5 text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer"
                            title="Edit Tutor"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => handleDeleteTutor(t)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                            title="Delete Tutor"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ─── TAB 6: EXPENSES ─────────────────────────────────────────── */}
          {activeTab === "expenses" && (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-1 flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-galla-ink-soft" />
                    <input
                      type="text"
                      value={expenseSearch}
                      onChange={(e) => setExpenseSearch(e.target.value)}
                      placeholder="Search description, tutor or salon product..."
                      className="w-full rounded-xl border border-galla-line bg-galla-surface py-2.5 pl-10 pr-4 text-sm text-galla-ink outline-none focus:border-galla-teal"
                    />
                  </div>
                  <select
                    value={expenseCategoryFilter}
                    onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                    className="rounded-xl border border-galla-line bg-galla-surface px-3.5 py-2.5 text-xs font-semibold text-galla-ink outline-none focus:border-galla-teal"
                  >
                    <option value="all">All Categories</option>
                    {expenseCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setExpenseModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Record Expense
                </button>
              </div>

              {!isOwnerOrAdmin && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                  Staff view shows{" "}
                  <strong>today&apos;s operational expenses only</strong>. Tutor
                  payouts and historical expenses are restricted to the Owner
                  PIN.
                </div>
              )}

              {visibleExpenses.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-galla-line bg-galla-surface p-10 text-center text-sm text-galla-ink-soft">
                  No Academy expenses recorded{" "}
                  {isOwnerOrAdmin ? "yet" : "for today"}.
                </div>
              ) : (
                <div className="divide-y divide-galla-line overflow-hidden rounded-2xl border border-galla-line bg-galla-surface">
                  {visibleExpenses.map((ex) => {
                    const hasTransfer = Boolean(ex.sourceProductId);
                    return (
                      <div
                        key={ex.id}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-galla-teal-soft px-2 py-0.5 text-[11px] font-bold text-galla-teal">
                              {ex.category}
                            </span>
                            {hasTransfer && ex.linkedOrderNumber && (
                              <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-amber-800">
                                Salon Income #{ex.linkedOrderNumber}
                              </span>
                            )}
                            <span className="text-xs text-galla-ink-soft">
                              {formatDisplayDate(ex.expenseDate)} ·{" "}
                              <span className="uppercase">
                                {ex.paymentMode.replace("_", " ")}
                              </span>
                            </span>
                          </div>
                          <p className="font-semibold text-sm text-galla-ink">
                            {ex.description}
                          </p>
                          {(ex.tutorName ||
                            ex.batchName ||
                            ex.sourceProductName) && (
                            <p className="text-xs text-galla-ink-soft">
                              {[
                                ex.tutorName ? `Tutor: ${ex.tutorName}` : "",
                                ex.batchName ? `Batch: ${ex.batchName}` : "",
                                ex.sourceProductName
                                  ? `From Salon Stock: ${ex.sourceProductName} (${ex.sourceQuantity} pcs @ ${formatRupee(ex.sourceUnitCost || 0)})`
                                  : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <span className="font-heading text-base font-bold text-red-600">
                            -{formatRupee(ex.amount)}
                          </span>
                          {isOwnerOrAdmin && (
                            <button
                              type="button"
                              disabled={busyId === ex.id}
                              onClick={() =>
                                handleDeleteExpense(
                                  ex.id,
                                  ex.description,
                                  hasTransfer,
                                )
                              }
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-40"
                              title="Delete Expense"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ─── TAB 7: ANALYTICS (Owner / Admin Only) ───────────────────── */}
          {activeTab === "analytics" && isOwnerOrAdmin && (
            <AcademyAnalyticsPanel />
          )}

          {/* ─── TAB 8: PROFILE & SETTINGS (Owner / Admin Only) ──────────── */}
          {activeTab === "profile" && isOwnerOrAdmin && (
            <ProfileTab
              salonProfile={academyProfile}
              variant="academy"
              onUpdateProfile={(updated) => {
                setAcademyProfile(updated);
                refreshData();
              }}
            />
          )}
        </div>
      </main>

      {/* Mobile Bottom Nav Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-20 flex items-center justify-around border-t border-galla-line bg-galla-surface/95 px-2 py-2 backdrop-blur-md lg:hidden">
        {(
          [
            { id: "overview", label: "Overview", icon: Home },
            { id: "batches", label: "Batches", icon: CalendarClock },
            { id: "students", label: "Students", icon: GraduationCap },
            { id: "expenses", label: "Expenses", icon: Wallet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                active ? "text-galla-teal" : "text-galla-ink-soft"
              }`}
            >
              <Icon className="h-4.5 w-4.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2 py-1 text-[10.5px] font-semibold text-galla-ink-soft cursor-pointer"
        >
          <MoreHorizontal className="h-4.5 w-4.5" />
          <span>More</span>
        </button>
      </nav>

      {/* Modals */}
      <TutorModal
        isOpen={tutorModalOpen}
        tutorToEdit={tutorToEdit}
        role={role}
        onClose={() => setTutorModalOpen(false)}
        onSaved={() => {
          showToast(tutorToEdit ? "Tutor updated." : "Tutor added.");
          refreshData();
        }}
      />

      <CourseModal
        isOpen={courseModalOpen}
        courseToEdit={courseToEdit}
        existingCourses={initialData.courses}
        tutors={initialData.tutors}
        onClose={() => setCourseModalOpen(false)}
        onSaved={() => {
          showToast(courseToEdit ? "Course updated." : "Course created.");
          refreshData();
        }}
      />

      <BatchModal
        isOpen={batchModalOpen}
        batchToEdit={batchToEdit}
        defaultCourseId={defaultBatchCourseId}
        courses={initialData.courses}
        tutors={initialData.tutors}
        existingBatches={initialData.batches}
        onClose={() => setBatchModalOpen(false)}
        onSaved={() => {
          showToast(batchToEdit ? "Batch updated." : "Batch scheduled.");
          refreshData();
        }}
      />

      <EnrollModal
        isOpen={enrollModalOpen}
        defaultBatchId={defaultEnrollBatchId}
        defaultStudentId={defaultEnrollStudentId}
        students={initialData.students}
        batches={initialData.batches}
        enrollments={initialData.enrollments}
        onClose={() => setEnrollModalOpen(false)}
        onSaved={(enrolledCount) => {
          showToast(
            enrolledCount && enrolledCount > 1
              ? `Student enrolled in ${enrolledCount} batches.`
              : "Student enrolled successfully.",
          );
          refreshData();
        }}
      />

      <EnrollmentActionsModal
        isOpen={Boolean(activeEnrollment)}
        enrollment={
          activeEnrollment
            ? initialData.enrollments.find((e) => e.id === activeEnrollment.id) ||
              activeEnrollment
            : null
        }
        batches={initialData.batches}
        allEnrollments={initialData.enrollments}
        academyName={initialData.academyName}
        onClose={() => setActiveEnrollment(null)}
        onSaved={() => {
          showToast("Enrollment updated.");
          refreshData();
        }}
      />

      <AcademyExpenseModal
        isOpen={expenseModalOpen}
        role={role}
        hasShopAccess={hasShopAccess}
        tutors={initialData.tutors}
        batches={initialData.batches}
        enrollments={initialData.enrollments}
        salonProducts={initialData.salonProducts}
        existingCategories={expenseCategoryOptions}
        onClose={() => setExpenseModalOpen(false)}
        onSaved={() => {
          showToast("Academy expense saved.");
          refreshData();
        }}
      />

      <TodayScheduleModal
        isOpen={Boolean(todayScheduleModal)}
        mode={todayScheduleModal?.mode || "reschedule"}
        batch={todayScheduleModal?.batch || null}
        todayBatches={upcomingTodayBatches}
        todayYmd={todayYmd}
        todayLabel={todayLabel}
        whatsappAutomated={initialData.whatsappAutomated}
        onClose={() => setTodayScheduleModal(null)}
        onSaved={() => {
          showToast("Today's Academy schedule updated.");
          refreshData();
        }}
      />

      <TodayAttendanceModal
        isOpen={Boolean(attendanceState)}
        batch={
          attendanceState
            ? initialData.batches.find(
                (b) => b.id === attendanceState.batch.id,
              ) || attendanceState.batch
            : null
        }
        enrollments={initialData.enrollments}
        todayYmd={todayYmd}
        initialDateYmd={attendanceState?.dateYmd}
        onClose={() => setAttendanceState(null)}
        onSaved={(presentCount, savedDateYmd) => {
          showToast(
            `Attendance saved for ${formatDisplayDate(savedDateYmd)} (${presentCount} present).`,
          );
          refreshData();
        }}
      />

      {/* Edit Student Profile Modal */}
      {studentToEdit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-galla-line bg-galla-surface shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-galla-line px-6 py-4">
              <h3 className="font-heading text-lg font-bold text-galla-ink">
                Edit Student Profile
              </h3>
              <button
                type="button"
                onClick={() => setStudentToEdit(null)}
                disabled={editStudentSaving}
                className="rounded-lg p-1.5 text-galla-ink-soft hover:bg-galla-paper"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudentProfile} className="space-y-4 p-6">
              {editStudentError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{editStudentError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editStudentName}
                    onChange={(e) => setEditStudentName(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Phone <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={editStudentPhone}
                    onChange={(e) =>
                      setEditStudentPhone(formatPhoneInput(e.target.value))
                    }
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Email
                  </label>
                  <input
                    type="email"
                    value={editStudentEmail}
                    onChange={(e) => setEditStudentEmail(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Address
                  </label>
                  <input
                    type="text"
                    value={editStudentAddress}
                    onChange={(e) => setEditStudentAddress(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Guardian Name
                  </label>
                  <input
                    type="text"
                    value={editGuardianName}
                    onChange={(e) => setEditGuardianName(e.target.value)}
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-galla-ink-soft">
                    Guardian Phone
                  </label>
                  <input
                    type="tel"
                    value={editGuardianPhone}
                    onChange={(e) =>
                      setEditGuardianPhone(formatPhoneInput(e.target.value))
                    }
                    className="w-full rounded-xl border border-galla-line bg-galla-paper px-3.5 py-2 text-sm text-galla-ink outline-none focus:border-galla-teal"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-galla-line pt-4">
                <button
                  type="button"
                  onClick={() => setStudentToEdit(null)}
                  disabled={editStudentSaving}
                  className="rounded-xl border border-galla-line px-4 py-2 text-xs font-semibold text-galla-ink-soft hover:bg-galla-paper"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editStudentSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-galla-teal px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                >
                  {editStudentSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Save Student
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dual-PIN Security Gate */}
      <RoleKeypadModal
        isOpen={showPinGate}
        salonName={academyProfile.name || initialData.academyName}
        profileImageUrl={academyProfile.profileImageUrl}
        isEvicted={pinEvicted}
        onRoleVerified={(verifiedRole, newActiveSessionId) => {
          setRole(verifiedRole);
          roleRef.current = verifiedRole;
          if (newActiveSessionId) {
            setCurrentSessionId(newActiveSessionId);
            currentSessionIdRef.current = newActiveSessionId;
          }
          setShowPinGate(false);
          showPinGateRef.current = false;
          setPinEvicted(false);
          if (typeof window !== "undefined") {
            try {
              sessionStorage.setItem(
                "galla_role_session",
                JSON.stringify({
                  role: verifiedRole,
                  activeSessionId: newActiveSessionId,
                }),
              );
              if ("BroadcastChannel" in window) {
                const bc = new BroadcastChannel("galla_role_channel");
                bc.postMessage({
                  type: "ROLE_LOGIN",
                  role: verifiedRole,
                  workspace: "academy",
                  newSessionId: newActiveSessionId,
                });
                bc.close();
              }
            } catch {}
          }
          if (
            verifiedRole === "staff" &&
            (activeTab === "analytics" || activeTab === "profile")
          ) {
            selectTab("overview");
          }
          router.refresh();
        }}
      />

      <ChangePinModal
        isOpen={changePinOpen}
        onClose={() => setChangePinOpen(false)}
      />
    </div>
  );
}
