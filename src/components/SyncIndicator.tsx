"use client";

import { useEffect, useState } from "react";

/** The freshness text only changes by the minute, so one re-render a minute is enough */
const FRESHNESS_TICK_MS = 60 * 1000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

interface SyncIndicatorProps {
  /** ISO timestamp of when the data on screen was fetched, null when nothing is shown */
  fetchedAt: string | null;
  /** Non-empty while data is being fetched, e.g. "sinkronizacija…" or "sinkronizacija 3/12" */
  syncLabel: string;
  /** A manual refresh while the shown month is already loading would only race it */
  isRefreshDisabled: boolean;
  onRefresh: () => void;
}

/** "ažurirano prije 5 min" — how old the numbers on screen are, in the words people use */
function formatFreshness(fetchedAt: string, nowMs: number): string {
  const fetchedDate = new Date(fetchedAt);
  const ageMs = nowMs - fetchedDate.getTime();
  if (ageMs < MINUTE_MS) return "ažurirano upravo sad";
  if (ageMs < HOUR_MS) return `ažurirano prije ${Math.floor(ageMs / MINUTE_MS)} min`;
  if (ageMs < DAY_MS) return `ažurirano prije ${Math.floor(ageMs / HOUR_MS)} h`;
  const hours = String(fetchedDate.getHours()).padStart(2, "0");
  const minutes = String(fetchedDate.getMinutes()).padStart(2, "0");
  return `ažurirano ${fetchedDate.getDate()}.${fetchedDate.getMonth() + 1}.${fetchedDate.getFullYear()}. ${hours}:${minutes}`;
}

/**
 * Data loads by itself, so the month bar only needs to say how fresh it is and
 * offer a quiet way to force a refresh — not a big call-to-action button.
 */
export default function SyncIndicator({ fetchedAt, syncLabel, isRefreshDisabled, onRefresh }: SyncIndicatorProps) {
  /* The clock lives in state: reading Date.now() during render would make the
     text change on unrelated re-renders and never on its own. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const intervalId = setInterval(() => setNowMs(Date.now()), FRESHNESS_TICK_MS);
    return () => clearInterval(intervalId);
  }, []);

  const isSyncing = syncLabel !== "";
  const freshnessText = fetchedAt ? formatFreshness(fetchedAt, nowMs) : "";
  const visibleText = isSyncing ? syncLabel : freshnessText;
  /* globals.css only shows .spinner inside a .loading parent */
  const loadingClass = isSyncing ? "loading" : "";

  return (
    <div className={`flex items-center gap-2 font-mono text-xs text-text-dim ${loadingClass}`}>
      <div className="spinner" />
      <span role="status" aria-live="polite">{visibleText}</span>
      <button
        type="button"
        className="w-7 h-7 flex items-center justify-center rounded-sm bg-transparent border border-transparent text-sm leading-none text-text-dim cursor-pointer transition-colors duration-150 hover:text-amber hover:border-border disabled:opacity-35 disabled:cursor-wait"
        onClick={onRefresh}
        disabled={isRefreshDisabled}
        aria-label="Osvježi podatke"
        title="Osvježi podatke"
      >
        &#8635;
      </button>
    </div>
  );
}
