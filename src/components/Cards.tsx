"use client";

import { DailyEnergyData, DerivedMonthlyData, BillBreakdown, Config, MonthSelection } from "@/lib/types";
import { usePreviousMonthSummary, PreviousMonthSummary } from "@/lib/usePreviousMonthSummary";
import { formatEurExact, formatKwhExact, formatNumberHr } from "@/lib/formatHr";

interface CardsProps {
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
}

type MetricId =
  | "savings"
  | "bill"
  | "selfSufficiency"
  | "production"
  | "feedIn"
  | "consumed"
  | "selfConsumed"
  | "household"
  | "peakPower"
  | "surplusCredit";

/** How a month-over-month change is expressed: euro difference, kWh percent change, or percentage points */
type DeltaKind = "eur" | "kwh" | "points";

interface MetricComparison {
  currentValue: number;
  previousValue: number;
  currentDays: number;
  previousDays: number;
  /* Bill is the only hero metric where a decrease is good news */
  isHigherBetter: boolean;
  kind: DeltaKind;
}

interface MetricDefinition {
  id: MetricId;
  label: string;
  isAvailable: boolean;
  value: string;
  subtitle: string;
  /** Shown under the "—" placeholder so the user knows why the value is missing */
  missingReason: string;
  colorClass: string;
  comparison: MetricComparison | null;
  /** One-line formula with this month's actual values, shown behind "kako je izračunato" */
  explanation: string;
}

interface DeltaDisplay {
  text: string;
  toneClass: string;
  description: string;
}

const MISSING_CONSUMPTION_REASON = "nema podataka o potrošnji";
const MISSING_FUSION_SOLAR_REASON = "potreban FusionSolar";
/* Each hero slot lists metrics by priority; the first available one wins, otherwise the
   first one is shown as a "—" placeholder so the row never collapses between months. */
const HERO_SLOT_PRIORITIES: MetricId[][] = [
  ["savings", "feedIn"],
  ["bill", "production"],
  ["selfSufficiency", "feedIn", "peakPower"],
];
/* Fixed order so the secondary grid keeps its shape no matter which metrics went to the hero row.
   "peakPower" is deliberately absent: it only ever appears as the last-resort hero placeholder. */
const SECONDARY_METRIC_ORDER: MetricId[] = [
  "production",
  "feedIn",
  "consumed",
  "selfConsumed",
  "household",
  "surplusCredit",
  "savings",
  "bill",
  "selfSufficiency",
];

const SOURCE_HEP = "Izvor: HEP mjerenje.";
const SOURCE_FUSION_SOLAR = "Izvor: FusionSolar.";
const SOURCE_HEP_AND_FUSION_SOLAR = "Izvor: FusionSolar i HEP mjerenje.";
const SOURCE_HEP_AND_PRICES = "Izvor: HEP mjerenje i vaše cijene.";

const VALUE_COLOR_MAP: Record<string, string> = {
  "accent-blue": "text-blue",
  "accent-green": "text-green",
  "accent-purple": "text-purple",
  "accent-cyan": "text-cyan",
  "accent-orange": "text-orange",
};

function getValueColor(metric: MetricDefinition): string {
  if (!metric.isAvailable) return "text-text-dim";
  return VALUE_COLOR_MAP[metric.colorClass] || "text-amber";
}

/**
 * Compares against the previous month. When the two months cover a different number of
 * days (e.g. the current month is still in progress), extensive totals are scaled to the
 * current day count so a half month isn't reported as a 50 % drop.
 */
