"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  getHqAuditLogsAction,
  getProviderLegalSettingsAction,
  updateProviderLegalSettingsAction,
} from "@/app/hq/actions";
import { FieldLabel } from "@/components/hq/field-label";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";

type SettingsTab = "legal" | "security" | "audit";

function InputWithToggle({
  label,
  value,
  onChange,
  show,
  setShow,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  setShow: (v: boolean) => void;
  autoComplete?: string;
}) {
  return (
    <div>
      <label className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1">
        {label}
      </label>
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2 pr-10 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal focus:bg-white"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink cursor-pointer"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

interface AuditLogRow {
  _id: string;
  adminEmail: string;
  adminName?: string | null;
  action: string;
  tenantName: string | null;
  tenantCode: string | null;
  reason: string | null;
  detailSummary?: string | null;
  ipAddress: string | null;
  createdAt: string;
}

function HqSettingsContent() {
  const searchParams = useSearchParams();
  const initialParam = searchParams.get("tab");
  const isFirstLoginReset = searchParams.get("firstLogin") === "1";
  const [tab, setTab] = useState<SettingsTab>(
    isFirstLoginReset || initialParam === "security"
      ? "security"
      : initialParam === "audit"
        ? "audit"
        : "legal",
  );

  // Legal Profile
  const [legalLoading, setLegalLoading] = useState(false);
  const [legalSaving, setLegalSaving] = useState(false);
  const [firmName, setFirmName] = useState("FourierTech");
  const [legalForm, setLegalForm] = useState("Partnership Firm (MSME Udyam Registered)");
  const [udyamNumber, setUdyamNumber] = useState("UDYAM-GJ-01-0703853");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [authorisedPartnerName, setAuthorisedPartnerName] = useState("");
  const [grievanceOfficerName, setGrievanceOfficerName] = useState("");
  const [jurisdictionCity, setJurisdictionCity] = useState("");
  const [contactEmail, setContactEmail] = useState("galla.contact@fouriertech.in");
  const [isGstRegistered, setIsGstRegistered] = useState(false);
  const [gstin, setGstin] = useState("");

  // Admin Password
  const [current, setCurrent] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);

  // Audit Log
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState("");

  const [toast, setToast] = useState<HqToastState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const param = searchParams.get("tab");
    if (param === "legal" || param === "security" || param === "audit") {
      setTab(param);
    }
  }, [searchParams]);

  const handleSelectTab = (next: SettingsTab) => {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = next === "legal" ? "/settings" : `/settings?tab=${next}`;
      if (window.location.pathname + window.location.search !== url) {
        window.history.replaceState(window.history.state, "", url);
      }
    }
  };

  const loadLegalProfile = useCallback(async () => {
    setLegalLoading(true);
    try {
      const res = await getProviderLegalSettingsAction();
      if (!res.success && res.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }
      if (res.success && res.settings) {
        setFirmName(res.settings.firmName);
        setLegalForm(res.settings.legalForm);
        setUdyamNumber(res.settings.udyamNumber);
        setRegisteredAddress(res.settings.registeredAddress);
        setAuthorisedPartnerName(res.settings.authorisedPartnerName);
        setGrievanceOfficerName(res.settings.grievanceOfficerName);
        setJurisdictionCity(res.settings.jurisdictionCity);
        setContactEmail(res.settings.contactEmail);
        setIsGstRegistered(res.settings.isGstRegistered);
        setGstin(res.settings.gstin || "");
      }
    } finally {
      setLegalLoading(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await getHqAuditLogsAction();
      if (res.success && res.logs) {
        setLogs(res.logs as AuditLogRow[]);
      }
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "legal") loadLegalProfile();
    if (tab === "audit") loadAuditLogs();
  }, [tab, loadLegalProfile, loadAuditLogs]);

  const handleSaveLegalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLegalSaving(true);
    try {
      const res = await updateProviderLegalSettingsAction({
        firmName,
        legalForm,
        udyamNumber,
        registeredAddress,
        authorisedPartnerName,
        grievanceOfficerName,
        jurisdictionCity,
        contactEmail,
        isGstRegistered,
        gstin,
      });
      if (res.success) {
        setToast({
          message:
            "Saved firm legal details. Bills, Agreements, and policy pages now reflect these values.",
          tone: "success",
        });
      } else {
        setToast({
          message: res.error || "Failed to save firm legal details.",
          tone: "error",
        });
      }
    } finally {
      setLegalSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwd !== confirm) {
      setToast({ message: "New passwords do not match.", tone: "error" });
      return;
    }
    if (newPwd.length < 8) {
      setToast({ message: "Password must be at least 8 characters.", tone: "error" });
      return;
    }
    setPwdLoading(true);
    try {
      const res = await fetch("/api/hq/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: newPwd }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setToast({ message: "HQ password updated.", tone: "success" });
        setCurrent("");
        setNewPwd("");
        setConfirm("");
        if (isFirstLoginReset) {
          window.location.replace("/");
        }
      } else {
        setToast({
          message: data.error || "Failed to update password.",
          tone: "error",
        });
      }
    } finally {
      setPwdLoading(false);
    }
  };

  const hasPlaceholders = [
    registeredAddress,
    authorisedPartnerName,
    grievanceOfficerName,
    jurisdictionCity,
  ].some((v) => !v.trim() || v.trim().startsWith("["));

  const filteredLogs = logs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.trim().toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      (l.tenantName || "").toLowerCase().includes(q) ||
      (l.tenantCode || "").toLowerCase().includes(q) ||
      (l.detailSummary || "").toLowerCase().includes(q) ||
      (l.reason || "").toLowerCase().includes(q) ||
      (l.adminName || "").toLowerCase().includes(q) ||
      l.adminEmail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <HqToast toast={toast} onClose={() => setToast(null)} />

      <div>
        <h1 className="text-[22px] sm:text-[24px] font-bold text-galla-ink tracking-tight">
          Settings
        </h1>
        <p className="text-[13px] text-galla-ink-soft mt-0.5">
          Manage your firm&apos;s billing details, HQ admin security, and audit log.
        </p>
      </div>

      {/* Split Layout: Vertical Section List + Spacious Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <nav className="lg:col-span-3 flex lg:flex-col gap-1 overflow-x-auto pb-1">
          {[
            { id: "legal" as const, label: "Firm & Invoice Profile", icon: Building2 },
            { id: "security" as const, label: "Admin Password", icon: ShieldCheck },
            { id: "audit" as const, label: "Activity Audit Log", icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-[8px] text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? "bg-white border border-galla-line text-galla-teal shadow-2xs"
                    : "text-galla-ink-soft hover:bg-white/60 hover:text-galla-ink"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="lg:col-span-9 min-w-0">
          {tab === "legal" ? (
            <div className="bg-white border border-galla-line rounded-[10px] p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-galla-line pb-3">
                <div>
                  <h2 className="text-[15px] font-bold text-galla-ink">
                    Firm Legal &amp; Invoice Profile
                  </h2>
                  <p className="text-[12px] text-galla-ink-soft mt-0.5">
                    Used on public legal pages and all client Agreements &amp; Commercial Bills.
                  </p>
                </div>
                {!legalLoading && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${
                      hasPlaceholders
                        ? "bg-amber-100 text-amber-800"
                        : "bg-galla-sage-soft text-galla-sage"
                    }`}
                  >
                    {hasPlaceholders ? "Missing Details" : "Complete"}
                  </span>
                )}
              </div>

              {legalLoading ? (
                <div className="flex items-center justify-center py-12 text-[13px] text-galla-ink-soft gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading firm settings...
                </div>
              ) : (
                <form onSubmit={handleSaveLegalProfile} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <FieldLabel
                        label="Firm / Provider Name"
                        htmlFor="legal-firm-name"
                        required
                        className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1"
                      />
                      <input
                        id="legal-firm-name"
                        type="text"
                        required
                        value={firmName}
                        onChange={(e) => setFirmName(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <FieldLabel
                        label="MSME Udyam Number"
                        htmlFor="legal-udyam"
                        required
                        className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1"
                      />
                      <input
                        id="legal-udyam"
                        type="text"
                        required
                        value={udyamNumber}
                        onChange={(e) => setUdyamNumber(e.target.value.toUpperCase())}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 font-mono text-[13px]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Legal Entity Form
                      </label>
                      <input
                        type="text"
                        required
                        value={legalForm}
                        onChange={(e) => setLegalForm(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Registered Office Address
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={registeredAddress}
                        onChange={(e) => setRegisteredAddress(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Authorised Partner Name
                      </label>
                      <input
                        type="text"
                        required
                        value={authorisedPartnerName}
                        onChange={(e) => setAuthorisedPartnerName(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Grievance Officer Name
                      </label>
                      <input
                        type="text"
                        required
                        value={grievanceOfficerName}
                        onChange={(e) => setGrievanceOfficerName(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Court Jurisdiction City
                      </label>
                      <input
                        type="text"
                        required
                        value={jurisdictionCity}
                        onChange={(e) => setJurisdictionCity(e.target.value)}
                        placeholder="e.g. Ahmedabad, Gujarat"
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase text-galla-ink-soft mb-1">
                        Support &amp; Legal Email
                      </label>
                      <input
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px]"
                      />
                    </div>
                  </div>

                  <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-3.5 space-y-2.5">
                    <label className="flex items-center gap-2 text-[13px] font-medium text-galla-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isGstRegistered}
                        onChange={(e) => setIsGstRegistered(e.target.checked)}
                        className="h-4 w-4 accent-galla-teal"
                      />
                      <span>Firm is GST-registered</span>
                    </label>
                    {isGstRegistered && (
                      <input
                        type="text"
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        placeholder="24ABCDE1234F1Z5"
                        className="w-full sm:w-72 bg-white border border-galla-line rounded-[6px] px-3 py-1.5 font-mono text-[13px]"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={legalSaving}
                    className="inline-flex items-center gap-2 bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 rounded-[6px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {legalSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Save Firm Profile
                  </button>
                </form>
              )}
            </div>
          ) : tab === "security" ? (
            <div className="bg-white border border-galla-line rounded-[10px] p-5 sm:p-6 max-w-xl space-y-4">
              {isFirstLoginReset && (
                <div className="rounded-[8px] border border-galla-teal/30 bg-galla-teal/5 p-3.5 text-[12.5px] text-galla-ink">
                  <strong className="text-galla-teal">First-Time Setup Required:</strong>{" "}
                  You signed in with a temporary password. Enter your temporary password as{" "}
                  <em>Current Password</em> and choose your private password below so no one else knows your credentials.
                </div>
              )}
              <div className="border-b border-galla-line pb-3">
                <h2 className="text-[15px] font-bold text-galla-ink">
                  Change HQ Admin Password
                </h2>
                <p className="text-[12px] text-galla-ink-soft">
                  Minimum 8 characters required.
                </p>
              </div>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <InputWithToggle
                  label="Current Password"
                  value={current}
                  onChange={setCurrent}
                  show={showCurrent}
                  setShow={setShowCurrent}
                  autoComplete="current-password"
                />
                <InputWithToggle
                  label="New Password"
                  value={newPwd}
                  onChange={setNewPwd}
                  show={showNew}
                  setShow={setShowNew}
                  autoComplete="new-password"
                />
                <InputWithToggle
                  label="Confirm New Password"
                  value={confirm}
                  onChange={setConfirm}
                  show={showConfirm}
                  setShow={setShowConfirm}
                  autoComplete="new-password"
                />
                <button
                  type="submit"
                  disabled={pwdLoading || !current || !newPwd || newPwd !== confirm}
                  className="inline-flex items-center gap-2 bg-galla-ink hover:bg-galla-ink/90 text-white px-5 py-2.5 rounded-[6px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {pwdLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Update Password
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter audit entries by action, client, reason, or admin..."
                  className="flex-1 rounded-[6px] border border-galla-line bg-white px-3.5 py-2 text-[13px]"
                />
                <button
                  type="button"
                  onClick={loadAuditLogs}
                  disabled={logsLoading}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium hover:bg-galla-paper cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${logsLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              {logsLoading ? (
                <div className="flex items-center justify-center rounded-[10px] border border-galla-line bg-white py-16 text-[13px] text-galla-ink-soft gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading audit log...
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="rounded-[10px] border border-galla-line bg-white p-10 text-center text-[13px] text-galla-ink-soft">
                  No matching audit entries.
                </div>
              ) : (
                <div className="divide-y divide-galla-line rounded-[10px] border border-galla-line bg-white overflow-hidden">
                  {filteredLogs.map((log) => (
                    <div
                      key={log._id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-galla-ink capitalize">
                          {log.action.replace(/_/g, " ")}
                          {log.tenantName
                            ? ` — ${log.tenantName}${log.tenantCode ? ` (#${log.tenantCode})` : ""}`
                            : ""}
                        </p>
                        {log.detailSummary && (
                          <p className="text-galla-ink mt-0.5 font-medium">
                            {log.detailSummary}
                          </p>
                        )}
                        {log.reason && (
                          <p className="text-galla-ink-soft mt-0.5">
                            Note: &ldquo;{log.reason}&rdquo;
                          </p>
                        )}
                        <p className="text-[11px] text-galla-ink-soft mt-0.5">
                          {log.adminName ? (
                            <>
                              <strong className="text-galla-ink font-semibold">
                                {log.adminName}
                              </strong>{" "}
                              ({log.adminEmail})
                            </>
                          ) : (
                            log.adminEmail
                          )}
                          {log.ipAddress ? ` · IP ${log.ipAddress}` : ""}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-galla-ink-soft shrink-0">
                        {new Date(log.createdAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HqSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-[13px] text-galla-ink-soft">
          Loading settings...
        </div>
      }
    >
      <HqSettingsContent />
    </Suspense>
  );
}
