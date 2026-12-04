"use client";

import { DailyEnergyData, DerivedMonthlyData, BillBreakdown, Config, MonthForecast, MonthSelection } from "@/lib/types";
import { toMonthPrefix } from "@/lib/calculations";
import { buildHomeHeadline } from "@/lib/homeHeadline";
import { buildBillReference, detectHomeAlerts, toDateKey, HomeAlert } from "@/lib/alerts";
import { useYearToDateSummary, YearCacheOverview } from "@/lib/useYearToDateSummary";
import ForecastDisclosure from "@/components/ForecastDisclosure";
import HomeAlertLine from "@/components/HomeAlertLine";
import YearToDateStrip from "@/components/YearToDateStrip";

interface HomeSummaryProps {
  sortedDays: string[];
  dailyData: Record<string, DailyEnergyData>;
  derived: DerivedMonthlyData;
  bill: BillBreakdown | null;
  billWithoutSolar: number | null;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
  config: Config;
  selectedMonth: MonthSelection;
  cacheRevision: number;
  forecast: MonthForecast | null;
  onOpenYearlyOverview?: () => void;
}

/**
 * Bill per day that is fair to compare with finished months. A month in progress already
 * carries its full fixed fees, so month-to-date ÷ days would look alarmingly high early
 * on — use the projected month-end bill instead, or skip the comparison without one.
 */
function getComparableBillPerDay(props: HomeSummaryProps, daysInMonth: number): number | null {
  if (!props.hasConsumption || props.bill === null) return null;
  const isCompleteMonth = props.sortedDays.length >= daysInMonth;
  if (isCompleteMonth) return props.bill.total / daysInMonth;
  if (props.forecast !== null) return props.forecast.projectedBillEur / props.forecast.totalDaysInMonth;
  return null;
}

function findAlerts(
  props: HomeSummaryProps,
  yearOverview: YearCacheOverview | null,
  daysInMonth: number,
  todayDateKey: string
): HomeAlert[] {
  const selectedMonthKey = toMonthPrefix(props.selectedMonth);
  const analyzedDays = props.sortedDays.length;
  const sameMonthPreviousYear = yearOverview?.sameMonthPreviousYear ?? null;
  /* Bills are seasonal: every winter month is far above the year's average, so the
     only fair reference is the same calendar month a year earlier. */
  const billReferenceMonths = sameMonthPreviousYear !== null && sameMonthPreviousYear.hasConsumption
    ? [sameMonthPreviousYear.summary]
    : [];
  const hasPreviousYearProduction =
    sameMonthPreviousYear !== null && sameMonthPreviousYear.hasFusionSolar && sameMonthPreviousYear.summary.analyzedDays > 0;
  const previousYearProductionPerDayKwh = sameMonthPreviousYear !== null && hasPreviousYearProduction
    ? sameMonthPreviousYear.summary.totalSolarProductionKwh / sameMonthPreviousYear.summary.analyzedDays
    : null;
  const productionPerDayKwh = props.hasFusionSolar && analyzedDays > 0
    ? props.derived.totalSolarProduction / analyzedDays
    : null;

  return detectHomeAlerts({
    sortedDays: props.sortedDays,
    dailyData: props.dailyData,
    hasConsumption: props.hasConsumption,
    todayDateKey,
    billPerDayEur: getComparableBillPerDay(props, daysInMonth),
    otherMonthsBillPerDay: buildBillReference(billReferenceMonths),
    productionPerDayKwh,
    analyzedDays,
    previousYearProductionPerDayKwh,
  });
}

/** Top of the home screen: the headline answer, the forecast line, alerts and the year so far */
export default function HomeSummary(props: HomeSummaryProps) {
  const { selectedMonth, bill, billWithoutSolar, forecast, hasConsumption, hasFusionSolar } = props;
  const yearOverview = useYearToDateSummary(selectedMonth, props.config, props.cacheRevision);

  const today = new Date();
  const isMonthInProgress = today.getFullYear() === selectedMonth.year && today.getMonth() + 1 === selectedMonth.month;
  const daysInMonth = new Date(selectedMonth.year, selectedMonth.month, 0).getDate();

  const headline = buildHomeHeadline({
    selectedMonth,
    isMonthInProgress,
    analyzedDays: props.sortedDays.length,
    daysInMonth,
    derived: props.derived,
    bill,
    billWithoutSolar,
    hasFusionSolar,
    hasConsumption,
    forecast,
  });
  const footnote = headline.footnote
    ? <p className="text-xs text-text-dim leading-relaxed mt-1">{headline.footnote}</p>
    : null;

  const savingsSoFarEur = hasConsumption && bill !== null && billWithoutSolar !== null
    ? billWithoutSolar - bill.effectiveCostEur
    : null;
  const forecastLine = forecast
    ? (
      <ForecastDisclosure
        forecast={forecast}
        hasFusionSolar={hasFusionSolar}
        hasConsumption={hasConsumption}
        savingsSoFarEur={savingsSoFarEur}
        isMonthInProgress={isMonthInProgress}
      />
    )
    : null;

  const alerts = findAlerts(props, yearOverview, daysInMonth, toDateKey(today));
  const yearToDateStrip = yearOverview
    ? <YearToDateStrip yearToDate={yearOverview.yearToDate} onOpenYearlyOverview={props.onOpenYearlyOverview} />
    : null;

  return (
    <section aria-label="Sažetak mjeseca" className="mb-4">
      <div className="mb-3">
        <h2 className="text-lg sm:text-xl font-semibold leading-snug text-text-bright">{headline.sentence}</h2>
        {footnote}
      </div>
      {forecastLine}
      <HomeAlertLine alerts={alerts} />
      {yearToDateStrip}
    </section>
  );
}