function formatDelta(comparison: MetricComparison): DeltaDisplay | null {
  const hasDifferentDayCount = comparison.currentDays !== comparison.previousDays && comparison.previousDays > 0;
  const shouldScaleByDays = comparison.kind !== "points" && hasDifferentDayCount;
  const previousComparable = shouldScaleByDays
    ? (comparison.previousValue / comparison.previousDays) * comparison.currentDays
    : comparison.previousValue;
  const difference = comparison.currentValue - previousComparable;
  // A kWh percent change against a zero month is meaningless
  if (comparison.kind === "kwh" && previousComparable <= 0) return null;
  const description = shouldScaleByDays
    ? "u odnosu na prethodni mjesec (preračunato po danu)"
    : "u odnosu na prethodni mjesec";

  const formattedChange = (() => {
    if (comparison.kind === "eur") return `${Math.abs(difference).toFixed(0)} €`;
    if (comparison.kind === "points") return `${Math.abs(difference).toFixed(0)} p.p.`;
    return `${Math.abs((difference / previousComparable) * 100).toFixed(0)} %`;
  })();

  const isUnchanged = Number.parseFloat(formattedChange) === 0;
  if (isUnchanged) return { text: "= bez promjene", toneClass: "text-text-dim", description };

  const isIncrease = difference > 0;
  const isGoodChange = isIncrease === comparison.isHigherBetter;
  const arrow = isIncrease ? "▲" : "▼";
  const toneClass = isGoodChange ? "text-green" : "text-red";
  return { text: `${arrow} ${formattedChange}`, toneClass, description };
}

