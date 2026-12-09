"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getOrderBillTokenAction } from "@/app/dashboard/actions";

const emptySubscribe = () => () => {};

function getClientOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}

function getServerOrigin(): string {
  return "";
}

/**
 * Resolves the customer-facing `/bill/[token]` URL for an order, using any
 * server-supplied token immediately and fetching via action only as fallback.
 */
export function useOrderBillLink(
  orderId?: string | null,
  initialToken?: string | null,
) {
  const origin = useSyncExternalStore(
    emptySubscribe,
    getClientOrigin,
    getServerOrigin,
  );
  const [fallbackEntry, setFallbackEntry] = useState<{
    orderId: string;
    token: string;
  } | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const token =
    initialToken ||
    (orderId && fallbackEntry?.orderId === orderId ? fallbackEntry.token : null);

  useEffect(() => {
    if (!orderId || initialToken) return;
    let cancelled = false;

    getOrderBillTokenAction({ orderId })
      .then((res) => {
        if (!cancelled && res.success && res.billToken) {
          setFallbackEntry({ orderId, token: res.billToken });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [orderId, initialToken]);

  const billUrl = token && origin ? `${origin}/bill/${token}` : null;
  const copied = Boolean(orderId && copiedOrderId === orderId);

  const copyBillUrl = async () => {
    if (!billUrl || !orderId) return;
    try {
      await navigator.clipboard.writeText(billUrl);
      setCopiedOrderId(orderId);
      setTimeout(() => {
        setCopiedOrderId((prev) => (prev === orderId ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  return { billUrl, copied, copyBillUrl };
}
