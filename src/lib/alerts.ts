import { DailyEnergyData, MonthSummary } from "@/lib/types";
import { formatEurRounded, formatNumberHr, formatPercentRounded } from "@/lib/formatHr";

/** Bill per day above this multiple of the year's other months counts as unusually high */
export const HIGH_BILL_RATIO_THRESHOLD = 1.5;
/** Ignore "high bill" when the difference is pocket change — tiny bills swing by large ratios */
export const HIGH_BILL_MIN_EXCESS_EUR_PER_MONTH = 10;
/** Production per day below this share of the same month last year counts as clearly low */
export const LOW_PRODUCTION_RATIO_THRESHOLD = 0.7;
/** A few cloudy days at the start of a month are not a trend — wait for this many days */
export const LOW_PRODUCTION_MIN_ANALYZED_DAYS = 5;
/** Fixed monthly fees inflate the per-day bill of a barely started month, so short months are no reference */
export const BILL_REFERENCE_MIN_ANALYZED_DAYS = 25;
/** Used to express a per-day difference as a familiar monthly amount */
const AVERAGE_DAYS_PER_MONTH = 30;
/** How many missing dates are spelled out before the list is cut short */
const MAX_LISTED_MISSING_DAYS = 4;

export type HomeAlertKind = "missingReadings" | "highBill" | "lowProduction";

export interface HomeAlert {
  kind: HomeAlertKind;
  message: string;
}

/** Per-day figures of a reference period (other months of the year, or the same month last year) */
export interface DailyRateReference {
  valuePerDay: number;
  /** How many months the reference is built from */
  monthCount: number;
}

export interface HomeAlertInput {
  sortedDays: string[];
  dailyData: Record<string, DailyEnergyData>;
  hasConsumption: boolean;
  /** Local "YYYY-MM-DD" of today — passed in so the helper stays pure and testable */
  todayDateKey: string;
  /** This month's bill per day; null when no comparable bill exists (no consumption data, or too early in the month) */
  billPerDayEur: number | null;
  /** Average bill per day over the other cached months of the same year */
  otherMonthsBillPerDay: DailyRateReference | null;
  /** This month's solar production per day; null without FusionSolar */
  productionPerDayKwh: number | null;
  analyzedDays: number;
  /** Production per day of the same month one year earlier */
  previousYearProductionPerDayKwh: number | null;
}

/** Average bill per day across the given months; null when none of them is complete enough to compare against */
export function buildBillReference(otherMonths: MonthSummary[]): DailyRateReference | null {
  const comparableMonths = otherMonths.filter((month) => month.analyzedDays >= BILL_REFERENCE_MIN_ANALYZED_DAYS);
  if (comparableMonths.length === 0) return null;
  const billPerDaySum = comparableMonths.reduce((total, month) => total + month.billTotalEur / month.analyzedDays, 0);
  return { valuePerDay: billPerDaySum / comparableMonths.length, monthCount: comparableMonths.length };
}

