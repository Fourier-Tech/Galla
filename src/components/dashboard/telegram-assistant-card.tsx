"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Send, Unlink } from "lucide-react";
import {
  createTelegramLinkAction,
  disconnectTelegramAction,
  getTelegramLinkStatusAction,
  type TelegramLinkStatus,
} from "@/app/actions/telegram-actions";

export function TelegramAssistantCard() {
  const [status, setStatus] = useState<TelegramLinkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    setLoading(true);
    const res = await getTelegramLinkStatusAction();
    if (res.success && res.status) {
      setStatus(res.status);
      setError(null);
    } else if (res.error) {
      setError(res.error);
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    getTelegramLinkStatusAction().then((res) => {
      if (!active) return;
      if (res.success && res.status) {
        setStatus(res.status);
      } else if (res.error) {
        setError(res.error);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleConnect = async () => {
    setBusy(true);
    setError(null);
    const res = await createTelegramLinkAction();
    setBusy(false);
    if (!res.success || !res.deepLink) {
      setError(res.error || "Could not create Telegram link");
      return;
    }
    setDeepLink(res.deepLink);
    window.open(res.deepLink, "_blank", "noopener,noreferrer");
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    const res = await disconnectTelegramAction();
    setBusy(false);
    if (!res.success) {
      setError(res.error || "Failed to disconnect Telegram");
      return;
    }
    setDeepLink(null);
    await loadStatus();
  };

  const handleCopy = async () => {
    if (!deepLink) return;
    await navigator.clipboard.writeText(deepLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="bg-galla-surface border border-galla-line rounded-[6px] p-5 md:p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[5px] bg-galla-teal/10 text-galla-teal">
              <Send className="h-3.5 w-3.5" />
            </span>
            <h3 className="font-sans text-[15px] font-semibold text-galla-ink">
              Telegram Owner Assistant
            </h3>
            {status?.linked && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                Connected
              </span>
            )}
            {status && !status.entitled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                Add-on Inactive
              </span>
            )}
          </div>
          <p className="text-[12.5px] font-sans text-galla-ink-soft">
            Ask your bot anytime on Telegram for today&apos;s counter, low stock, advance orders, pending dues, or voice-note queries.
          </p>
        </div>

        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-galla-ink-soft" />
        ) : status?.linked ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadStatus}
              disabled={busy}
              className="rounded-[5px] border border-galla-line px-3 py-1.5 text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer disabled:opacity-50"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-rose-200 bg-rose-50 px-3 py-1.5 text-[12.5px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
            >
              <Unlink className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleConnect}
            disabled={busy || status?.configured === false || status?.entitled === false}
            className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-4 py-2 text-[13px] font-medium text-white hover:opacity-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Connect Telegram</span>
          </button>
        )}
      </div>

      {status?.configured === false && !loading && (
        <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded-[5px] px-3 py-2">
          Server env vars missing: set TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, and TELEGRAM_WEBHOOK_SECRET.
        </p>
      )}

      {status && !status.entitled && !loading && (
        <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-[5px] px-3 py-2">
          {status.linked
            ? "Your Telegram Owner Assistant add-on is currently inactive or expired. Enable or renew the add-on to resume bot replies."
            : "Telegram Owner Assistant is a paid add-on and is not active on your current plan. Contact Galla Support to enable it."}
        </p>
      )}

      {status && status.entitled && status.aiSetupPending && !loading && (
        <p className="text-[12px] text-amber-800 bg-amber-50 border border-amber-200 rounded-[5px] px-3 py-2">
          Quick buttons work right away! To enable custom AI &amp; voice questions, contact Galla Support to link your AI key.
        </p>
      )}

      {status?.linked && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-galla-line bg-galla-paper/50 px-3.5 py-2.5 text-[12.5px]">
          <span className="text-galla-ink-soft">
            Linked account:{" "}
            <strong className="text-galla-ink font-medium">{status.username || "Owner Chat"}</strong>
            {status.linkedAt
              ? ` · since ${new Date(status.linkedAt).toLocaleDateString("en-IN")}`
              : ""}
          </span>
          {status.botUsername && (
            <a
              href={`https://t.me/${status.botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-galla-teal hover:underline"
            >
              <span>Open @{status.botUsername}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {deepLink && !status?.linked && (
        <div className="rounded-[5px] border border-galla-line bg-galla-paper/60 p-3 space-y-2">
          <p className="text-[12px] font-sans text-galla-ink">
            Tap <strong>Open in Telegram</strong> and press <strong>Start</strong> (valid for 10 minutes), then click Refresh:
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={deepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-3 py-1.5 text-[12.5px] font-medium text-white hover:opacity-95"
            >
              <span>Open in Telegram</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-[5px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
            <button
              type="button"
              onClick={loadStatus}
              className="rounded-[5px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px] font-medium text-galla-ink hover:bg-galla-paper cursor-pointer"
            >
              Check Connection
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-[5px] px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
}
