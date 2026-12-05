"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, Loader2, Eye, EyeOff, FileText, RefreshCw } from "lucide-react";
import { getHqAuditLogsAction } from "@/app/hq/actions";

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

export default function HqSettingsPage() {
  const [tab, setTab] = useState<"security" | "audit">("security");
  const [current, setCurrent] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState("");
  const isSubmittingRef = React.useRef(false);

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
        setMsg({ type: "success", text: "Password updated successfully." });
        setCurrent("");
        setNewPwd("");
        setConfirm("");
      } else {
        setMsg({ type: "error", text: data.error ?? "Failed to update password." });
      }
    } catch {
      setMsg({ type: "error", text: "Network error. Please try again." });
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
      <div>
        <h1 className="text-[24px] font-bold text-galla-ink">Settings</h1>
        <p className="text-[13px] text-galla-ink-soft mt-0.5">
          Manage HQ security credentials and review admin audit history.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-galla-line">
        <button
          type="button"
          onClick={() => setTab("security")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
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
          onClick={() => setTab("audit")}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold border-b-2 transition-colors cursor-pointer ${
            tab === "audit"
              ? "border-galla-teal text-galla-teal"
              : "border-transparent text-galla-ink-soft hover:text-galla-ink"
          }`}
        >
          <FileText className="h-4 w-4" />
          Audit Trail
        </button>
      </div>

      {tab === "security" ? (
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
