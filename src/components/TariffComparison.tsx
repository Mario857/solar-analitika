"use client";

import { Bar } from "react-chartjs-2";
import { TariffComparison as TariffComparisonResult, TariffPrices } from "@/lib/types";
import { formatCroatianNumber } from "@/lib/croatianNumberFormat";
import { CHART_OPTIONS } from "@/components/ChartSetup";
import CollapsibleDetails from "@/components/CollapsibleDetails";
import ShareButton from "@/components/ShareButton";

interface TariffComparisonProps {
  comparison: TariffComparisonResult;
  activeTariffModel: TariffPrices["tariffModel"];
}

type TariffModel = TariffPrices["tariffModel"];

interface ComparisonRow {
  label: string;
  singleTariffEur: number;
  dualTariffEur: number;
  /** Totals are set apart so the eye lands on them first */
  isEmphasized: boolean;
}

/** A monthly difference this small is within the noise of one month's usage — not worth switching for */
const PRACTICALLY_EQUAL_EUR = 1;

/** HEP's commercial names for the two household models, in nominative and genitive */
const MODEL_NAME: Record<TariffModel, string> = { single: "Plavi (JT)", dual: "Bijeli (VT/NT)" };
const MODEL_NAME_GENITIVE: Record<TariffModel, string> = { single: "Plavog (JT)", dual: "Bijelog (VT/NT)" };

const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
const gridRow = "grid grid-cols-[1fr_auto_auto] gap-x-4 sm:gap-x-8 py-1.5 font-mono text-xs sm:text-sm border-b border-border last:border-b-0";
const amountCell = "text-right min-w-20";

function formatEur(amountEur: number): string {
  return `${formatCroatianNumber(amountEur, 2)} €`;
}

