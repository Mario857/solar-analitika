"use client";

import { DailyEnergyData, DerivedMonthlyData, MonthSelection } from "@/lib/types";
import { formatCroatianNumber, formatCsvNumber } from "@/lib/croatianNumberFormat";
import CollapsibleDetails from "@/components/CollapsibleDetails";

interface DataTableProps {
  dailyData: Record<string, DailyEnergyData>;
  derived: DerivedMonthlyData;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
  selectedMonth: MonthSelection;
}

const LOW_PRODUCTION_THRESHOLD = 0.5;
/* Croatian Excel expects semicolons (the comma is the decimal mark) and needs
   a UTF-8 byte-order mark to show č/š/ž correctly instead of garbled bytes. */
const CSV_SEPARATOR = ";";
const UTF8_BYTE_ORDER_MARK = "﻿";
const CSV_HEADER = [
  "Datum",
  "Proizvodnja (kWh)",
  "Predano u mrežu (kWh)",
  "Preuzeto iz mreže (kWh)",
  "Samopotrošnja (kWh)",
  "Potrošnja kućanstva (kWh)",
  "Vršna snaga predaje (kW)",
];

export default function DataTable({ dailyData, derived, hasFusionSolar, hasConsumption, selectedMonth }: DataTableProps) {
  function buildCsvText(): string {
    const dataLines = derived.days.map((dayMetrics) => {
      /* Values the app cannot know (no FusionSolar / no import data) stay empty
         rather than exporting a misleading zero */
      const productionCell = hasFusionSolar ? formatCsvNumber(dayMetrics.solarProduction, 2) : "";
      const selfConsumedCell = hasFusionSolar ? formatCsvNumber(dayMetrics.selfConsumed, 2) : "";
      const gridImportCell = hasConsumption ? formatCsvNumber(dayMetrics.consumed, 2) : "";
      const peakPowerKw = dailyData[dayMetrics.date]?.peakGenerationKw ?? 0;
      return [
        dayMetrics.date,
        productionCell,
        formatCsvNumber(dayMetrics.feedIn, 2),
        gridImportCell,
        selfConsumedCell,
        formatCsvNumber(dayMetrics.householdTotal, 2),
        formatCsvNumber(peakPowerKw, 2),
      ].join(CSV_SEPARATOR);
    });
    /* CRLF line endings are what Excel on Windows writes and reads most reliably */
    return UTF8_BYTE_ORDER_MARK + [CSV_HEADER.join(CSV_SEPARATOR), ...dataLines].join("\r\n") + "\r\n";
  }

  function handleExportCsv() {
    const csvBlob = new Blob([buildCsvText()], { type: "text/csv;charset=utf-8" });
    const downloadUrl = URL.createObjectURL(csvBlob);
    const downloadLink = document.createElement("a");
    downloadLink.href = downloadUrl;
    downloadLink.download = `solar-${selectedMonth.year}-${String(selectedMonth.month).padStart(2, "0")}.csv`;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    /* Safari may still be reading the blob right after click(), so release it a moment later */
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  }

  const tableRows = derived.days.map((dayMetrics) => {
    const dayData = dailyData[dayMetrics.date];
    const isDimmed = dayMetrics.solarProduction < LOW_PRODUCTION_THRESHOLD && dayMetrics.feedIn < LOW_PRODUCTION_THRESHOLD;
    const rowClass = isDimmed ? "opacity-40" : "";
    const productionDisplay = hasFusionSolar ? formatCroatianNumber(dayMetrics.solarProduction, 2) : "—";
    const gridImportDisplay = hasConsumption ? formatCroatianNumber(dayMetrics.consumed, 2) : "—";
    const selfConsumptionDisplay = hasFusionSolar ? formatCroatianNumber(dayMetrics.selfConsumed, 2) : "—";
    const peakPowerDisplay = dayData ? formatCroatianNumber(dayData.peakGenerationKw, 2) : "—";

    return (
      <tr key={dayMetrics.date} className={rowClass}>
        <td>{dayMetrics.date}</td>
        <td className="text-right text-orange font-semibold">{productionDisplay}</td>
        <td className="text-right text-amber font-semibold">{formatCroatianNumber(dayMetrics.feedIn, 2)}</td>
        <td className="text-right text-blue font-semibold">{gridImportDisplay}</td>
        <td className="text-right text-cyan font-semibold">{selfConsumptionDisplay}</td>
        <td className="text-right">{formatCroatianNumber(dayMetrics.householdTotal, 2)}</td>
        <td className="text-right">{peakPowerDisplay}</td>
      </tr>
    );
  });

  return (
    <div className="bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-1">Dnevni podaci</h3>
          <p className="text-sm text-text">Svi dani mjeseca u jednoj datoteci za Excel.</p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="font-mono text-xs font-bold min-h-10 px-4 py-2 rounded-sm border border-amber bg-amber text-background cursor-pointer transition-all duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-amber focus-visible:outline-offset-2"
        >
          Izvezi CSV
        </button>
      </div>

      <CollapsibleDetails summaryLabel={`Tablica po danima (${derived.days.length})`}>
        <div className="max-h-[500px] overflow-y-auto overflow-x-auto scrollbar-hide">
          <table>
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col" className="text-right">Proizvodnja kWh</th>
                <th scope="col" className="text-right">Predano kWh</th>
                <th scope="col" className="text-right">Preuzeto kWh</th>
                <th scope="col" className="text-right">Samopotrošnja kWh</th>
                <th scope="col" className="text-right">Kućanstvo kWh</th>
                <th scope="col" className="text-right">Vršna predaja kW</th>
              </tr>
            </thead>
            <tbody>{tableRows}</tbody>
          </table>
        </div>
      </CollapsibleDetails>
    </div>
  );
}