function buildMetrics(
  props: CardsProps,
  previousMonth: PreviousMonthSummary | null
): Record<MetricId, MetricDefinition> {
  const { sortedDays, dailyData, derived, bill, billWithoutSolar, hasFusionSolar, hasConsumption } = props;
  const currentDays = sortedDays.length;
  /* A month still in progress shows month-to-date money, not a monthly figure —
     and its bill already carries the full fixed monthly fees. */
  const daysInSelectedMonth = new Date(props.selectedMonth.year, props.selectedMonth.month, 0).getDate();
  const isPartialMonth = currentDays < daysInSelectedMonth;
  const savingsSubtitle = isPartialMonth
    ? `€ do sada (${currentDays}/${daysInSelectedMonth} dana)`
    : "€/mj u odnosu na račun bez solara";
  const billSubtitle = isPartialMonth
    ? `€ s PDV do sada (${currentDays}/${daysInSelectedMonth} dana)`
    : "€ s PDV";
  const previousSummary = previousMonth?.summary ?? null;
  const previousDays = previousSummary?.analyzedDays ?? 0;
  const hasPreviousConsumption = previousMonth?.hasConsumption ?? false;
  const hasPreviousFusionSolar = previousMonth?.hasFusionSolar ?? false;

  const compareWith = (
    currentValue: number,
    previousValue: number | null,
    isHigherBetter: boolean,
    kind: DeltaKind
  ): MetricComparison | null => {
    if (previousValue === null) return null;
    return { currentValue, previousValue, currentDays, previousDays, isHigherBetter, kind };
  };

  // Real savings compare against effective cost (invoice minus otkup payout); 0 € without solar is a valid value
  const hasBill = hasConsumption && bill !== null && billWithoutSolar !== null;
  const savings = bill && billWithoutSolar !== null ? billWithoutSolar - bill.effectiveCostEur : 0;
  const billTotal = bill?.total ?? 0;
  const netBilledKwh = bill?.netBilledKwh ?? 0;
  const effectiveCostEur = bill?.effectiveCostEur ?? 0;
  const surplusCreditEur = bill?.surplusCreditEur ?? 0;
  const surplusKwh = bill?.surplusKwh ?? 0;

  const peakGenerationKw = Math.max(...sortedDays.map((day) => dailyData[day].peakGenerationKw));
  const peakGenerationDay = sortedDays.find((day) => dailyData[day].peakGenerationKw === peakGenerationKw);
  /* "05-18" next to a kW value reads as a time — spell out the date and add the
     actual clock time, which the meter data already carries. */
  const peakSubtitle = (() => {
    if (!peakGenerationDay) return "kW";
    const dayOfMonth = peakGenerationDay.slice(8, 10);
    const month = peakGenerationDay.slice(5, 7);
    const timeOfDay = dailyData[peakGenerationDay].peakGenerationTime;
    const dateLabel = `${dayOfMonth}.${month}.`;
    return timeOfDay ? `kW · ${dateLabel} u ${timeOfDay}` : `kW · ${dateLabel}`;
  })();

  const previousSavings = previousSummary && hasPreviousConsumption ? previousSummary.savingsEur : null;
  const previousBill = previousSummary && hasPreviousConsumption ? previousSummary.billTotalEur : null;
  const previousSelfSufficiency = previousSummary && hasPreviousFusionSolar ? previousSummary.selfSufficiencyPercent : null;
  const previousProduction = previousSummary && hasPreviousFusionSolar ? previousSummary.totalSolarProductionKwh : null;
  const previousFeedIn = previousSummary ? previousSummary.totalFeedInKwh : null;

  /* Explanations repeat the formula with this month's real numbers so every card can be checked by hand */
  const dayCountLabel = `${currentDays} dana`;
  const savingsExplanation = `Ušteda = račun bez solara (${formatEurExact(billWithoutSolar ?? 0)}) − stvarni trošak (${formatEurExact(effectiveCostEur)}). ${SOURCE_HEP_AND_PRICES}`;
  /* Naknade = solidarity + renewable (OIE) surcharges + fixed monthly fees, grouped to keep the line short */
  const surchargesEur = (bill?.solidarityCost ?? 0) + (bill?.renewableEnergyCost ?? 0) + (bill?.fixedCosts ?? 0);
  const billExplanation = `Račun = energija (${formatEurExact(bill?.energyCost ?? 0)}) + mreža (${formatEurExact(bill?.networkCost ?? 0)}) + naknade (${formatEurExact(surchargesEur)}) + PDV (${formatEurExact(bill?.vatAmount ?? 0)}), obračunato na neto ${formatKwhExact(netBilledKwh)}. ${SOURCE_HEP_AND_PRICES}`;
  const selfSufficiencyExplanation = `Samodostatnost = samopotrošnja (${formatKwhExact(derived.totalSelfConsumed)}) ÷ potrošnja kuće (${formatKwhExact(derived.totalHousehold)}). ${SOURCE_HEP_AND_FUSION_SOLAR}`;
  const selfConsumedExplanation = `Samopotrošnja = proizvodnja (${formatKwhExact(derived.totalSolarProduction)}) − predano u mrežu (${formatKwhExact(derived.totalFeedIn)}), zbrojeno po danima. ${SOURCE_HEP_AND_FUSION_SOLAR}`;
  const householdExplanation = `Potrošnja kuće = samopotrošnja (${formatKwhExact(derived.totalSelfConsumed)}) + preuzeto iz mreže (${formatKwhExact(derived.totalConsumed)}). ${SOURCE_HEP_AND_FUSION_SOLAR}`;
  const surplusPricePerKwh = surplusKwh > 0 ? surplusCreditEur / surplusKwh : 0;
  const surplusExplanation = surplusKwh > 0
    ? `Otkup = višak predane energije (${formatKwhExact(surplusKwh)}) × ${formatNumberHr(surplusPricePerKwh, 4)} €/kWh, bez PDV-a. ${SOURCE_HEP_AND_PRICES}`
    : `Otkup = višak predane energije × cijena energije; ovaj mjesec nema viška iznad potrošnje. ${SOURCE_HEP_AND_PRICES}`;

  return {
    savings: {
      id: "savings",
      label: "Ušteda",
      isAvailable: hasBill,
      value: formatNumberHr(savings, 0),
      subtitle: savingsSubtitle,
      missingReason: MISSING_CONSUMPTION_REASON,
      colorClass: "accent-green",
      comparison: compareWith(savings, previousSavings, true, "eur"),
      explanation: savingsExplanation,
    },
    bill: {
      id: "bill",
      label: "Račun",
      isAvailable: hasBill,
      value: formatNumberHr(billTotal, 2),
      subtitle: billSubtitle,
      missingReason: MISSING_CONSUMPTION_REASON,
      colorClass: "accent-purple",
      comparison: compareWith(billTotal, previousBill, false, "eur"),
      explanation: billExplanation,
    },
    selfSufficiency: {
      id: "selfSufficiency",
      label: "Samodostatnost",
      isAvailable: hasFusionSolar,
      value: formatNumberHr(derived.selfSufficiency, 0) + "%",
      subtitle: "potrošnje kuće pokriva solar",
      missingReason: MISSING_FUSION_SOLAR_REASON,
      colorClass: "accent-green",
      comparison: compareWith(derived.selfSufficiency, previousSelfSufficiency, true, "points"),
      explanation: selfSufficiencyExplanation,
    },
    production: {
      id: "production",
      label: "Proizvodnja panela",
      isAvailable: hasFusionSolar,
      value: formatNumberHr(derived.totalSolarProduction, 1),
      subtitle: "kWh (FusionSolar)",
      missingReason: MISSING_FUSION_SOLAR_REASON,
      colorClass: "accent-orange",
      comparison: compareWith(derived.totalSolarProduction, previousProduction, true, "kwh"),
      explanation: `Zbroj dnevne proizvodnje panela za ${dayCountLabel}. ${SOURCE_FUSION_SOLAR}`,
    },
    feedIn: {
      id: "feedIn",
      label: "Predano u mrežu",
      isAvailable: true,
      value: formatNumberHr(derived.totalFeedIn, 1),
      subtitle: "kWh",
      missingReason: "",
      colorClass: "",
      comparison: compareWith(derived.totalFeedIn, previousFeedIn, true, "kwh"),
      explanation: `Zbroj energije predane u mrežu za ${dayCountLabel}. ${SOURCE_HEP}`,
    },
    consumed: {
      id: "consumed",
      label: "Preuzeto iz mreže",
      isAvailable: hasConsumption,
      value: formatNumberHr(derived.totalConsumed, 1),
      subtitle: "kWh",
      missingReason: MISSING_CONSUMPTION_REASON,
      colorClass: "accent-blue",
      comparison: null,
      explanation: `Zbroj energije preuzete iz mreže za ${dayCountLabel}. ${SOURCE_HEP}`,
    },
    selfConsumed: {
      id: "selfConsumed",
      label: "Samopotrošnja",
      isAvailable: hasFusionSolar,
      value: formatNumberHr(derived.totalSelfConsumed, 1),
      subtitle: `kWh (${formatNumberHr(derived.selfConsumptionRate, 0)} % proizv.)`,
      missingReason: MISSING_FUSION_SOLAR_REASON,
      colorClass: "accent-cyan",
      comparison: null,
      explanation: selfConsumedExplanation,
    },
    household: {
      id: "household",
      label: "Potrošnja kuće",
      isAvailable: hasFusionSolar,
      value: formatNumberHr(derived.totalHousehold, 1),
      subtitle: "kWh ukupno",
      missingReason: MISSING_FUSION_SOLAR_REASON,
      colorClass: "accent-purple",
      comparison: null,
      explanation: householdExplanation,
    },
    peakPower: {
      id: "peakPower",
      label: "Vršna snaga",
      isAvailable: currentDays > 0,
      value: formatNumberHr(peakGenerationKw, 2),
      subtitle: peakSubtitle,
      missingReason: "nema dnevnih podataka",
      colorClass: "",
      comparison: null,
      explanation: `Najveća 15-minutna snaga predaje u mrežu u ${dayCountLabel}. ${SOURCE_HEP}`,
    },
    surplusCredit: {
      /* Net metering pays only the monthly surplus; net billing credits every delivered kWh */
      id: "surplusCredit",
      label: bill?.billingModel === "netBilling" ? "Vrijednost predane energije" : "Otkup viška",
      isAvailable: hasBill,
      value: formatNumberHr(surplusCreditEur, 2),
      subtitle: `€ (${formatNumberHr(surplusKwh, 0)} kWh)`,
      missingReason: MISSING_CONSUMPTION_REASON,
      colorClass: "accent-green",
      comparison: null,
      explanation: surplusExplanation,
    },
  };
}

