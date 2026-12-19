"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  X,
  Send,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Search,
  Users,
  History,
  Trash2,
  Sparkles,
  Star,
} from "lucide-react";
import {
  DashboardCustomer,
  DashboardWhatsappOffersConfig,
} from "@/types/dashboard";
import { formatRupee } from "@/lib/utils";
import { sanitizeMetaTemplateText } from "@/lib/whatsapp/meta-cloud";
import { useUiLayer } from "@/lib/ui/layer-stack";

interface OfferBroadcastModalProps {
  isOpen: boolean;
  onClose: () => void;
  customers: DashboardCustomer[];
  salonName?: string;
  whatsappOffersConfig?: DashboardWhatsappOffersConfig;
  audienceType?: "customers" | "students";
}

type AudienceFilter = "all" | "favorites" | "30d" | "90d" | "top_spenders";

interface CampaignFailure {
  customerId?: string | null;
  phone: string;
  name: string;
  error: string;
}

interface CampaignSummaryItem {
  id: string;
  campaignType?: "offer" | "festival";
  festivalGreeting?: string | null;
  templateType: "text" | "image";
  offerText: string;
  imageUrl: string | null;
  targetCount: number;
  sentCount: number;
  failedCount: number;
  status: "sending" | "completed" | "failed" | "halted";
  haltReason: string | null;
  failedRecipients: CampaignFailure[];
  createdAt: string;
}

const FESTIVAL_GREETING_PRESETS = [
  "Happy Diwali",
  "Happy Holi",
  "Eid Mubarak",
  "Happy Navratri",
  "Merry Christmas",
  "Happy New Year",
] as const;

const CHUNK_SIZE = 50;
const ESTIMATED_INR_PER_MSG = 1.02;
const DAY_MS = 24 * 60 * 60 * 1000;

