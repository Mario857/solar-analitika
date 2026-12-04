"use client";

import { useMemo } from "react";
import { Bar } from "react-chartjs-2";
import { CHART_OPTIONS } from "@/components/ChartSetup";
import CollapsibleDetails from "@/components/CollapsibleDetails";
import { simulateBattery } from "@/lib/calculations";
import { formatCroatianNumber } from "@/lib/croatianNumberFormat";
import { BatteryConfig, DerivedMonthlyData, HourlySample, LoadShiftAnalysis, MonthSelection, TariffPrices } from "@/lib/types";

interface LoadShiftInsightsProps {
  analysis: LoadShiftAnalysis;
  hasFusionSolar: boolean;
  sortedDays: string[];
  hourlyData: Record<string, Record<number, HourlySample>>;
  derived: DerivedMonthlyData;
  tariff: TariffPrices;
  selectedMonth: MonthSelection;
}

const HOURS_IN_DAY = 24;
/** Below this the bill change is rounding noise, not a real saving */
const MEANINGFUL_SAVINGS_EUR = 0.5;

/**
 * A lossless, practically unlimited battery moves every surplus kWh to a later
 * hour of need — exactly what perfect load shifting would do. Pricing it with
 * the user's own tariff gives the most that shifting could take off the bill,
 * without assuming which billing model (netting or not) is in force.
 */
const PERFECT_SHIFTING_BATTERY: BatteryConfig = {
  capacityKwh: 1000,
  maxChargeRateKw: 1000,
  maxDischargeRateKw: 1000,
  roundTripEfficiency: 1,
};

const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
const sectionHeading = "font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-3";
const noteText = "font-mono text-xs text-text-dim leading-normal mt-3";
const detailRow = "flex justify-between gap-4 py-1.5 font-mono text-xs sm:text-sm border-b border-border last:border-b-0";

/**
 * [11, 12, 13] → "11–14 h"; [10, 11, 14] → "10–12 i 14–15 h". Hours are slot
 * starts, so each run ends one hour after its last slot. The top hours are
 * ranked by power, not by time, and are not guaranteed to be adjacent — one
 * min–max span would then cover hours that are not actually recommended.
 */
function formatHourRuns(hours: number[]): string {
  const chronologicalHours = [...hours].sort((first, second) => first - second);
  const runs: { startHour: number; endHour: number }[] = [];
  for (const hour of chronologicalHours) {
    const currentRun = runs[runs.length - 1];
    if (currentRun && currentRun.endHour === hour) {
      currentRun.endHour = hour + 1;
    } else {
      runs.push({ startHour: hour, endHour: hour + 1 });
    }
  }
  return `${runs.map((run) => `${run.startHour}–${run.endHour}`).join(" i ")} h`;
}