function pickHeroMetricIds(metrics: Record<MetricId, MetricDefinition>): MetricId[] {
  const chosenIds: MetricId[] = [];
  for (const slotPriorities of HERO_SLOT_PRIORITIES) {
    const candidates = slotPriorities.filter((metricId) => !chosenIds.includes(metricId));
    const firstAvailable = candidates.find((metricId) => metrics[metricId].isAvailable);
    chosenIds.push(firstAvailable ?? candidates[0]);
  }
  return chosenIds;
}

/**
 * Native <details> keeps the formula one tap away without any state. Hidden while the
 * metric is unavailable — a formula full of zeros would explain nothing.
 */
function MetricExplanation({ metric }: { metric: MetricDefinition }) {
  if (!metric.isAvailable) return null;
  return (
    <details className="font-mono text-xs text-text-dim mt-2">
      <summary className="cursor-pointer select-none">kako je izračunato</summary>
      <p className="mt-1 leading-relaxed break-words">{metric.explanation}</p>
    </details>
  );
}

function HeroMetricCard({ metric }: { metric: MetricDefinition }) {
  const displayValue = metric.isAvailable ? metric.value : "—";
  const subtitle = metric.isAvailable ? metric.subtitle : metric.missingReason;
  const delta = metric.isAvailable && metric.comparison ? formatDelta(metric.comparison) : null;
  // Reserve the delta line's height so cards with and without a comparison align
  const deltaLine = delta
    ? <div className={`font-mono text-xs mt-2 ${delta.toneClass}`} title={delta.description}>{delta.text} <span className="text-text-dim">vs. pret. mj.</span></div>
    : <div className="font-mono text-xs mt-2 text-text-dim" aria-hidden="true">&nbsp;</div>;

  return (
    <div className={`metric-card ${metric.colorClass} bg-surface-1 border border-border rounded-default px-5 py-5`}>
      <div className="font-mono text-xs uppercase tracking-widest text-text-dim mb-2">{metric.label}</div>
      <div className={`font-mono text-3xl font-bold leading-tight ${getValueColor(metric)}`}>{displayValue}</div>
      <div className="font-mono text-xs text-text-dim mt-1">{subtitle}</div>
      {deltaLine}
      <MetricExplanation metric={metric} />
    </div>
  );
}

