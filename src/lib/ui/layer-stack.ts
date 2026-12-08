"use client";

import { useEffect, useRef } from "react";

interface LayerEntry {
  id: number;
  onClose: () => void;
  disabled: boolean;
  pushHistory: boolean;
  pushedToHistory: boolean;
  closedByPopstate: boolean;
}

type PopStateHandler = (e: PopStateEvent) => void;

const layerStack: LayerEntry[] = [];
const pushedHistoryIds: number[] = [];
const pendingPushEntries: LayerEntry[] = [];
const pendingPopIds = new Set<number>();

let nextLayerId = 1;
let listenersAttached = false;
let ignoreNextPopstateCount = 0;
let syncScheduled = false;
let fallbackPopStateHandler: PopStateHandler | null = null;

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== "Escape" || layerStack.length === 0) return;

  const top = layerStack[layerStack.length - 1];
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();

  if (top.disabled) return;
  top.onClose();
}

function handleGlobalPopState(e: PopStateEvent) {
  if (ignoreNextPopstateCount > 0) {
    ignoreNextPopstateCount -= 1;
    e.stopImmediatePropagation();
    return;
  }

  for (let i = layerStack.length - 1; i >= 0; i--) {
    const entry = layerStack[i];
    if (!entry.pushHistory) continue;

    e.stopImmediatePropagation();

    if (entry.disabled) {
      if (typeof window !== "undefined") {
        const currentState =
          window.history.state && typeof window.history.state === "object"
            ? window.history.state
            : {};
        window.history.pushState({ ...currentState, __gallaLayerId: entry.id }, "");
      }
      return;
    }

    entry.closedByPopstate = true;
    const histIdx = pushedHistoryIds.lastIndexOf(entry.id);
    if (histIdx !== -1) {
      pushedHistoryIds.splice(histIdx, 1);
    }
    entry.onClose();
    return;
  }

  // No active UI layer consumed the back button -> delegate to tab router handler
  fallbackPopStateHandler?.(e);
}

function ensureGlobalListeners() {
  if (listenersAttached || typeof window === "undefined") return;
  window.addEventListener("keydown", handleGlobalKeyDown, true);
  window.addEventListener("popstate", handleGlobalPopState, true);
  listenersAttached = true;
}

// Register immediately at module evaluation so this runs ahead of later bubble/component listeners
if (typeof window !== "undefined") {
  ensureGlobalListeners();
}

function syncLayerHistory() {
  syncScheduled = false;

  const toPush = pendingPushEntries.splice(0, pendingPushEntries.length).filter(
    (entry) => layerStack.includes(entry) && !entry.pushedToHistory && !entry.closedByPopstate,
  );

  if (typeof window === "undefined") {
    pendingPopIds.clear();
    return;
  }

  const currentLayerId = window.history.state?.__gallaLayerId;
  let stepsToPop = 0;

  if (
    pendingPopIds.size > 0 &&
    typeof currentLayerId === "number" &&
    pendingPopIds.has(currentLayerId)
  ) {
    while (pushedHistoryIds.length > 0) {
      const topId = pushedHistoryIds[pushedHistoryIds.length - 1];
      if (!pendingPopIds.has(topId)) break;
      pushedHistoryIds.pop();
      stepsToPop += 1;
    }
  } else if (pendingPopIds.size > 0) {
    for (let i = pushedHistoryIds.length - 1; i >= 0; i--) {
      if (pendingPopIds.has(pushedHistoryIds[i])) {
        pushedHistoryIds.splice(i, 1);
      }
    }
  }

  pendingPopIds.clear();

  // Pair closing + opening layers in the same commit with replaceState to avoid async go(-1) races
  if (stepsToPop > 0 && toPush.length > 0) {
    const replacement = toPush.shift()!;
    const baseState =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    replacement.pushedToHistory = true;
    pushedHistoryIds.push(replacement.id);
    window.history.replaceState({ ...baseState, __gallaLayerId: replacement.id }, "");
    stepsToPop -= 1;
  }

  if (stepsToPop > 0) {
    ignoreNextPopstateCount += 1;
    window.history.go(-stepsToPop);
  }

  for (const entry of toPush) {
    const baseState =
      window.history.state && typeof window.history.state === "object"
        ? window.history.state
        : {};
    entry.pushedToHistory = true;
    pushedHistoryIds.push(entry.id);
    window.history.pushState({ ...baseState, __gallaLayerId: entry.id }, "");
  }
}

function scheduleHistorySync() {
  if (syncScheduled || typeof window === "undefined") return;
  syncScheduled = true;
  queueMicrotask(syncLayerHistory);
}

/**
 * Registers the dashboard tab `popstate` handler so it only fires when a real
 * browser Back/Forward event was not consumed by an open modal, drawer, or detail view.
 */
export function registerTabPopStateHandler(handler: PopStateHandler): () => void {
  ensureGlobalListeners();
  fallbackPopStateHandler = handler;
  return () => {
    if (fallbackPopStateHandler === handler) {
      fallbackPopStateHandler = null;
    }
  };
}

/**
 * Registers an open modal, popup, drawer, dropdown, or dedicated detail sub-view
 * on a global LIFO navigation stack:
 * - PC/Laptop `Escape`: always closes ONLY the topmost layer, one click at a time.
 * - Mobile/Browser Back (`popstate`): when `pushHistory` is true (default), closes
 *   ONLY the topmost layer instead of leaving the page or switching tabs.
 */
export function useUiLayer(
  isOpen: boolean,
  onClose: () => void,
  options?: {
    disabled?: boolean;
    pushHistory?: boolean;
  },
) {
  const pushHistory = options?.pushHistory ?? true;
  const disabled = options?.disabled ?? false;

  const entryRef = useRef<LayerEntry | null>(null);

  useEffect(() => {
    if (entryRef.current) {
      entryRef.current.onClose = onClose;
      entryRef.current.disabled = disabled;
    }
  });

  useEffect(() => {
    if (!isOpen) return;

    ensureGlobalListeners();

    const id = nextLayerId++;
    const entry: LayerEntry = {
      id,
      onClose,
      disabled,
      pushHistory,
      pushedToHistory: false,
      closedByPopstate: false,
    };
    entryRef.current = entry;
    layerStack.push(entry);

    if (pushHistory && typeof window !== "undefined") {
      pendingPushEntries.push(entry);
      scheduleHistorySync();
    }

    return () => {
      const idx = layerStack.lastIndexOf(entry);
      if (idx !== -1) {
        layerStack.splice(idx, 1);
      }
      if (entryRef.current === entry) {
        entryRef.current = null;
      }

      if (entry.pushedToHistory && !entry.closedByPopstate) {
        pendingPopIds.add(entry.id);
        scheduleHistorySync();
      }
    };
    // Intentionally keyed only on open state & history mode; onClose/disabled stay live via entryRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, pushHistory]);
}