export default function LoadShiftInsights({ analysis, hasFusionSolar, sortedDays, hourlyData, derived, tariff, selectedMonth }: LoadShiftInsightsProps) {
  const maximumShiftingSavingsEur = useMemo(
    () => simulateBattery(sortedDays, hourlyData, derived, tariff, PERFECT_SHIFTING_BATTERY, selectedMonth).monthlySavingsEur,
    [sortedDays, hourlyData, derived, tariff, selectedMonth]
  );

  if (!hasFusionSolar) {
    return (
      <div className={sectionBox}>
        <h3 className={sectionHeading}>Što ako pomaknem potrošnju?</h3>
        <p className={noteText}>Povežite FusionSolar za analizu pomaka potrošnje.</p>
      </div>
    );
  }

  const hourLabels = Array.from({ length: HOURS_IN_DAY }, (_, hourIndex) => `${String(hourIndex).padStart(2, "0")}h`);

  const overlayChartData = {
    labels: hourLabels,
    datasets: [
      {
        label: "Prosj. proizvodnja (kW)",
        data: analysis.hourlyProfiles.map((profile) => +profile.averageGenerationKw.toFixed(3)),
        backgroundColor: "#f0a42060",
        borderColor: "#f0a420",
        borderWidth: 1.5,
        order: 2,
      },
      {
        label: "Prosj. potrošnja iz mreže (kW)",
        data: analysis.hourlyProfiles.map((profile) => +profile.averageConsumptionKw.toFixed(3)),
        backgroundColor: "#3090d860",
        borderColor: "#3090d8",
        borderWidth: 1.5,
        order: 1,
      },
    ],
  };

  const shiftingChartData = {
    labels: hourLabels,
    datasets: [
      {
        label: "Višak solara — slobodan kapacitet (kW)",
        data: analysis.hourlyProfiles.map((profile) => +profile.excessGenerationKw.toFixed(3)),
        backgroundColor: "#27c96a50",
        borderColor: "#27c96a",
        borderWidth: 1.5,
      },
      {
        label: "Potrošnja iz mreže za vrijeme solara (kW)",
        data: analysis.hourlyProfiles.map((profile) => +profile.shiftableConsumptionKw.toFixed(3)),
        backgroundColor: "#e0404050",
        borderColor: "#e04040",
        borderWidth: 1.5,
      },
    ],
  };

  const hasBestHours = analysis.bestHoursForLoad.length > 0;
  const headlineText = hasBestHours
    ? `Najbolji sati za velike potrošače: ${formatHourRuns(analysis.bestHoursForLoad)}`
    : "Ovaj mjesec nema sati s izraženim viškom solarne energije.";

  const doesShiftingReduceBill = maximumShiftingSavingsEur > MEANINGFUL_SAVINGS_EUR;
  const billEffectText = doesShiftingReduceBill
    ? `Pomakom potrošnje u te sate račun se prema vašem modelu obračuna može smanjiti za najviše oko ${formatCroatianNumber(maximumShiftingSavingsEur, 2)} €/mj.`
    : "Prema vašem modelu obračuna pomak potrošnje ne mijenja račun — povećava samo udio vlastite struje koju trošite.";
  const applianceText = hasBestHours
    ? `Tada u mrežu odlazi najviše viška (u prosjeku ${formatCroatianNumber(analysis.excessSolarExportKwh, 1)} kWh dnevno) — perilicu, sušilicu ili bojler uključite u tom razdoblju. `
    : "";

  const eveningPeakText = analysis.peakGridConsumptionHours.length > 0
    ? formatHourRuns(analysis.peakGridConsumptionHours)
    : "—";

  const detailRows: { label: string; value: string }[] = [
    { label: "Višak solara predan u mrežu", value: `${formatCroatianNumber(analysis.excessSolarExportKwh, 1)} kWh/dan` },
    { label: "Uzeto iz mreže dok paneli rade", value: `${formatCroatianNumber(analysis.gridConsumptionDuringSolarKwh, 1)} kWh/dan` },
    { label: "Potrošnja koju je moguće pomaknuti", value: `${formatCroatianNumber(analysis.shiftableDailyKwh, 1)} kWh/dan` },
    { label: "Sati najveće večernje potrošnje iz mreže", value: eveningPeakText },
  ];

  return (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Što ako pomaknem potrošnju?</h3>
      <p className="text-base sm:text-lg font-semibold leading-snug text-text-bright mb-2">{headlineText}</p>
      <p className="text-sm text-text leading-normal mb-5">{applianceText}{billEffectText}</p>

      <div role="img" aria-label="Grafikon: prosječna proizvodnja i potrošnja iz mreže po satu" className="relative w-full min-h-[220px] sm:min-h-[280px]">
        <Bar data={overlayChartData} options={CHART_OPTIONS} />
      </div>

      <CollapsibleDetails summaryLabel="Detalji pomaka potrošnje">
        <div className="mb-5">
          {detailRows.map((row) => (
            <div key={row.label} className={detailRow}>
              <span className="text-text-dim">{row.label}</span>
              <span className="text-text font-medium text-right">{row.value}</span>
            </div>
          ))}
        </div>
        <h4 className="font-mono text-xs uppercase tracking-wider text-text-dim mb-3">Slobodan višak i potrošnja iz mreže po satu</h4>
        <div role="img" aria-label="Grafikon: višak solarne energije i potrošnja iz mreže tijekom solarnih sati" className="relative w-full min-h-[220px] sm:min-h-[280px]">
          <Bar data={shiftingChartData} options={CHART_OPTIONS} />
        </div>
      </CollapsibleDetails>
    </div>
  );
}
