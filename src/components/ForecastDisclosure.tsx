"use client";

import { useState, SyntheticEvent } from "react";
import { MonthForecast } from "@/lib/types";
import { formatEurRounded, formatKwhRounded } from "@/lib/formatHr";
import ProductionForecast from "@/components/ProductionForecast";

interface ForecastDisclosureProps {
  forecast: MonthForecast;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
  /** Month-to-date savings, shown next to the projection; null without bill data */
  savingsSoFarEur: number | null;
  /** False for a past month whose last days are still missing from HEP */
  isMonthInProgress: boolean;
}

function describeProjection(props: ForecastDisclosureProps): string {
  const { forecast, hasFusionSolar, hasConsumption, savingsSoFarEur, isMonthInProgress } = props;
  const hasBillProjection = hasConsumption && savingsSoFarEur !== null;
  const projectedAmount = (() => {
    if (hasBillProjection) return `~${formatEurRounded(forecast.projectedSavingsEur)} uštede`;
    if (hasFusionSolar) return `~${formatKwhRounded(forecast.projectedProductionKwh)} proizvodnje`;
    return `~${formatKwhRounded(forecast.projectedFeedInKwh)} predanih u mrežu`;
  })();
  const lead = isMonthInProgress
    ? `Na putu za ${projectedAmount} ovaj mjesec`
    : `Procjena za cijeli mjesec: ${projectedAmount}`;
  const soFar = hasBillProjection && savingsSoFarEur !== null
    ? ` · do sada ${formatEurRounded(savingsSoFarEur)}`
    : "";
  const basis = forecast.isWeatherAdjusted
    ? "prognoza uz vremensku prognozu"
    : `prognoza na temelju ${forecast.analyzedDays} dana`;
  return `${lead}${soFar} · ${basis}`;
}

/**
 * One line of forecast under the headline; the full panel (cards + chart) sits behind
 * the disclosure so the home screen answers the question first and explains on demand.
 */
export default function ForecastDisclosure(props: ForecastDisclosureProps) {
  const [isOpen, setIsOpen] = useState(false);

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    setIsOpen(event.currentTarget.open);
  }

  /* The chart is mounted only while open — Chart.js cannot size itself inside a closed <details> */
  const detailedPanel = isOpen
    ? <div className="mt-3"><ProductionForecast forecast={props.forecast} hasFusionSolar={props.hasFusionSolar} /></div>
    : null;

  return (
    <details className="mb-3" onToggle={handleToggle}>
      <summary className="cursor-pointer select-none font-mono text-xs text-text-dim leading-relaxed">
        <span className="text-text">{describeProjection(props)}</span>
        <span className="ml-2 underline decoration-dotted">detalji prognoze</span>
      </summary>
      {detailedPanel}
    </details>
  );
}