export default function TariffComparison({ comparison, activeTariffModel }: TariffComparisonProps) {
  const { singleTariffBill, dualTariffBill, cheaperWithSolar } = comparison;

  const otherTariffModel: TariffModel = activeTariffModel === "single" ? "dual" : "single";
  const differenceEur = Math.abs(comparison.savingsDifference);
  const differenceText = formatCroatianNumber(differenceEur, 2);
  const isPracticallyEqual = differenceEur < PRACTICALLY_EQUAL_EUR;
  const isCurrentCheaper = cheaperWithSolar === activeTariffModel;

  const verdictText = (() => {
    if (isPracticallyEqual) {
      return `${MODEL_NAME.single} i ${MODEL_NAME.dual} za vašu su potrošnju praktički jednaki (razlika ${differenceText} €/mj).`;
    }
    if (isCurrentCheaper) {
      return `Vaš model, ${MODEL_NAME[activeTariffModel]}, povoljniji je za ${differenceText} €/mj od ${MODEL_NAME_GENITIVE[otherTariffModel]}.`;
    }
    return `${MODEL_NAME[otherTariffModel]} bio bi ${differenceText} €/mj jeftiniji od vašeg ${MODEL_NAME_GENITIVE[activeTariffModel]}.`;
  })();
  const shouldConsiderSwitching = !isPracticallyEqual && !isCurrentCheaper;
  const verdictColorClass = shouldConsiderSwitching ? "text-amber" : "text-text-bright";

  const comparisonRows: ComparisonRow[] = [
    { label: "Energija", singleTariffEur: singleTariffBill.energyCost, dualTariffEur: dualTariffBill.energyCost, isEmphasized: false },
    { label: "Mreža", singleTariffEur: singleTariffBill.networkCost, dualTariffEur: dualTariffBill.networkCost, isEmphasized: false },
    {
      /* Solidarna naknada and the OIE renewable surcharge are both small per-kWh levies */
      label: "Solidarna + OIE",
      singleTariffEur: singleTariffBill.solidarityCost + singleTariffBill.renewableEnergyCost,
      dualTariffEur: dualTariffBill.solidarityCost + dualTariffBill.renewableEnergyCost,
      isEmphasized: false,
    },
    { label: "Fiksno", singleTariffEur: singleTariffBill.fixedCosts, dualTariffEur: dualTariffBill.fixedCosts, isEmphasized: false },
    { label: "Ukupno s PDV-om", singleTariffEur: singleTariffBill.total, dualTariffEur: dualTariffBill.total, isEmphasized: false },
    { label: "Otkup viška", singleTariffEur: -singleTariffBill.surplusCreditEur, dualTariffEur: -dualTariffBill.surplusCreditEur, isEmphasized: false },
    { label: "Stvarni trošak", singleTariffEur: singleTariffBill.effectiveCostEur, dualTariffEur: dualTariffBill.effectiveCostEur, isEmphasized: true },
    { label: "Račun bez solara", singleTariffEur: comparison.singleTariffBillWithoutSolar, dualTariffEur: comparison.dualTariffBillWithoutSolar, isEmphasized: false },
    { label: "Ušteda solara", singleTariffEur: comparison.singleTariffSolarSavings, dualTariffEur: comparison.dualTariffSolarSavings, isEmphasized: false },
  ];

  const comparisonRowElements = comparisonRows.map((row) => {
    const emphasisClass = row.isEmphasized ? "font-bold text-amber" : "text-text";
    return (
      <div key={row.label} role="row" className={gridRow}>
        <span role="rowheader" className="text-text-dim">{row.label}</span>
        <span role="cell" className={`${amountCell} ${emphasisClass}`}>{formatEur(row.singleTariffEur)}</span>
        <span role="cell" className={`${amountCell} ${emphasisClass}`}>{formatEur(row.dualTariffEur)}</span>
      </div>
    );
  });

  const chartData = {
    labels: ["Energija", "Mreža", "Solidarna", "OIE", "Fiksno", "PDV", "UKUPNO"],
    datasets: [
      {
        label: "Plavi JT",
        data: [
          singleTariffBill.energyCost,
          singleTariffBill.networkCost,
          singleTariffBill.solidarityCost,
          singleTariffBill.renewableEnergyCost,
          singleTariffBill.fixedCosts,
          singleTariffBill.vatAmount,
          singleTariffBill.total,
        ],
        backgroundColor: "#3b82f6",
        borderRadius: 2,
      },
      {
        label: "Bijeli VT/NT",
        data: [
          dualTariffBill.energyCost,
          dualTariffBill.networkCost,
          dualTariffBill.solidarityCost,
          dualTariffBill.renewableEnergyCost,
          dualTariffBill.fixedCosts,
          dualTariffBill.vatAmount,
          dualTariffBill.total,
        ],
        backgroundColor: "#f0a420",
        borderRadius: 2,
      },
    ],
  };

  return (
    <div id="share-tariff-compare" className={sectionBox}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim">Isplati li se drugi tarifni model?</h3>
        <ShareButton targetId="share-tariff-compare" fileName="solar-usporedba-tarifa" />
      </div>

      <p className={`text-base sm:text-lg font-semibold leading-snug ${verdictColorClass}`}>{verdictText}</p>

      <CollapsibleDetails summaryLabel="Detalji usporedbe">
        <div role="table" aria-label="Usporedba stavki računa po tarifnom modelu" className="mb-5">
          <div role="row" className={`${gridRow} text-text-dim uppercase tracking-wider`}>
            <span role="columnheader">Stavka</span>
            <span role="columnheader" className={amountCell}>Plavi JT</span>
            <span role="columnheader" className={amountCell}>Bijeli VT/NT</span>
          </div>
          {comparisonRowElements}
        </div>

        <div role="img" aria-label="Grafikon: usporedba stavki računa za Plavi i Bijeli model" className="h-[250px] sm:h-[300px]">
          <Bar data={chartData} options={CHART_OPTIONS} />
        </div>

        <p className="font-mono text-xs text-text-dim mt-4 leading-normal">
          Oba modela računaju se s cijenama iz Postavki i potrošnjom odabranog mjeseca.
        </p>
      </CollapsibleDetails>
    </div>
  );
}
