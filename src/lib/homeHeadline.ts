import { BillBreakdown, DerivedMonthlyData, MonthForecast, MonthSelection } from "@/lib/types";
import { formatEurExact, formatEurRounded, formatKwhRounded } from "@/lib/formatHr";

/* Croatian needs the locative case after "u" ("u siječnju"), which toLocaleString cannot produce */
const MONTH_NAMES_LOCATIVE = [
  "siječnju", "veljači", "ožujku", "travnju", "svibnju", "lipnju",
  "srpnju", "kolovozu", "rujnu", "listopadu", "studenom", "prosincu",
];
/** Below this the savings round to nothing and "uštedio 0 €" would read like a bug */
const MIN_REPORTABLE_SAVINGS_EUR = 0.5;

export interface HomeHeadlineInput {
  selectedMonth: MonthSelection;
  /** True when the selected month is the calendar month we are in right now */
  isMonthInProgress: boolean;
  analyzedDays: number;
  daysInMonth: number;
  derived: DerivedMonthlyData;
  bill: BillBreakdown | null;
  billWithoutSolar: number | null;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
  forecast: MonthForecast | null;
}

export interface HomeHeadline {
  /** The one sentence that answers "what did solar do for me this month?" */
  sentence: string;
  /** Optional second, quieter sentence (surplus payout, missing data) */
  footnote: string | null;
}

/** Otkup = HEP buys the monthly surplus; it lowers the real cost below the invoice total */
function describeSurplusPayout(bill: BillBreakdown, isMonthInProgress: boolean): string | null {
  if (bill.surplusCreditEur <= 0) return null;
  const payoutVerb = isMonthInProgress ? "do sada otkupljuje" : "otkupljuje";
  const payoutText = `Višak od ${formatKwhRounded(bill.surplusKwh)} HEP ${payoutVerb} za ${formatEurExact(bill.surplusCreditEur)}`;
  if (bill.effectiveCostEur < 0) {
    return `${payoutText}, pa ste nakon računa u plusu ${formatEurExact(-bill.effectiveCostEur)}.`;
  }
  return `${payoutText}, pa je stvarni trošak ${formatEurExact(bill.effectiveCostEur)}.`;
}

function buildEnergyOnlyHeadline(input: HomeHeadlineInput, periodLabel: string): HomeHeadline {
  const { derived, hasFusionSolar, isMonthInProgress } = input;
  const progressWord = isMonthInProgress ? " do sada" : "";
  const sentence = hasFusionSolar
    ? `${periodLabel} paneli su${progressWord} proizveli ${formatKwhRounded(derived.totalSolarProduction)}, od čega je ${formatKwhRounded(derived.totalFeedIn)} predano u mrežu.`
    : `${periodLabel} ste${progressWord} u mrežu predali ${formatKwhRounded(derived.totalFeedIn)}.`;
  return {
    sentence,
    footnote: "Za uštedu i račun u eurima nedostaju podaci o potrošnji iz HEP-a.",
  };
}

export function buildHomeHeadline(input: HomeHeadlineInput): HomeHeadline {
  const { selectedMonth, isMonthInProgress, analyzedDays, daysInMonth, bill, billWithoutSolar, forecast } = input;
  const periodLabel = isMonthInProgress
    ? "Ovaj mjesec"
    : `U ${MONTH_NAMES_LOCATIVE[selectedMonth.month - 1]} ${selectedMonth.year}.`;

  /* A 0 € counterfactual bill is a real value, so compare against null explicitly */
  if (!input.hasConsumption || bill === null || billWithoutSolar === null) {
    return buildEnergyOnlyHeadline(input, periodLabel);
  }

  const savingsEur = billWithoutSolar - bill.effectiveCostEur;
  const surplusFootnote = describeSurplusPayout(bill, isMonthInProgress);

  if (isMonthInProgress && forecast !== null) {
    return {
      sentence: `${periodLabel} solar će vam uštedjeti oko ${formatEurRounded(forecast.projectedSavingsEur)}; račun će biti oko ${formatEurRounded(forecast.projectedBillEur)}.`,
      footnote: surplusFootnote,
    };
  }

  if (isMonthInProgress) {
    /* Too few days for a forecast — report month-to-date and say so */
    return {
      sentence: `${periodLabel} solar vam je do sada uštedio ${formatEurRounded(savingsEur)}; račun je zasad ${formatEurExact(bill.total)} (${analyzedDays}/${daysInMonth} dana).`,
      footnote: surplusFootnote,
    };
  }

  const isIncompleteMonth = analyzedDays < daysInMonth;
  const coverageNote = isIncompleteMonth ? ` (podaci za ${analyzedDays}/${daysInMonth} dana)` : "";
  const savingsClause = savingsEur >= MIN_REPORTABLE_SAVINGS_EUR
    ? `solar vam je uštedio ${formatEurRounded(savingsEur)}`
    : "solar nije donio mjerljivu uštedu";
  return {
    sentence: `${periodLabel} ${savingsClause}; račun je bio ${formatEurExact(bill.total)}${coverageNote}.`,
    footnote: surplusFootnote,
  };
}