export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${dayOfMonth}`;
}

function parseDateKey(dateKey: string): Date {
  const year = Number.parseInt(dateKey.slice(0, 4));
  const month = Number.parseInt(dateKey.slice(5, 7));
  const dayOfMonth = Number.parseInt(dateKey.slice(8, 10));
  return new Date(year, month - 1, dayOfMonth);
}

/**
 * Days that should have meter readings but don't: calendar dates absent between the
 * first and last loaded day, plus loaded days where the meter reported nothing at all.
 * Today and later are never counted — HEP publishes readings with a delay.
 */
export function findDaysWithMissingReadings(
  sortedDays: string[],
  dailyData: Record<string, DailyEnergyData>,
  hasConsumption: boolean,
  todayDateKey: string
): string[] {
  if (sortedDays.length === 0) return [];
  const loadedDays = new Set(sortedDays);
  const missingDays: string[] = [];
  const lastDay = sortedDays[sortedDays.length - 1];
  const cursor = parseDateKey(sortedDays[0]);
  let dateKey = toDateKey(cursor);

  while (dateKey <= lastDay && dateKey < todayDateKey) {
    /* Without consumption data a zero day is just a day without feed-in (snow, inverter
       off) — only a meter that reports neither direction is a reading gap. */
    const dayReadings = loadedDays.has(dateKey) ? dailyData[dateKey] : null;
    const isSilentMeterDay =
      dayReadings !== null && hasConsumption && dayReadings.consumedKwh === 0 && dayReadings.feedInKwh === 0;
    if (dayReadings === null || isSilentMeterDay) missingDays.push(dateKey);
    cursor.setDate(cursor.getDate() + 1);
    dateKey = toDateKey(cursor);
  }
  return missingDays;
}

function formatDayLabel(dateKey: string): string {
  return `${Number.parseInt(dateKey.slice(8, 10))}.${Number.parseInt(dateKey.slice(5, 7))}.`;
}

function describeMissingReadings(missingDays: string[]): string {
  const listedDays = missingDays.slice(0, MAX_LISTED_MISSING_DAYS).map(formatDayLabel).join(", ");
  const hasMoreDays = missingDays.length > MAX_LISTED_MISSING_DAYS;
  const dayList = hasMoreDays ? `${listedDays} i još ${missingDays.length - MAX_LISTED_MISSING_DAYS}` : listedDays;
  const dayWord = missingDays.length === 1 ? "dan" : "dana";
  return `Nedostaju očitanja za ${missingDays.length} ${dayWord} (${dayList}) — iznosi za mjesec mogu biti preniski.`;
}

function detectHighBill(input: HomeAlertInput): HomeAlert | null {
  const { billPerDayEur, otherMonthsBillPerDay } = input;
  if (billPerDayEur === null || otherMonthsBillPerDay === null) return null;
  if (otherMonthsBillPerDay.valuePerDay <= 0) return null;
  const ratio = billPerDayEur / otherMonthsBillPerDay.valuePerDay;
  const excessPerMonthEur = (billPerDayEur - otherMonthsBillPerDay.valuePerDay) * AVERAGE_DAYS_PER_MONTH;
  const isUnusuallyHigh = ratio > HIGH_BILL_RATIO_THRESHOLD && excessPerMonthEur >= HIGH_BILL_MIN_EXCESS_EUR_PER_MONTH;
  if (!isUnusuallyHigh) return null;
  const monthWord = otherMonthsBillPerDay.monthCount === 1 ? "drugog učitanog mjeseca" : "ostalih učitanih mjeseci";
  return {
    kind: "highBill",
    message: `Račun je neuobičajeno visok: ${formatNumberHr(ratio, 1)}× više po danu od prosjeka ${monthWord} iste godine (oko ${formatEurRounded(excessPerMonthEur)} više mjesečno).`,
  };
}

function detectLowProduction(input: HomeAlertInput): HomeAlert | null {
  const { productionPerDayKwh, previousYearProductionPerDayKwh, analyzedDays } = input;
  if (productionPerDayKwh === null || previousYearProductionPerDayKwh === null) return null;
  if (previousYearProductionPerDayKwh <= 0 || analyzedDays < LOW_PRODUCTION_MIN_ANALYZED_DAYS) return null;
  const ratio = productionPerDayKwh / previousYearProductionPerDayKwh;
  if (ratio >= LOW_PRODUCTION_RATIO_THRESHOLD) return null;
  return {
    kind: "lowProduction",
    message: `Proizvodnja je osjetno niža: ${formatNumberHr(productionPerDayKwh, 1)} kWh/dan, što je ${formatPercentRounded(ratio * 100)} istog mjeseca lani (${formatNumberHr(previousYearProductionPerDayKwh, 1)} kWh/dan) — provjerite panele i inverter.`,
  };
}

/**
 * Everything on the home screen that needs the user's attention, most urgent first.
 * Missing readings lead because they make the other two comparisons unreliable.
 */
export function detectHomeAlerts(input: HomeAlertInput): HomeAlert[] {
  const alerts: HomeAlert[] = [];
  const missingDays = findDaysWithMissingReadings(
    input.sortedDays,
    input.dailyData,
    input.hasConsumption,
    input.todayDateKey
  );
  if (missingDays.length > 0) {
    alerts.push({ kind: "missingReadings", message: describeMissingReadings(missingDays) });
  }
  const highBillAlert = detectHighBill(input);
  if (highBillAlert) alerts.push(highBillAlert);
  const lowProductionAlert = detectLowProduction(input);
  if (lowProductionAlert) alerts.push(lowProductionAlert);
  return alerts;
}
