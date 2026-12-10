"use client";

import { KeyboardEvent, useState } from "react";
import { Line } from "react-chartjs-2";
import { CHART_OPTIONS } from "@/components/ChartSetup";
import CollapsibleDetails from "@/components/CollapsibleDetails";
import { formatCroatianNumber } from "@/lib/croatianNumberFormat";
import { HourlySample, DerivedMonthlyData } from "@/lib/types";

interface HourlyProfileProps {
  sortedDays: string[];
  hourlyData: Record<string, Record<number, HourlySample>>;
  derived: DerivedMonthlyData;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
}

const HOURS_IN_DAY = 24;
const HEATMAP_START_HOUR = 5;
const HEATMAP_END_HOUR = 20;
const HEATMAP_HOUR_COUNT = HEATMAP_END_HOUR - HEATMAP_START_HOUR + 1;
const HEATMAP_BRIGHTNESS_MULTIPLIER = 1.2;
const MIN_HEATMAP_OPACITY = 0.03;
const HEATMAP_VISIBILITY_THRESHOLD = 0.01;

/** Arrow keys → [day offset, hour offset] for moving the selected heatmap cell */
const HEATMAP_KEY_OFFSETS: Record<string, { dayOffset: number; hourOffset: number }> = {
  ArrowRight: { dayOffset: 1, hourOffset: 0 },
  ArrowLeft: { dayOffset: -1, hourOffset: 0 },
  ArrowDown: { dayOffset: 0, hourOffset: 1 },
  ArrowUp: { dayOffset: 0, hourOffset: -1 },
};

interface HeatmapCellPosition {
  dayIndex: number;
  hour: number;
}