function getValidBroadcastPhoneDigits(raw: string | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `91${digits.slice(1)}`;
  } else if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function OfferBroadcastModal({
  isOpen,
  onClose,
  customers,
  salonName = "Our Salon",
  whatsappOffersConfig,
  audienceType = "customers",
}: OfferBroadcastModalProps) {
  const [view, setView] = useState<"compose" | "history">("compose");
  const [campaignType, setCampaignType] = useState<"offer" | "festival">("offer");
  const [festivalGreeting, setFestivalGreeting] = useState("Happy Diwali");
  const [offerText, setOfferText] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imagePublicId, setImagePublicId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [confirming, setConfirming] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [progress, setProgress] = useState<{
    processed: number;
    total: number;
    sent: number;
    failed: number;
    skipped: number;
    halted: boolean;
    haltReason: string | null;
    failures: CampaignFailure[];
    done: boolean;
  } | null>(null);

  const [historyLoading, setHistoryLoading] = useState(false);
  const [campaigns, setCampaigns] = useState<CampaignSummaryItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useUiLayer(isOpen, onClose, { disabled: isSending || isUploading });

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch("/api/whatsapp/broadcast");
      const json = await res.json().catch(() => null);
      if (res.ok && json?.campaigns) {
        setCampaigns(json.campaigns);
      }
    } catch {
      // ignore transient history fetch errors
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setConfirming(false);
    setProgress(null);
    setView("compose");
    setAudienceFilter("all");
    setSearch("");
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && view === "history") {
      loadHistory();
    }
  }, [isOpen, view, loadHistory]);

  const eligibleCustomers = useMemo(() => {
    const dedup = new Map<string, DashboardCustomer & { id: string }>();
    for (const c of customers) {
      if (!c.id || !getValidBroadcastPhoneDigits(c.phone)) continue;
      if (!dedup.has(c.id)) dedup.set(c.id, { ...c, id: c.id });
    }
    return Array.from(dedup.values());
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const nowMs = Date.now();
    const term = search.trim().toLowerCase();
    const termDigits = term.replace(/\D/g, "");

    const base = eligibleCustomers.filter((c) => {
      if (audienceFilter === "favorites") {
        if (!c.isFavorite) return false;
      } else if (audienceFilter === "30d" || audienceFilter === "90d") {
        if (!c.lastVisitRaw) return false;
        const visitMs = new Date(c.lastVisitRaw).getTime();
        if (Number.isNaN(visitMs)) return false;
        const limitDays = audienceFilter === "30d" ? 30 : 90;
        if (nowMs - visitMs > limitDays * DAY_MS) return false;
      } else if (audienceFilter === "top_spenders") {
        if ((c.totalSpent || 0) <= 0) return false;
      }

      if (!term) return true;
      return (
        c.name.toLowerCase().includes(term) ||
        c.phone.toLowerCase().includes(term) ||
        (termDigits.length > 0 && c.phone.replace(/\D/g, "").includes(termDigits))
      );
    });

    if (audienceFilter === "top_spenders") {
      return [...base].sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
    }
    return base;
  }, [eligibleCustomers, audienceFilter, search]);

  if (!isOpen) return null;

  const wabaConnected = Boolean(whatsappOffersConfig?.wabaConnected);
  const supportsImage =
    campaignType === "festival"
      ? (whatsappOffersConfig?.supportsFestivalImage ?? true)
      : (whatsappOffersConfig?.supportsImage ?? true);
  const cleanedOffer = sanitizeMetaTemplateText(offerText);
  const cleanedFestivalGreeting = sanitizeMetaTemplateText(festivalGreeting);
  const hasNewlines = /[\r\n]/.test(offerText);
  const selectedCount = selectedIds.size;
  const estimatedCostInr = selectedCount * ESTIMATED_INR_PER_MSG;

  const toggleCustomer = (id: string) => {
    setConfirming(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setConfirming(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const c of filteredCustomers) next.add(c.id);
      return next;
    });
  };

  const handleClearSelection = () => {
    setConfirming(false);
    setSelectedIds(new Set());
  };

  const handlePosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!["image/jpeg", "image/jpg", "image/png"].includes(file.type.toLowerCase())) {
      setErrorMsg("Only JPEG and PNG poster images are supported by WhatsApp.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Poster image must be 5 MB or smaller.");
      return;
    }

    setErrorMsg(null);
    setIsUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/whatsapp/upload-poster", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.url) {
        setErrorMsg(json?.error || "Failed to upload offer poster.");
        return;
      }
      setImageUrl(json.url);
      setImagePublicId(json.publicId || null);
    } catch {
      setErrorMsg("Network error while uploading offer poster.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleStartBroadcast = async () => {
    if (isSending || !wabaConnected) return;
    if (campaignType === "festival" && cleanedFestivalGreeting.length < 2) {
      setErrorMsg("Enter a festival greeting (e.g., Happy Diwali).");
      return;
    }
    if (cleanedOffer.length < 3) {
      setErrorMsg(
        campaignType === "festival"
          ? "Enter a festival message of at least 3 characters."
          : "Enter an offer message of at least 3 characters.",
      );
      return;
    }
    if (selectedCount === 0) {
      setErrorMsg(
        `Select at least one ${audienceType === "students" ? "student" : "customer"}.`,
      );
      return;
    }

    setErrorMsg(null);
    setConfirming(false);
    setIsSending(true);

    const targetIds = Array.from(selectedIds);
    const total = targetIds.length;
    let campaignId: string | null = null;
    let totalSent = 0;
    let totalFailed = 0;
    let totalSkipped = 0;
    let processed = 0;
    let halted = false;
    let haltReason: string | null = null;
    const allFailures: CampaignFailure[] = [];

    setProgress({
      processed: 0,
      total,
      sent: 0,
      failed: 0,
      skipped: 0,
      halted: false,
      haltReason: null,
      failures: [],
      done: false,
    });

    try {
      const startRes = await fetch("/api/whatsapp/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          campaignType,
          festivalGreeting: campaignType === "festival" ? cleanedFestivalGreeting : "",
          offerText: cleanedOffer,
          imageUrl: imageUrl || null,
          imagePublicId: imagePublicId || null,
          targetCount: total,
        }),
      });
      const startJson = await startRes.json().catch(() => null);
      if (!startRes.ok || !startJson?.campaignId) {
        setErrorMsg(startJson?.error || "Unable to start WhatsApp broadcast.");
        setProgress(null);
        setIsSending(false);
        return;
      }
      campaignId = startJson.campaignId;

      for (let i = 0; i < targetIds.length; i += CHUNK_SIZE) {
        const chunkIds = targetIds.slice(i, i + CHUNK_SIZE);
        const chunkRes = await fetch("/api/whatsapp/broadcast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "chunk",
            campaignId,
            audienceType,
            customerIds: chunkIds,
          }),
        });
        const chunkJson = await chunkRes.json().catch(() => null);
        if (!chunkRes.ok && !chunkJson?.halted) {
          halted = true;
          haltReason = chunkJson?.error || "Broadcast batch failed unexpectedly.";
          break;
        }

        totalSent += Number(chunkJson?.sentCount || 0);
        totalFailed += Number(chunkJson?.failedCount || 0);
        totalSkipped += Number(chunkJson?.skippedCount || 0);
        processed += chunkIds.length;
        if (Array.isArray(chunkJson?.failedRecipients)) {
          allFailures.push(...chunkJson.failedRecipients);
        }
        if (chunkJson?.halted) {
          halted = true;
          haltReason = chunkJson.haltReason || "Meta stopped this campaign.";
        }

        setProgress({
          processed,
          total,
          sent: totalSent,
          failed: totalFailed,
          skipped: totalSkipped,
          halted,
          haltReason,
          failures: allFailures,
          done: false,
        });

        if (halted) break;
      }

      if (campaignId) {
        await fetch("/api/whatsapp/broadcast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "finish",
            campaignId,
            halted,
            haltReason,
          }),
        }).catch(() => {});
      }

      setProgress({
        processed,
        total,
        sent: totalSent,
        failed: totalFailed,
        skipped: totalSkipped,
        halted,
        haltReason,
        failures: allFailures,
        done: true,
      });
    } catch {
      setErrorMsg("Network error interrupted broadcast. Check History for partial counts.");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WhatsApp Broadcast"
      className="fixed inset-0 z-50 flex flex-col bg-galla-surface font-sans"
    >
      {/* Top Full-Screen Header */}
      <div className="shrink-0 border-b border-galla-line bg-galla-paper/70 px-4 sm:px-8 py-3.5">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-galla-teal" />
              <h3 className="text-[17px] font-bold text-galla-ink">
                WhatsApp Broadcast
              </h3>
            </div>
            <p className="text-[12px] text-galla-ink-soft mt-0.5">
              {whatsappOffersConfig?.displayPhoneNumber
                ? `Sending from your WhatsApp Business number: ${whatsappOffersConfig.displayPhoneNumber}`
                : "Sent via your connected Meta WhatsApp Business account"}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex rounded-[6px] border border-galla-line bg-white p-0.5 text-[12px]">
              <button
                type="button"
                disabled={isSending}
                onClick={() => setView("compose")}
                className={`px-3 py-1 rounded-[4px] font-medium transition-colors cursor-pointer ${
                  view === "compose"
                    ? "bg-galla-teal text-white"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                Compose
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={() => setView("history")}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-[4px] font-medium transition-colors cursor-pointer ${
                  view === "history"
                    ? "bg-galla-teal text-white"
                    : "text-galla-ink-soft hover:text-galla-ink"
                }`}
              >
                <History className="h-3 w-3" />
                History
              </button>
            </div>
            <button
              type="button"
              disabled={isSending || isUploading}
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-galla-line bg-white px-2.5 py-1.5 text-[12px] font-medium text-galla-ink-soft hover:bg-galla-paper hover:text-galla-ink cursor-pointer disabled:opacity-40"
            >
              <X className="h-4 w-4" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {((!wabaConnected && view === "compose") || errorMsg) && (
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-8 pt-4 space-y-3 shrink-0">
            {!wabaConnected && view === "compose" && (
              <div className="rounded-[8px] border border-amber-300 bg-amber-50 p-3.5 text-[13px] text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Meta WhatsApp Account Not Linked Yet</p>
                  <p className="text-[12px] mt-0.5">
                    Your WhatsApp Offer Broadcasts add-on is active, but your Meta WABA credentials have not been configured in HQ yet. Contact FourierTech support with your Meta Phone Number ID, WABA ID, and permanent token to finish setup.
                  </p>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-[8px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-[12.5px] text-red-900 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        )}

        {view === "history" ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5">
            <div className="mx-auto max-w-4xl space-y-2.5">
              {historyLoading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-galla-ink-soft">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading past broadcasts...
                </div>
              ) : campaigns.length === 0 ? (
                <div className="rounded-[8px] border border-dashed border-galla-line p-8 text-center text-[13px] text-galla-ink-soft">
                  No broadcasts sent yet for {salonName}.
                </div>
              ) : (
                campaigns.map((camp) => (
                  <div
                    key={camp.id}
                    className="rounded-[8px] border border-galla-line bg-white p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                            camp.status === "completed"
                              ? "bg-green-50 text-green-800 border border-green-200"
                              : camp.status === "halted" || camp.status === "failed"
                                ? "bg-red-50 text-red-800 border border-red-200"
                                : "bg-amber-50 text-amber-800 border border-amber-200"
                          }`}
                        >
                          {camp.status}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase bg-galla-paper border border-galla-line text-galla-ink">
                          {camp.campaignType === "festival"
                            ? `Festival${camp.festivalGreeting ? ` · ${camp.festivalGreeting}` : ""}`
                            : "Offer"}
                        </span>
                        <span className="text-[11.5px] font-mono text-galla-ink-soft">
                          {camp.templateType === "image" ? "Poster + Text" : "Text Only"}
                        </span>
                      </div>
                      <span className="text-[11.5px] font-mono text-galla-ink-soft">
                        {camp.createdAt
                          ? new Date(camp.createdAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
                      </span>
                    </div>
                    <p className="text-[13px] text-galla-ink">{camp.offerText}</p>
                    {camp.haltReason && (
                      <p className="text-[12px] text-red-700 font-medium">{camp.haltReason}</p>
                    )}
                    <div className="flex items-center gap-4 text-[12px] text-galla-ink-soft">
                      <span>
                        Targeted: <strong className="text-galla-ink">{camp.targetCount}</strong>
                      </span>
                      <span className="text-green-700">
                        Sent: <strong>{camp.sentCount}</strong>
                      </span>
                      {camp.failedCount > 0 && (
                        <span className="text-red-700">
                          Failed: <strong>{camp.failedCount}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : progress ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="rounded-[10px] border border-galla-line bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {progress.done ? (
                      progress.halted ? (
                        <AlertTriangle className="h-5 w-5 text-red-600" />
                      ) : (
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                      )
                    ) : (
                      <Loader2 className="h-5 w-5 animate-spin text-galla-teal" />
                    )}
                    <h4 className="text-[15px] font-bold text-galla-ink">
                      {progress.done
                        ? progress.halted
                          ? "Broadcast Stopped Early"
                          : campaignType === "festival"
                            ? "Festival Greeting Broadcast Complete"
                            : "Offer Broadcast Complete"
                        : `Sending ${campaignType === "festival" ? "Greetings" : "Offers"} (${progress.processed}/${progress.total})...`}
                    </h4>
                  </div>
                  <span className="font-mono text-[12.5px] font-semibold text-galla-teal">
                    {Math.min(100, Math.round((progress.processed / Math.max(1, progress.total)) * 100))}%
                  </span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-galla-paper overflow-hidden border border-galla-line/60">
                  <div
                    className={`h-full transition-all duration-300 ${
                      progress.halted ? "bg-red-500" : "bg-galla-teal"
                    }`}
                    style={{
                      width: `${Math.min(100, Math.round((progress.processed / Math.max(1, progress.total)) * 100))}%`,
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div className="rounded-[8px] border border-green-200 bg-green-50 p-3 text-center">
                    <p className="text-[11px] uppercase tracking-wide text-green-800 font-semibold">
                      Sent
                    </p>
                    <p className="text-[20px] font-bold text-green-900 font-mono mt-0.5">
                      {progress.sent}
                    </p>
                  </div>
                  <div className="rounded-[8px] border border-red-200 bg-red-50 p-3 text-center">
                    <p className="text-[11px] uppercase tracking-wide text-red-800 font-semibold">
                      Failed
                    </p>
                    <p className="text-[20px] font-bold text-red-900 font-mono mt-0.5">
                      {progress.failed}
                    </p>
                  </div>
                  <div className="rounded-[8px] border border-galla-line bg-galla-paper p-3 text-center">
                    <p className="text-[11px] uppercase tracking-wide text-galla-ink-soft font-semibold">
                      Skipped Dupes
                    </p>
                    <p className="text-[20px] font-bold text-galla-ink font-mono mt-0.5">
                      {progress.skipped}
                    </p>
                  </div>
                </div>

                {progress.haltReason && (
                  <div className="rounded-[6px] border border-red-300 bg-red-50 p-3 text-[12.5px] text-red-900">
                    <strong>Reason stopped:</strong> {progress.haltReason}
                  </div>
                )}

                {progress.failures.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    <p className="text-[12px] font-semibold text-galla-ink">
                      Failed Recipients ({progress.failures.length})
                    </p>
                    <div className="max-h-56 overflow-y-auto divide-y divide-galla-line border border-galla-line rounded-[6px] bg-galla-paper/40">
                      {progress.failures.slice(0, 50).map((f, idx) => (
                        <div key={`${f.phone}-${idx}`} className="px-3 py-2 text-[12px]">
                          <span className="font-semibold text-galla-ink">{f.name}</span>{" "}
                          <span className="font-mono text-galla-ink-soft">({f.phone})</span>:{" "}
                          <span className="text-red-700">{f.error}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
            <div className="mx-auto grid w-full max-w-7xl grid-cols-1 lg:grid-cols-12 lg:h-full gap-5 px-4 sm:px-8 py-5">
              {/* Left Pane: Template, Message, Poster & Live Preview */}
              <div className="lg:col-span-5 lg:h-full lg:overflow-y-auto lg:pr-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-galla-line bg-galla-paper/50 px-3.5 py-2.5">
                  <span className="text-[11.5px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                    Message Template
                  </span>
                  <div className="inline-flex rounded-[6px] border border-galla-line bg-white p-0.5 text-[12px]">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => {
                        setConfirming(false);
                        setErrorMsg(null);
                        setCampaignType("offer");
                        if (whatsappOffersConfig?.supportsImage === false) {
                          setImageUrl(null);
                          setImagePublicId(null);
                        }
                      }}
                      className={`px-3 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer ${
                        campaignType === "offer"
                          ? "bg-galla-teal text-white"
                          : "text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      Special Offer
                    </button>
                    <button
                      type="button"
                      disabled={isSending || whatsappOffersConfig?.supportsFestival === false}
                      onClick={() => {
                        setConfirming(false);
                        setErrorMsg(null);
                        setCampaignType("festival");
                      }}
                      className={`px-3 py-1 rounded-[4px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                        campaignType === "festival"
                          ? "bg-galla-teal text-white"
                          : "text-galla-ink-soft hover:text-galla-ink"
                      }`}
                    >
                      Festival Greeting
                    </button>
                  </div>
                </div>

                {campaignType === "festival" && (
                  <div className="space-y-2 rounded-[8px] border border-galla-line bg-white p-3.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[12px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                        Festival Greeting (maps to {"{{2}}"})
                      </label>
                      <span className="text-[11px] font-mono text-galla-ink-soft">
                        {cleanedFestivalGreeting.length}/120
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={120}
                      disabled={!wabaConnected || isSending}
                      value={festivalGreeting}
                      onChange={(e) => {
                        setConfirming(false);
                        setFestivalGreeting(e.target.value);
                      }}
                      placeholder="Happy Diwali / Eid Mubarak / Merry Christmas"
                      className="w-full rounded-[8px] border border-galla-line bg-galla-paper/30 px-3 py-2 text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 focus:border-galla-teal focus:bg-white focus:outline-none disabled:opacity-60"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {FESTIVAL_GREETING_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={!wabaConnected || isSending}
                          onClick={() => {
                            setConfirming(false);
                            setFestivalGreeting(preset);
                          }}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                            festivalGreeting === preset
                              ? "border-galla-teal bg-galla-teal/10 text-galla-teal"
                              : "border-galla-line bg-white text-galla-ink-soft hover:text-galla-ink"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2 rounded-[8px] border border-galla-line bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[12px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                      {campaignType === "festival"
                        ? "Custom Wish Message (maps to {{4}})"
                        : "Offer Details (maps to {{2}})"}
                    </label>
                    <span className="text-[11px] font-mono text-galla-ink-soft">
                      {cleanedOffer.length}/900
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={900}
                    disabled={!wabaConnected || isSending}
                    value={offerText}
                    onChange={(e) => {
                      setConfirming(false);
                      setOfferText(e.target.value);
                    }}
                    placeholder={
                      campaignType === "festival"
                        ? "May this celebration bring brightness, positivity, and new beginnings to your life."
                        : "20% off on Hair Spa & Keratin this weekend"
                    }
                    className="w-full rounded-[8px] border border-galla-line bg-galla-paper/30 p-3 text-[13.5px] text-galla-ink placeholder:text-galla-ink-soft/50 focus:border-galla-teal focus:bg-white focus:outline-none disabled:opacity-60"
                  />
                  {hasNewlines && (
                    <p className="text-[11px] text-amber-700">
                      Note: Line breaks automatically collapse to spaces because Meta rejects newlines in template parameters.
                    </p>
                  )}
                </div>

                {/* Optional Poster Uploader */}
                <div className="space-y-2 rounded-[8px] border border-galla-line bg-white p-3.5">
                  <label className="block text-[12px] font-semibold uppercase tracking-wide text-galla-ink-soft">
                    {campaignType === "festival"
                      ? "Festival Poster (Optional · ≤ 5 MB)"
                      : "Offer Poster (Optional · ≤ 5 MB)"}
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png"
                    onChange={handlePosterUpload}
                    className="hidden"
                  />

                  {imageUrl ? (
                    <div className="relative rounded-[8px] border border-galla-line bg-galla-paper overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageUrl}
                        alt="Poster preview"
                        className="w-full h-36 object-contain"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setConfirming(false);
                          setImageUrl(null);
                          setImagePublicId(null);
                        }}
                        className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[5px] bg-white/95 border border-galla-line px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer shadow-xs"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!wabaConnected || !supportsImage || isUploading || isSending}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-24 rounded-[8px] border border-dashed border-galla-line bg-galla-paper/50 hover:bg-galla-paper flex items-center justify-center gap-3 px-4 text-left cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isUploading ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin text-galla-teal shrink-0" />
                          <span className="text-[12.5px] font-medium text-galla-ink">
                            Uploading poster...
                          </span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="h-5 w-5 text-galla-teal shrink-0" />
                          <div>
                            <div className="text-[12.5px] font-semibold text-galla-ink">
                              {supportsImage ? "Upload Poster Image" : "Image Template Not Configured"}
                            </div>
                            <div className="text-[11px] text-galla-ink-soft">
                              JPEG or PNG up to 5 MB (no extra Meta fee)
                            </div>
                          </div>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Live WhatsApp Preview */}
                <div className="rounded-[8px] border border-emerald-200 bg-emerald-50/70 p-3.5 text-[12.5px] text-emerald-950 space-y-2">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-800">
                    WhatsApp Preview
                  </p>
                  {campaignType === "festival" ? (
                    <div className="space-y-2 leading-relaxed break-words">
                      <p>
                        Hello <span className="font-bold">Aarav</span>,
                        <br />
                        <span className="font-bold">
                          {cleanedFestivalGreeting || "Happy Diwali"}
                        </span>{" "}
                        from <span className="font-bold">{salonName}</span>!
                      </p>
                      <p>
                        {cleanedOffer || (
                          <span className="text-emerald-800/60 italic">
                            your festival wish message...
                          </span>
                        )}
                      </p>
                      <p>
                        Wishing you and your loved ones happiness, peace, and wonderful moments ahead. Thank you for choosing us!
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 leading-relaxed break-words">
                      <p>
                        Hello <span className="font-bold">Aarav</span>,
                        <br />
                        We have a special offer for you:
                      </p>
                      <p className="font-bold">
                        {cleanedOffer || (
                          <span className="font-normal text-emerald-800/60 italic">
                            your offer details...
                          </span>
                        )}
                      </p>
                      <p>
                        Visit our salon to enjoy this offer. Thank you for choosing us!
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Pane: Full-Height Audience Picker */}
              <div className="lg:col-span-7 max-h-[60vh] lg:max-h-none lg:h-full flex flex-col min-h-[380px] rounded-[10px] border border-galla-line bg-white overflow-hidden">
                <div className="p-4 border-b border-galla-line bg-galla-paper/40 space-y-3 shrink-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(audienceType === "students"
                        ? ([{ id: "all" as const, label: "All Students" }] as const)
                        : ([
                            { id: "all" as const, label: "All Customers" },
                            { id: "favorites" as const, label: "Favourites", hasStar: true },
                            { id: "30d" as const, label: "Last 30 Days" },
                            { id: "90d" as const, label: "Last 90 Days" },
                            { id: "top_spenders" as const, label: "Top Spenders" },
                          ] as const)
                      ).map((chip) => {
                        const active = audienceFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setAudienceFilter(chip.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[5px] text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                              active
                                ? "bg-galla-teal text-white border-galla-teal"
                                : "bg-white text-galla-ink-soft border-galla-line hover:text-galla-ink"
                            }`}
                          >
                            {"hasStar" in chip && chip.hasStar && (
                              <Star
                                className={`h-3 w-3 ${
                                  active ? "fill-white text-white" : "fill-amber-400 text-amber-500"
                                }`}
                              />
                            )}
                            <span>{chip.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 text-[11.5px]">
                      <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="font-semibold text-galla-teal hover:underline cursor-pointer"
                      >
                        Select Shown ({filteredCustomers.length})
                      </button>
                      <span className="text-galla-line">|</span>
                      <button
                        type="button"
                        onClick={handleClearSelection}
                        className="font-medium text-galla-ink-soft hover:text-galla-ink cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-2 rounded-[6px] border border-galla-line bg-white">
                    <Search className="h-3.5 w-3.5 text-galla-ink-soft shrink-0" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter recipients by name or phone..."
                      className="w-full bg-transparent text-[13px] text-galla-ink placeholder:text-galla-ink-soft/60 outline-none"
                    />
                    <span className="rounded-full bg-galla-paper px-2.5 py-0.5 text-[11px] font-mono font-semibold text-galla-teal shrink-0">
                      {selectedCount} selected
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-galla-line">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-10 text-center text-[13px] text-galla-ink-soft">
                      No {audienceType === "students" ? "students" : "customers"} with valid phone numbers match this filter.
                    </div>
                  ) : (
                    filteredCustomers.map((c) => {
                      const checked = selectedIds.has(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer text-[13px] transition-colors ${
                            checked ? "bg-galla-teal/5 hover:bg-galla-teal/10" : "hover:bg-galla-paper/50"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCustomer(c.id)}
                              className="h-4 w-4 rounded accent-galla-teal cursor-pointer"
                            />
                            <span className="font-semibold text-galla-ink truncate">
                              {c.name}
                            </span>
                            {c.isFavorite && (
                              <Star className="h-3 w-3 fill-amber-400 text-amber-500 shrink-0" />
                            )}
                            <span className="font-mono text-[12px] text-galla-ink-soft shrink-0">
                              {c.phone}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-[11.5px] text-galla-ink-soft shrink-0">
                            {(c.totalSpent || 0) > 0 && (
                              <span className="font-semibold text-galla-ink">
                                {formatRupee(c.totalSpent || 0)}
                              </span>
                            )}
                            <span>{c.lastVisit}</span>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                {selectedCount > 250 && (
                  <p className="shrink-0 border-t border-amber-200 bg-amber-50 px-4 py-2 text-[11.5px] text-amber-800">
                    Heads up: Brand-new Meta WhatsApp numbers start with a 250 business-initiated messages / 24h limit until Meta increases your messaging tier.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Full-Screen Footer */}
      <div className="shrink-0 border-t border-galla-line bg-galla-paper/80 px-4 sm:px-8 py-3.5">
        <div className="mx-auto flex w-full max-w-7xl flex-col sm:flex-row sm:items-center justify-between gap-3">
          {progress?.done ? (
            <>
              <span className="text-[12.5px] text-galla-ink-soft">
                Broadcast logged to your campaign history.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-[6px] bg-galla-teal px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95 cursor-pointer"
              >
                Done
              </button>
            </>
          ) : view === "history" ? (
            <>
              <span className="text-[12px] text-galla-ink-soft">
                Showing last 10 promotional campaigns for this{" "}
                {audienceType === "students" ? "academy" : "salon"}.
              </span>
              <button
                type="button"
                onClick={() => setView("compose")}
                className="inline-flex items-center justify-center rounded-[6px] border border-galla-line bg-white px-4 py-2 text-[13px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
              >
                Back to Compose
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[12.5px] text-galla-ink">
                <Users className="h-4 w-4 text-galla-teal shrink-0" />
                <span>
                  <strong>{selectedCount}</strong> recipient{selectedCount === 1 ? "" : "s"} • Est. Meta bill:{" "}
                  <strong className="font-mono text-galla-teal">
                    ~₹{estimatedCostInr.toFixed(2)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                {confirming ? (
                  <>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => setConfirming(false)}
                      className="rounded-[6px] border border-galla-line bg-white px-3 py-2 text-[12.5px] font-semibold text-galla-ink hover:bg-galla-paper cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={handleStartBroadcast}
                      className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95 cursor-pointer shadow-sm"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Confirm &amp; Send ({selectedCount})
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={
                      !wabaConnected ||
                      isSending ||
                      isUploading ||
                      (campaignType === "festival" && cleanedFestivalGreeting.length < 2) ||
                      cleanedOffer.length < 3 ||
                      selectedCount === 0
                    }
                    onClick={() => setConfirming(true)}
                    className="inline-flex items-center gap-1.5 rounded-[6px] bg-galla-teal px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {campaignType === "festival"
                      ? "Review & Send Greeting"
                      : "Review & Send Offer"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
