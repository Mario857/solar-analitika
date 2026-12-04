"use client";

import { YearToDateSummary } from "@/lib/useYearToDateSummary";
import { formatEurRounded, formatKwhRounded, formatPercentRounded } from "@/lib/formatHr";

interface YearToDateStripProps {
  yearToDate: YearToDateSummary;
  /** When given, the whole strip becomes a shortcut to the yearly overview */
  onOpenYearlyOverview?: () => void;
}

interface YearToDateFigure {
  label: string;
  value: string;
  toneClass: string;
  /** Hover text explaining what the figure covers */
  description: string;
}

const MONTHS_PER_YEAR = 12;
const MISSING_VALUE = "—";

function buildFigures(yearToDate: YearToDateSummary): YearToDateFigure[] {
  const hasBillData = yearToDate.monthsWithBillCount > 0;
  const savedValue = hasBillData ? formatEurRounded(yearToDate.savedEur) : MISSING_VALUE;
  const paidValue = hasBillData ? formatEurRounded(yearToDate.paidEur) : MISSING_VALUE;
  /* Without FusionSolar the meter's feed-in is the only solar figure we have */
  const energyFigure: YearToDateFigure = yearToDate.hasProductionData
    ? {
        label: "Proizvedeno",
        value: formatKwhRounded(yearToDate.productionKwh),
        toneClass: "text-orange",
        description: "Zbroj proizvodnje panela u učitanim mjesecima (FusionSolar)",
      }
    : {
        label: "Predano u mrežu",
        value: formatKwhRounded(yearToDate.feedInKwh),
        toneClass: "text-amber",
        description: "Zbroj energije predane u mrežu u učitanim mjesecima (HEP mjerenje)",
      };

  const figures: YearToDateFigure[] = [
    {
      label: "Ušteđeno",
      value: savedValue,
      toneClass: "text-green",
      description: "Zbroj mjesečnih ušteda: račun bez solara − stvarni trošak",
    },
    {
      label: "Plaćeno",
      value: paidValue,
      toneClass: "text-purple",
      description: "Zbroj računa umanjen za isplaćeni otkup viška",
    },
    energyFigure,
    {
      label: "Učitano mjeseci",
      value: `${yearToDate.loadedMonthCount}/${MONTHS_PER_YEAR}`,
      toneClass: "text-text",
      description: "Zbrojevi vrijede samo za učitane mjesece — ostale učitajte u godišnjem pregledu",
    },
  ];
  if (yearToDate.investmentRecoveredPercent !== null) {
    figures.push({
      label: "Vraćeno ulaganja",
      value: formatPercentRounded(yearToDate.investmentRecoveredPercent),
      toneClass: "text-cyan",
      description: "Ovogodišnja ušteda kao udio cijene sustava iz postavki",
    });
  }
  return figures;
}

export default function YearToDateStrip({ yearToDate, onOpenYearlyOverview }: YearToDateStripProps) {
  if (yearToDate.loadedMonthCount === 0) return null;

  const figures = buildFigures(yearToDate);
  const stripClass = "w-full text-left bg-surface-1 border border-border rounded-default px-4 py-3 mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-2";
  const stripContent = (
    <>
      <span className="font-mono text-xs uppercase tracking-widest text-text-dim">{yearToDate.year}. do sada</span>
      {figures.map((figure) => (
        <span key={figure.label} className="font-mono text-xs text-text-dim" title={figure.description}>
          {figure.label} <span className={`text-sm font-bold ${figure.toneClass}`}>{figure.value}</span>
        </span>
      ))}
    </>
  );

  if (!onOpenYearlyOverview) return <div className={stripClass}>{stripContent}</div>;

  return (
    <button
      type="button"
      onClick={onOpenYearlyOverview}
      className={`${stripClass} cursor-pointer hover:border-text-dim transition-colors`}
      aria-label={`Sažetak ${yearToDate.year}. godine — otvori godišnji pregled`}
    >
      {stripContent}
      <span className="font-mono text-xs text-text-dim ml-auto" aria-hidden="true">Godišnji pregled →</span>
    </button>
  );
}
