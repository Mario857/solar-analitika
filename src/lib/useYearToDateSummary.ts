"use client";

import { useState, useEffect } from "react";
import { Config, MonthSelection, MonthSummary } from "@/lib/types";
import { computeMonthSummary, toMonthPrefix } from "@/lib/calculations";
import { getAllCachedMonthKeys, getCachedMonth } from "@/lib/cache";

/** One cached month with the flags that tell a genuine zero apart from "no data" */
export interface CachedMonthSummary {
  summary: MonthSummary;
  hasConsumption: boolean;
  hasFusionSolar: boolean;
}

export interface YearToDateSummary {
  year: number;
  /** Cached months of the year that hold at least one day of readings */
  loadedMonthCount: number;
  /** Months that had consumption data — only those contribute to the euro totals */
  monthsWithBillCount: number;
  savedEur: number;
  /** What the year really cost so far: invoices minus surplus payouts (otkup) */
  paidEur: number;
  productionKwh: number;
  /** Feed-in is the fallback "solar output" figure for users without FusionSolar */
  feedInKwh: number;
  hasProductionData: boolean;
  /** Share of the system cost earned back this year (%); null when no cost is configured */
  investmentRecoveredPercent: number | null;
}

export interface YearCacheOverview {
  yearToDate: YearToDateSummary;
  /** Every loaded month of the selected year, oldest first */
  monthsOfYear: CachedMonthSummary[];
  /** The selected month one year earlier, when cached */
  sameMonthPreviousYear: CachedMonthSummary | null;
}

interface LoadedYearCacheOverview {
  /** Selection the result belongs to, so a stale result is never shown after switching months */
  selectionKey: string;
  overview: YearCacheOverview;
}

async function loadCachedMonthSummary(monthKey: string, config: Config): Promise<CachedMonthSummary | null> {
  const cached = await getCachedMonth(monthKey);
  if (cached === null || cached.sortedDays.length === 0) return null;
  return {
    summary: computeMonthSummary(cached, config),
    hasConsumption: cached.hasConsumption,
    hasFusionSolar: cached.hasFusionSolar,
  };
}

export function summarizeYearToDate(
  year: number,
  monthsOfYear: CachedMonthSummary[],
  systemCostEur: number
): YearToDateSummary {
  const monthsWithBill = monthsOfYear.filter((month) => month.hasConsumption);
  const monthsWithProduction = monthsOfYear.filter((month) => month.hasFusionSolar);
  const savedEur = monthsWithBill.reduce((total, month) => total + month.summary.savingsEur, 0);
  /* MonthSummary defines savings = bill without solar − effective cost, so the effective
     cost (invoice minus otkup payout) is recovered without recomputing the bill. */
  const paidEur = monthsWithBill.reduce(
    (total, month) => total + (month.summary.billWithoutSolarEur - month.summary.savingsEur),
    0
  );
  const hasInvestmentShare = systemCostEur > 0 && monthsWithBill.length > 0;
  return {
    year,
    loadedMonthCount: monthsOfYear.length,
    monthsWithBillCount: monthsWithBill.length,
    savedEur,
    paidEur,
    productionKwh: monthsWithProduction.reduce((total, month) => total + month.summary.totalSolarProductionKwh, 0),
    feedInKwh: monthsOfYear.reduce((total, month) => total + month.summary.totalFeedInKwh, 0),
    hasProductionData: monthsWithProduction.length > 0,
    investmentRecoveredPercent: hasInvestmentShare ? (savedEur / systemCostEur) * 100 : null,
  };
}

/**
 * Year-to-date totals for the selected month's calendar year, read from the IndexedDB
 * cache only — the home screen must never trigger HEP requests just to fill a summary.
 * Reloads whenever a month is (re)cached. Returns null until the first load finishes.
 */
export function useYearToDateSummary(
  selectedMonth: MonthSelection,
  config: Config,
  cacheRevision: number
): YearCacheOverview | null {
  const selectedYear = selectedMonth.year;
  const selectedMonthNumber = selectedMonth.month;
  const selectionKey = toMonthPrefix(selectedMonth);
  const [loadedOverview, setLoadedOverview] = useState<LoadedYearCacheOverview | null>(null);

  useEffect(() => {
    let isCancelled = false;
    async function loadYearOverview() {
      const yearPrefix = `${selectedYear}-`;
      const allMonthKeys = await getAllCachedMonthKeys();
      const monthKeysOfYear = allMonthKeys.filter((monthKey) => monthKey.startsWith(yearPrefix)).sort();
      const previousYearMonthKey = toMonthPrefix({ month: selectedMonthNumber, year: selectedYear - 1 });
      const [loadedMonths, sameMonthPreviousYear] = await Promise.all([
        Promise.all(monthKeysOfYear.map((monthKey) => loadCachedMonthSummary(monthKey, config))),
        loadCachedMonthSummary(previousYearMonthKey, config),
      ]);
      if (isCancelled) return;
      const monthsOfYear = loadedMonths.filter((month): month is CachedMonthSummary => month !== null);
      setLoadedOverview({
        selectionKey,
        overview: {
          yearToDate: summarizeYearToDate(selectedYear, monthsOfYear, config.systemCostEur),
          monthsOfYear,
          sameMonthPreviousYear,
        },
      });
    }
    loadYearOverview();
    return () => {
      isCancelled = true;
    };
  }, [selectedYear, selectedMonthNumber, selectionKey, config, cacheRevision]);

  if (!loadedOverview || loadedOverview.selectionKey !== selectionKey) return null;
  return loadedOverview.overview;
}
