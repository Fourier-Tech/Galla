"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Loader2,
  Eye,
  EyeOff,
  FileText,
  RefreshCw,
  Building2,
  CheckCircle2,
} from "lucide-react";
import {
  getHqAuditLogsAction,
  getProviderLegalSettingsAction,
  updateProviderLegalSettingsAction,
} from "@/app/hq/actions";
import { FieldLabel } from "@/components/hq/field-label";
import { HqToast, type HqToastState } from "@/components/hq/hq-toast";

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
      <label className="block text-[12px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3.5 py-2.5 pr-10 text-[14px] text-galla-ink focus:outline-none focus:border-galla-teal focus:ring-2 focus:ring-galla-teal/10 transition-all"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-galla-ink-soft hover:text-galla-ink transition-colors cursor-pointer"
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
  action: string;
  tenantName: string | null;
  tenantCode: string | null;
  reason: string | null;
  ipAddress: string | null;
  createdAt: string;
}

function HqSettingsContent() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "legal"
    ? "legal"
    : searchParams.get("tab") === "audit"
      ? "audit"
      : "security";
  const [tab, setTab] = useState<"security" | "legal" | "audit">(initialTab);
  const [current, setCurrent] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [toast, setToast] = useState<HqToastState | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState("");

  useEffect(() => {
    const param = searchParams.get("tab");
    if (param === "legal" || param === "audit" || param === "security") {
      setTab(param);
    }
  }, [searchParams]);

  const handleSelectTab = (nextTab: "security" | "legal" | "audit") => {
    setTab(nextTab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
      const url = nextTab === "security" ? "/settings" : `/settings?tab=${nextTab}`;
      if (window.location.pathname + window.location.search !== url) {
        window.history.replaceState(window.history.state, "", url);
      }
    }
  };

  // Legal & Billing Firm Profile State
  const [legalLoading, setLegalLoading] = useState(false);
  const [legalSaving, setLegalSaving] = useState(false);
  const [legalMsg, setLegalMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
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

  const isSubmittingRef = React.useRef(false);

  const loadLegalProfile = useCallback(async () => {
    setLegalLoading(true);
    setLegalMsg(null);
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
      } else {
        setLegalMsg({ type: "error", text: res.error || "Failed to load legal profile." });
      }
    } catch {
      setLegalMsg({ type: "error", text: "Network error loading legal profile." });
    } finally {
      setLegalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "legal") return;
    loadLegalProfile();
  }, [tab, loadLegalProfile]);

  const handleSaveLegalProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLegalSaving(true);
    setLegalMsg(null);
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
        const text = "Firm legal & billing details saved. Website policies and all client Agreements/Bills now use these values.";
        setLegalMsg({ type: "success", text });
        setToast({ message: text, tone: "success" });
      } else {
        const text = res.error || "Failed to save legal profile.";
        setLegalMsg({ type: "error", text });
        setToast({ message: text, tone: "error" });
      }
    } catch {
      const text = "Network error saving legal profile.";
      setLegalMsg({ type: "error", text });
      setToast({ message: text, tone: "error" });
    } finally {
      setLegalSaving(false);
    }
  };

  const loadAuditLogs = useCallback(async () => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const res = await getHqAuditLogsAction();
      if (!res.success && res.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }
      if (res.success && res.logs) {
        setLogs(res.logs as AuditLogRow[]);
      } else {
        setLogsError(res.error || "Failed to load admin audit trail.");
      }
    } catch {
      setLogsError("Network error loading admin audit trail.");
    } finally {
      setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "audit") return;
    loadAuditLogs();
  }, [tab, loadAuditLogs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    if (newPwd !== confirm) {
      setMsg({ type: "error", text: "New passwords do not match." });
      return;
    }
    if (newPwd.length < 8) {
      setMsg({ type: "error", text: "Password must be at least 8 characters." });
      return;
    }
    if (newPwd === current) {
      setMsg({
        type: "error",
        text: "New password must differ from current password.",
      });
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);
    setMsg(null);

    try {
      const res = await fetch("/api/hq/settings/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: current,
          newPassword: newPwd,
          confirmPassword: confirm,
        }),
      });
      const data = await res.json();

      if (res.status === 401 || data.error?.includes("Unauthorized")) {
        window.location.replace("/login?evicted=1");
        return;
      }

      if (data.success) {
        const text = "Password updated successfully.";
        setMsg({ type: "success", text });
        setToast({ message: text, tone: "success" });
        setCurrent("");
        setNewPwd("");
        setConfirm("");
      } else {
        const text = data.error ?? "Failed to update password.";
        setMsg({ type: "error", text });
        setToast({ message: text, tone: "error" });
      }
    } catch {
      const text = "Network error. Please try again.";
      setMsg({ type: "error", text });
      setToast({ message: text, tone: "error" });
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const filteredLogs = logs.filter((l) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.trim().toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      (l.tenantName || "").toLowerCase().includes(q) ||
      (l.tenantCode || "").toLowerCase().includes(q) ||
      (l.reason || "").toLowerCase().includes(q) ||
      l.adminEmail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl space-y-5">
      <HqToast toast={toast} onClose={() => setToast(null)} />
      <div>
        <h1 className="text-[24px] font-bold text-galla-ink">Settings</h1>
        <p className="text-[13px] text-galla-ink-soft mt-0.5">
          Manage HQ security credentials and review admin audit history.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-galla-line overflow-x-auto">
        <button
          type="button"
          onClick={() => handleSelectTab("security")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === "security"
              ? "border-galla-teal text-galla-teal"
              : "border-transparent text-galla-ink-soft hover:text-galla-ink"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          Admin Password
        </button>
        <button
          type="button"
          onClick={() => handleSelectTab("legal")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === "legal"
              ? "border-galla-teal text-galla-teal"
              : "border-transparent text-galla-ink-soft hover:text-galla-ink"
          }`}
        >
          <Building2 className="h-4 w-4" />
          Legal &amp; Billing Profile
        </button>
        <button
          type="button"
          onClick={() => handleSelectTab("audit")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            tab === "audit"
              ? "border-galla-teal text-galla-teal"
              : "border-transparent text-galla-ink-soft hover:text-galla-ink"
          }`}
        >
          <FileText className="h-4 w-4" />
          Audit Trail
        </button>
      </div>

      {tab === "legal" ? (
        <div className="bg-white border border-galla-line rounded-[10px] p-6 max-w-2xl shadow-2xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[6px] bg-galla-teal/10 flex items-center justify-center">
              <Building2 className="h-4 w-4 text-galla-teal" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-galla-ink">
                Provider Legal &amp; Billing Profile
              </h2>
              <p className="text-[12px] text-galla-ink-soft">
                Controls your firm details across public legal pages (/privacy, /terms, /refund-policy) and generated client Agreements &amp; Bills.
              </p>
            </div>
          </div>

          {legalMsg && (
            <div
              className={`p-3 rounded-[6px] border text-[13px] flex items-start gap-2 ${
                legalMsg.type === "success"
                  ? "bg-galla-sage-soft border-galla-sage/30 text-galla-sage"
                  : "bg-galla-brick-soft border-galla-brick/30 text-galla-brick"
              }`}
            >
              {legalMsg.type === "success" && (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{legalMsg.text}</span>
            </div>
          )}

          {legalLoading ? (
            <div className="flex items-center justify-center py-12 text-[13px] text-galla-ink-soft gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading firm legal settings...
            </div>
          ) : (
            <form onSubmit={handleSaveLegalProfile} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <FieldLabel
                    label="Firm / Provider Name"
                    htmlFor="legal-firm-name"
                    required
                    details="Legal business name printed on public Privacy/Terms pages, Agreements, and Commercial Receipts."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-firm-name"
                    type="text"
                    required
                    value={firmName}
                    onChange={(e) => setFirmName(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="MSME Udyam Number"
                    htmlFor="legal-udyam-num"
                    required
                    details="Official MSME Udyam registration number displayed in legal disclosures and B2B client agreements."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-udyam-num"
                    type="text"
                    required
                    value={udyamNumber}
                    onChange={(e) => setUdyamNumber(e.target.value.toUpperCase())}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 font-mono text-[13px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabel
                    label="Legal Entity Form"
                    htmlFor="legal-entity-form"
                    required
                    details="Registered constitution type (e.g. Partnership Firm, Sole Proprietorship, Private Limited)."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-entity-form"
                    type="text"
                    required
                    value={legalForm}
                    onChange={(e) => setLegalForm(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div className="sm:col-span-2">
                  <FieldLabel
                    label="Registered Office Address"
                    htmlFor="legal-address"
                    required
                    details="Official business address printed at the header/footer of client invoices and agreements."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <textarea
                    id="legal-address"
                    rows={2}
                    required
                    value={registeredAddress}
                    onChange={(e) => setRegisteredAddress(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal resize-none"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Authorised Signing Partner Name"
                    htmlFor="legal-partner-name"
                    required
                    details="Person signing B2B SaaS agreements and commercial receipts on behalf of your firm."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-partner-name"
                    type="text"
                    required
                    value={authorisedPartnerName}
                    onChange={(e) => setAuthorisedPartnerName(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Grievance Officer Name"
                    htmlFor="legal-grievance-name"
                    required
                    details="Contact person listed under Indian IT/DPDP privacy compliance on public policy pages."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-grievance-name"
                    type="text"
                    required
                    value={grievanceOfficerName}
                    onChange={(e) => setGrievanceOfficerName(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Court Jurisdiction City / State"
                    htmlFor="legal-jurisdiction"
                    required
                    details="City/state whose courts govern any legal disputes in your SaaS terms & B2B agreements."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-jurisdiction"
                    type="text"
                    required
                    value={jurisdictionCity}
                    onChange={(e) => setJurisdictionCity(e.target.value)}
                    placeholder="e.g. Ahmedabad, Gujarat"
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
                <div>
                  <FieldLabel
                    label="Support & Legal Contact Email"
                    htmlFor="legal-contact-email"
                    required
                    details="Official email displayed for customer support, billing inquiries, and legal notices."
                    className="block text-[11.5px] font-semibold text-galla-ink-soft uppercase tracking-wide mb-1"
                  />
                  <input
                    id="legal-contact-email"
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full bg-galla-paper border border-galla-line rounded-[6px] px-3 py-2 text-[13.5px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                </div>
              </div>

              <div className="rounded-[8px] border border-galla-line bg-galla-paper/60 p-3.5 space-y-2.5">
                <label className="flex items-center gap-2.5 text-[13px] font-medium text-galla-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isGstRegistered}
                    onChange={(e) => setIsGstRegistered(e.target.checked)}
                    className="h-4 w-4 rounded accent-galla-teal cursor-pointer"
                  />
                  <span>Firm is GST-registered (enable only after obtaining GSTIN)</span>
                </label>
                {isGstRegistered && (
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="24ABCDE1234F1Z5"
                    className="w-full sm:w-72 bg-white border border-galla-line rounded-[6px] px-3 py-1.5 font-mono text-[13px] text-galla-ink focus:outline-none focus:border-galla-teal"
                  />
                )}
              </div>

              <button
                type="submit"
                disabled={legalSaving}
                className="inline-flex items-center gap-2 bg-galla-teal hover:bg-galla-teal/90 text-white px-5 py-2.5 rounded-[6px] text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {legalSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Legal &amp; Billing Profile
              </button>
            </form>
          )}
        </div>
      ) : tab === "security" ? (
        <div className="bg-white border border-galla-line rounded-[10px] p-6 max-w-xl shadow-2xs">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="h-8 w-8 rounded-[6px] bg-galla-teal/10 flex items-center justify-center">
              <ShieldCheck className="h-4 w-4 text-galla-teal" />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-galla-ink">Change Password</h2>
              <p className="text-[11.5px] text-galla-ink-soft">Minimum 8 characters</p>
            </div>
          </div>

          {msg && (
            <div
              className={`mb-4 p-3 rounded-[6px] border text-[13px] ${
                msg.type === "success"
                  ? "bg-galla-sage-soft border-galla-sage/30 text-galla-sage"
                  : "bg-galla-brick-soft border-galla-brick/30 text-galla-brick"
              }`}
            >
              {msg.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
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
            <div>
              <InputWithToggle
                label="Confirm New Password"
                value={confirm}
                onChange={setConfirm}
                show={showConfirm}
                setShow={setShowConfirm}
                autoComplete="new-password"
              />
              {confirm && newPwd !== confirm && (
                <p className="text-[11.5px] text-red-600 mt-1">
                  Passwords do not match
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || !current || !newPwd || newPwd !== confirm}
              className="flex items-center gap-2 bg-galla-ink hover:bg-galla-ink/90 text-white px-5 py-2.5 rounded-[6px] text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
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
              placeholder="Filter audit logs by action, salon, reason, or admin..."
              className="flex-1 rounded-[6px] border border-galla-line bg-white px-3.5 py-2 text-[13px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
            <button
              type="button"
              onClick={loadAuditLogs}
              disabled={logsLoading}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${logsLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {logsError && !logsLoading && (
            <div className="rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-800">
              {logsError}
            </div>
          )}

          {logsLoading ? (
            <div className="flex items-center justify-center rounded-[10px] border border-galla-line bg-white py-16 text-[13px] text-galla-ink-soft gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading audit trail...
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="rounded-[10px] border border-galla-line bg-white p-10 text-center text-[13px] text-galla-ink-soft">
              No matching admin audit entries.
            </div>
          ) : (
            <div className="divide-y divide-galla-line rounded-[10px] border border-galla-line bg-white overflow-hidden">
              {filteredLogs.map((log) => (
                <div
                  key={log._id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-galla-ink">
                      {log.action.replace(/_/g, " ")}
                      {log.tenantName ? ` — ${log.tenantName}` : ""}
                      {log.tenantCode ? ` (${log.tenantCode})` : ""}
                    </p>
                    {log.reason && (
                      <p className="text-galla-ink-soft mt-0.5">
                        Reason: &ldquo;{log.reason}&rdquo;
                      </p>
                    )}
                    <p className="text-[11px] text-galla-ink-soft mt-0.5">
                      {log.adminEmail}
                      {log.ipAddress ? ` • IP ${log.ipAddress}` : ""}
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
