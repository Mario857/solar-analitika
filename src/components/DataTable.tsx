"use client";

import { DailyEnergyData, DerivedMonthlyData } from "@/lib/types";

interface DataTableProps {
  dailyData: Record<string, DailyEnergyData>;
  derived: DerivedMonthlyData;
  hasFusionSolar: boolean;
  hasConsumption: boolean;
}

const LOW_PRODUCTION_THRESHOLD = 0.5;

export default function DataTable({ dailyData, derived, hasFusionSolar, hasConsumption }: DataTableProps) {
  return (
    <div className="bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8">
      <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-4">Dnevni pregled</h3>
      <div className="max-h-[500px] overflow-y-auto overflow-x-auto scrollbar-hide">
        <table>
          <thead>
            <tr>
              <th scope="col">Datum</th>
              <th scope="col" className="text-right">Fusion kWh</th>
              <th scope="col" className="text-right">Pred. kWh</th>
              <th scope="col" className="text-right">Preuz. kWh</th>
              <th scope="col" className="text-right">Samopotr.</th>
              <th scope="col" className="text-right">Kuća kWh</th>
              <th scope="col" className="text-right">Samodost.</th>
              <th scope="col" className="text-right">Vršna proizvodnja</th>
            </tr>
          </thead>
          <tbody>
            {derived.days.map((dayMetrics) => {
              const dayData = dailyData[dayMetrics.date];
              const isDimmed = dayMetrics.solarProduction < LOW_PRODUCTION_THRESHOLD && dayMetrics.feedIn < LOW_PRODUCTION_THRESHOLD;
              const selfConsumptionDisplay = hasFusionSolar
                ? `${dayMetrics.selfConsumed.toFixed(2)} (${dayMetrics.selfConsumptionRate.toFixed(0)}%)`
                : "—";
              const sufficiencyDisplay = hasFusionSolar ? `${dayMetrics.selfSufficiency.toFixed(0)}%` : "—";

              return (
                <tr key={dayMetrics.date} className={isDimmed ? "opacity-40" : ""}>
                  <td>{dayMetrics.date}</td>
                  <td className="text-right text-orange font-semibold">{hasFusionSolar ? dayMetrics.solarProduction.toFixed(2) : "—"}</td>
                  <td className="text-right text-amber font-semibold">{dayMetrics.feedIn.toFixed(2)}</td>
                  <td className="text-right text-blue font-semibold">{hasConsumption ? dayMetrics.consumed.toFixed(2) : "—"}</td>
                  <td className="text-right text-cyan font-semibold">{selfConsumptionDisplay}</td>
                  <td className="text-right">{dayMetrics.householdTotal.toFixed(2)}</td>
                  <td className="text-right text-green font-semibold">{sufficiencyDisplay}</td>
                  <td className="text-right">
                    {dayData.peakGenerationKw.toFixed(2)} @ {dayData.peakGenerationTime || "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