/** "2026-06-14" → "14. 6." — the Croatian short date */
function formatShortDate(dateKey: string): string {
  return `${Number(dateKey.slice(8, 10))}. ${Number(dateKey.slice(5, 7))}.`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

export default function HourlyProfile({ sortedDays, hourlyData, derived, hasFusionSolar, hasConsumption }: HourlyProfileProps) {
  const [selectedCell, setSelectedCell] = useState<HeatmapCellPosition | null>(null);

  /** Mean feed-in power for one hour of one day; the meter reports 15-min kW readings */
  function getAveragePowerKw(dateKey: string, hour: number): number {
    const sample = hourlyData[dateKey]?.[hour];
    return sample && sample.sampleCount > 0 ? sample.generation / sample.sampleCount : 0;
  }

  let maxAveragePower = 0;
  for (const dateKey of sortedDays) {
    for (let hour = 0; hour < HOURS_IN_DAY; hour++) {
      const sample = hourlyData[dateKey]?.[hour];
      const averagePower = sample && sample.sampleCount > 0 ? sample.generation / sample.sampleCount : 0;
      if (averagePower > maxAveragePower) maxAveragePower = averagePower;
    }
  }
  if (!maxAveragePower) maxAveragePower = 1;

  const averageGeneration = Array(HOURS_IN_DAY).fill(0);
  const averageConsumption = Array(HOURS_IN_DAY).fill(0);
  const dayCount = sortedDays.length || 1;

  for (const dateKey of sortedDays) {
    for (let hour = 0; hour < HOURS_IN_DAY; hour++) {
      const sample = hourlyData[dateKey]?.[hour];
      if (sample && sample.sampleCount > 0) {
        averageGeneration[hour] += sample.generation / sample.sampleCount;
        averageConsumption[hour] += sample.consumption / sample.sampleCount;
      }
    }
  }
  for (let hour = 0; hour < HOURS_IN_DAY; hour++) {
    averageGeneration[hour] /= dayCount;
    averageConsumption[hour] /= dayCount;
  }

  const profileChartData = {
    labels: Array.from({ length: HOURS_IN_DAY }, (_, i) => `${String(i).padStart(2, "0")}h`),
    datasets: [
      {
        label: "Prosj. proizvodnja kW",
        data: averageGeneration.map((value: number) => +value.toFixed(3)),
        borderColor: "#f0a420",
        backgroundColor: "#f0a42020",
        fill: true,
        tension: 0.3,
        pointRadius: 2,
      },
      ...(hasConsumption
        ? [
            {
              label: "Prosj. potrošnja kW",
              data: averageConsumption.map((value: number) => +value.toFixed(3)),
              borderColor: "#3090d8",
              backgroundColor: "#3090d820",
              fill: true,
              tension: 0.3,
              pointRadius: 2,
            },
          ]
        : []),
    ],
  };

  let cumulativeFeedIn = 0;
  let cumulativeConsumed = 0;
  let cumulativeSolarProduction = 0;
  const cumulativeFeedInSeries: number[] = [];
  const cumulativeConsumedSeries: number[] = [];
  const cumulativeSolarSeries: number[] = [];

  for (const dateKey of sortedDays) {
    const dayMetrics = derived.days.find((entry) => entry.date === dateKey);
    cumulativeFeedIn += dayMetrics?.feedIn || 0;
    cumulativeFeedInSeries.push(+cumulativeFeedIn.toFixed(1));
    cumulativeConsumed += dayMetrics?.consumed || 0;
    cumulativeConsumedSeries.push(+cumulativeConsumed.toFixed(1));
    if (hasFusionSolar) {
      cumulativeSolarProduction += dayMetrics?.solarProduction || 0;
      cumulativeSolarSeries.push(+cumulativeSolarProduction.toFixed(1));
    }
  }

  const cumulativeChartData = {
    labels: sortedDays.map((day) => day.slice(5)),
    datasets: [
      ...(hasFusionSolar
        ? [
            {
              label: "Kum. proizvodnja",
              data: cumulativeSolarSeries,
              borderColor: "#e07830",
              tension: 0.2,
              pointRadius: 1,
            },
          ]
        : []),
      {
        label: "Kum. predano",
        data: cumulativeFeedInSeries,
        borderColor: "#f0a420",
        backgroundColor: "#f0a42015",
        fill: true,
        tension: 0.2,
        pointRadius: 1,
      },
      ...(hasConsumption
        ? [
            {
              label: "Kum. preuzeto",
              data: cumulativeConsumedSeries,
              borderColor: "#3090d8",
              backgroundColor: "#3090d815",
              fill: true,
              tension: 0.2,
              pointRadius: 1,
            },
          ]
        : []),
    ],
  };

  const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
  const sectionHeading = "font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-3";
  const axisLabel = "font-mono text-xs text-text-dim flex items-center justify-center whitespace-nowrap";

  /* Lead sentence: the hour the panels typically push the most power to the grid,
     and the strongest day (by production when FusionSolar is connected, else by feed-in). */
  const peakHour = averageGeneration.indexOf(Math.max(...averageGeneration));
  const peakHourPowerKw = averageGeneration[peakHour] ?? 0;
  /* Without FusionSolar gross production is unknown, so days are ranked by feed-in instead */
  function getDayEnergyKwh(dayMetrics: DerivedMonthlyData["days"][number]): number {
    return hasFusionSolar ? dayMetrics.solarProduction : dayMetrics.feedIn;
  }
  const bestDay = [...derived.days].sort((first, second) => getDayEnergyKwh(second) - getDayEnergyKwh(first))[0];
  const bestDayEnergyKwh = bestDay ? getDayEnergyKwh(bestDay) : 0;
  const bestDayEnergyLabel = hasFusionSolar ? "proizvedenih" : "predanih u mrežu";
  const bestDaySentence = bestDay && bestDayEnergyKwh > 0
    ? ` Najbolji dan bio je ${formatShortDate(bestDay.date)} s ${formatCroatianNumber(bestDayEnergyKwh, 1)} kWh ${bestDayEnergyLabel}.`
    : "";
  const leadSentence = peakHourPowerKw > HEATMAP_VISIBILITY_THRESHOLD
    ? `Najviše struje u mrežu predajete oko ${peakHour} h (u prosjeku ${formatCroatianNumber(peakHourPowerKw, 1)} kW).${bestDaySentence}`
    : "Ovaj mjesec nema zabilježene predaje struje u mrežu.";

  function describeCell(dateKey: string, hour: number): string {
    return `${formatShortDate(dateKey)} u ${hour} h: ${formatCroatianNumber(getAveragePowerKw(dateKey, hour), 2)} kW`;
  }

  /* One tab stop for the whole grid, arrows move inside it: ~500 individually
     focusable cells would trap keyboard users in the heatmap. */
  function handleHeatmapKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const offsets = HEATMAP_KEY_OFFSETS[event.key];
    if (!offsets || sortedDays.length === 0) return;
    event.preventDefault();
    const currentCell = selectedCell ?? { dayIndex: 0, hour: HEATMAP_START_HOUR };
    setSelectedCell({
      dayIndex: clamp(currentCell.dayIndex + offsets.dayOffset, 0, sortedDays.length - 1),
      hour: clamp(currentCell.hour + offsets.hourOffset, HEATMAP_START_HOUR, HEATMAP_END_HOUR),
    });
  }

  function handleHeatmapFocus() {
    if (!selectedCell && sortedDays.length > 0) setSelectedCell({ dayIndex: 0, hour: HEATMAP_START_HOUR });
  }

  const selectedDateKey = selectedCell ? sortedDays[selectedCell.dayIndex] : undefined;
  const readoutText = selectedCell && selectedDateKey
    ? describeCell(selectedDateKey, selectedCell.hour)
    : "Prijeđite mišem ili dodirnite polje za vrijednost; na tipkovnici koristite strelice.";

  /* Columns are laid out for the whole calendar month, not just the days that have
     data: early in a month a handful of 1fr columns would otherwise stretch into
     giant squares and push the readout far below the fold. */
  const firstDateKey = sortedDays[0];
  const daysInMonth = firstDateKey
    ? new Date(Number(firstDateKey.slice(0, 4)), Number(firstDateKey.slice(5, 7)), 0).getDate()
    : sortedDays.length;
  const heatmapColumnCount = Math.max(daysInMonth, sortedDays.length);

  /* Empty cells for the days without data yet, so every grid row stays the same length */
  const emptyDayCount = heatmapColumnCount - sortedDays.length;
  function renderEmptyDayCells(rowKey: string) {
    return Array.from({ length: emptyDayCount }, (_, emptyIndex) => (
      <div key={`empty-${rowKey}-${emptyIndex}`} aria-hidden="true" />
    ));
  }

  const dayHeaderCells = sortedDays.map((day) => (
    <div key={day} className={axisLabel}>{day.slice(8)}</div>
  ));

  const heatmapRows = Array.from({ length: HEATMAP_HOUR_COUNT }, (_, hourIndex) => {
    const hour = hourIndex + HEATMAP_START_HOUR;
    const rowCells = sortedDays.map((dateKey, dayIndex) => {
      const averagePower = getAveragePowerKw(dateKey, hour);
      const normalizedOpacity = Math.min((averagePower / maxAveragePower) * HEATMAP_BRIGHTNESS_MULTIPLIER, 1);
      const cellOpacity = averagePower > HEATMAP_VISIBILITY_THRESHOLD ? normalizedOpacity.toFixed(2) : String(MIN_HEATMAP_OPACITY);
      const isSelected = selectedCell !== null && selectedCell.dayIndex === dayIndex && selectedCell.hour === hour;
      const selectionOutline = isSelected ? "2px solid var(--color-text-bright)" : "none";
      const cellDescription = describeCell(dateKey, hour);
      return (
        <div
          key={`${dateKey}-${hour}`}
          role="img"
          aria-label={cellDescription}
          title={cellDescription}
          className="heatmap-cell"
          style={{ background: `rgba(240,164,32,${cellOpacity})`, outline: selectionOutline }}
          onMouseEnter={() => setSelectedCell({ dayIndex, hour })}
          onClick={() => setSelectedCell({ dayIndex, hour })}
        />
      );
    });
    return [
      <div key={`label-${hour}`} className={axisLabel}>{String(hour).padStart(2, "0")}</div>,
      ...rowCells,
      ...renderEmptyDayCells(String(hour)),
    ];
  });

  return (
    <>
      <div className={sectionBox}>
        <h3 className={sectionHeading}>Kada paneli predaju struju u mrežu</h3>
        <p className="text-base sm:text-lg font-semibold leading-snug text-text-bright mb-4">{leadSentence}</p>
        <div className="overflow-x-auto scrollbar-hide">
          <div
            role="group"
            tabIndex={0}
            aria-label="Toplinska karta: prosječna snaga predaje u mrežu po satu (retci) i danu (stupci). Strelicama birate polje."
            className="grid gap-[2px] min-w-fit p-0.5 focus-visible:outline-2 focus-visible:outline-amber focus-visible:outline-offset-2"
            style={{ gridTemplateColumns: `30px repeat(${heatmapColumnCount}, 1fr)` }}
            onKeyDown={handleHeatmapKeyDown}
            onFocus={handleHeatmapFocus}
          >
            <div className={axisLabel} />
            {dayHeaderCells}
            {renderEmptyDayCells("header")}
            {heatmapRows}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 mt-3">
          <p className="font-mono text-xs text-text" aria-live="polite">{readoutText}</p>
          <div className="flex items-center gap-2 font-mono text-xs text-text-dim" aria-hidden="true">
            <span>0 kW</span>
            <span
              className="inline-block h-2.5 w-24 rounded-sm"
              style={{ background: "linear-gradient(to right, rgba(240,164,32,0.03), rgba(240,164,32,1))" }}
            />
            <span>{formatCroatianNumber(maxAveragePower, 1)} kW</span>
          </div>
        </div>

        <CollapsibleDetails summaryLabel="Prosječni dan i kumulativ mjeseca">
          <h4 className="font-mono text-xs uppercase tracking-wider text-text-dim mb-3">Prosječni dnevni profil</h4>
          <div role="img" aria-label="Grafikon: Prosječni dnevni profil" className="relative w-full min-h-[220px] sm:min-h-[260px] mb-5">
            <Line data={profileChartData} options={CHART_OPTIONS} />
          </div>
          <h4 className="font-mono text-xs uppercase tracking-wider text-text-dim mb-3">Kumulativno kroz mjesec</h4>
          <div role="img" aria-label="Grafikon: Kumulativna energija kroz mjesec" className="relative w-full min-h-[220px] sm:min-h-[260px]">
            <Line data={cumulativeChartData} options={CHART_OPTIONS} />
          </div>
        </CollapsibleDetails>
      </div>
    </>
  );
}