function SecondaryMetricCard({ metric }: { metric: MetricDefinition }) {
  const displayValue = metric.isAvailable ? metric.value : "—";
  const subtitle = metric.isAvailable ? metric.subtitle : metric.missingReason;

  return (
    <div className="bg-surface-1 border border-border rounded-default px-3 py-2.5">
      <div className="font-mono text-xs uppercase tracking-wider text-text-dim truncate">{metric.label}</div>
      <div className={`font-mono text-base font-bold leading-tight mt-1 ${getValueColor(metric)}`}>{displayValue}</div>
      <div className="font-mono text-xs text-text-dim mt-0.5 truncate" title={subtitle}>{subtitle}</div>
      <MetricExplanation metric={metric} />
    </div>
  );
}

export default function Cards(props: CardsProps) {
  const previousMonth = usePreviousMonthSummary(props.selectedMonth, props.config, props.cacheRevision);
  const metrics = buildMetrics(props, previousMonth);
  const heroMetricIds = pickHeroMetricIds(metrics);
  const secondaryMetricIds = SECONDARY_METRIC_ORDER.filter((metricId) => !heroMetricIds.includes(metricId));

  return (
    <div className="flex flex-col gap-3 mb-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {heroMetricIds.map((metricId) => <HeroMetricCard key={metricId} metric={metrics[metricId]} />)}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {secondaryMetricIds.map((metricId) => <SecondaryMetricCard key={metricId} metric={metrics[metricId]} />)}
      </div>
    </div>
  );
}
