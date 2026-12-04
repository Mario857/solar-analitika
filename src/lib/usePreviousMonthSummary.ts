"use client";

import { useState, useEffect } from "react";
import { Config, MonthSelection, MonthSummary } from "@/lib/types";
import { computeMonthSummary, toMonthPrefix } from "@/lib/calculations";
import { getCachedMonth } from "@/lib/cache";

/** Summary of the month before the selected one, plus which data sources it had */
export interface PreviousMonthSummary {
  summary: MonthSummary;
  /* MonthSummary reports 0 € / 0 % when a source was missing — these flags tell
     a genuine zero apart from "no data", so we never show a bogus delta. */
  hasConsumption: boolean;
  hasFusionSolar: boolean;
}

interface LoadedPreviousMonth {
  /** Month key the result belongs to, so a stale result is never shown for a newly selected month */
  monthKey: string;
  result: PreviousMonthSummary | null;
}

function getPreviousMonthKey(selectedMonth: MonthSelection): string {
  const isJanuary = selectedMonth.month === 1;
  const previousMonth: MonthSelection = isJanuary
    ? { month: 12, year: selectedMonth.year - 1 }
    : { month: selectedMonth.month - 1, year: selectedMonth.year };
  return toMonthPrefix(previousMonth);
}

/**
 * Loads the previous month from the IndexedDB cache only — never fetches from HEP,
 * because comparing should not cost an API round-trip. Returns null when it isn't cached.
 */
export function usePreviousMonthSummary(
  selectedMonth: MonthSelection,
  config: Config,
  cacheRevision: number
): PreviousMonthSummary | null {
  const previousMonthKey = getPreviousMonthKey(selectedMonth);
  const [loadedPreviousMonth, setLoadedPreviousMonth] = useState<LoadedPreviousMonth | null>(null);

  useEffect(() => {
    let isCancelled = false;
    async function loadPreviousMonth() {
      const cached = await getCachedMonth(previousMonthKey);
      if (isCancelled) return;
      const hasUsableData = cached !== null && cached.sortedDays.length > 0;
      const result = hasUsableData
        ? { summary: computeMonthSummary(cached, config), hasConsumption: cached.hasConsumption, hasFusionSolar: cached.hasFusionSolar }
        : null;
      setLoadedPreviousMonth({ monthKey: previousMonthKey, result });
    }
    loadPreviousMonth();
    return () => {
      isCancelled = true;
    };
  }, [previousMonthKey, config, cacheRevision]);

  if (!loadedPreviousMonth || loadedPreviousMonth.monthKey !== previousMonthKey) return null;
  return loadedPreviousMonth.result;
}
