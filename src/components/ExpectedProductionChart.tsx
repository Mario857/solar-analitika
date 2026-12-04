"use client";

import { BarController, Chart as ChartJS, ChartData, ChartOptions, LineController, TooltipItem } from "chart.js";
import { Chart } from "react-chartjs-2";
import { CHART_OPTIONS } from "@/components/ChartSetup";
import { REFERENCE_PERFORMANCE_RATIO } from "@/lib/calculations";
import { ExpectedProductionAnalysis, ExpectedProductionClassification } from "@/lib/types";

/* The generic <Chart> component does not register controllers the way <Bar> and
   <Line> do, and this chart mixes both. Registering twice is harmless. */
ChartJS.register(BarController, LineController);

interface ExpectedProductionChartProps {
  analysis: ExpectedProductionAnalysis;
}

interface ClassificationStyle {
  label: string;
  /** Hex colour — canvas cannot read CSS variables */
  color: string;
}

const CLASSIFICATION_STYLES: Record<ExpectedProductionClassification, ClassificationStyle> = {
  inLineWithWeather: { label: "u skladu s vremenom", color: "#f0a420" },
  belowExpected: { label: "ispod očekivanog", color: "#ea5a5a" },
  cloudy: { label: "oblačno", color: "#8496aa" },
};

const CLASSIFICATION_ORDER: ExpectedProductionClassification[] = ["inLineWithWeather", "belowExpected", "cloudy"];

const EXPECTED_LINE_COLOR = "#3090d8";

const REFERENCE_PERFORMANCE_RATIO_LABEL = `${(REFERENCE_PERFORMANCE_RATIO * 100).toFixed(0)} % (tipična učinkovitost zdravog sustava)`;

const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";

/** "3." style day-of-month label, without the leading zero */
function formatDayOfMonth(date: string): string {
  return `${parseInt(date.slice(8, 10))}.`;
}

export default function ExpectedProductionChart({ analysis }: ExpectedProductionChartProps) {
  const chartData: ChartData<"bar" | "line", number[], string> = {
    labels: analysis.days.map((day) => day.date.slice(8)),
    datasets: [
      {
        type: "line",
        label: "Očekivano prema vremenu (kWh)",
        data: analysis.days.map((day) => +day.expectedKwh.toFixed(2)),
        borderColor: EXPECTED_LINE_COLOR,
        backgroundColor: EXPECTED_LINE_COLOR,
        borderWidth: 2,
        pointRadius: 2,
        tension: 0.2,
        fill: false,
      },
      {
        type: "bar",
        label: "Stvarno (kWh)",
        data: analysis.days.map((day) => +day.actualKwh.toFixed(2)),
        backgroundColor: analysis.days.map((day) => `${CLASSIFICATION_STYLES[day.classification].color}90`),
        borderColor: analysis.days.map((day) => CLASSIFICATION_STYLES[day.classification].color),
        borderWidth: 1,
        borderRadius: 3,
      },
    ],
  };

  const chartOptions: ChartOptions<"bar" | "line"> = {
    ...CHART_OPTIONS,
    plugins: {
      /* Bars are coloured per day, so the built-in legend (one swatch per
         dataset) would mislabel them — the legend is written out below instead. */
      legend: { display: false },
      tooltip: {
        callbacks: {
          afterBody: (tooltipItems: TooltipItem<"bar" | "line">[]) => {
            const hoveredDay = analysis.days[tooltipItems[0]?.dataIndex ?? -1];
            if (!hoveredDay) return "";
            return `${hoveredDay.irradianceKwhPerSquareMeter.toFixed(1)} kWh/m² — ${CLASSIFICATION_STYLES[hoveredDay.classification].label}`;
          },
        },
      },
    },
    scales: {
      ...CHART_OPTIONS.scales,
      y: {
        ...CHART_OPTIONS.scales.y,
        beginAtZero: true,
        title: { display: true, text: "kWh", color: "#8496aa", font: { size: 12 } },
      },
    },
  };

  const belowExpectedDays = analysis.days.filter((day) => day.classification === "belowExpected");
  const belowExpectedNote = belowExpectedDays.length > 0
    ? (
      <p className="font-mono text-xs text-red leading-normal mt-1">
        Dani ispod očekivanog unatoč suncu: {belowExpectedDays.map((day) => formatDayOfMonth(day.date)).join(", ")} — provjerite je li tih dana bilo snijega, sjene ili prekida rada invertera.
      </p>
    )
    : null;

  const legendItems = CLASSIFICATION_ORDER.map((classification) => (
    <span key={classification} className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block w-3 h-3 rounded-sm" style={{ background: CLASSIFICATION_STYLES[classification].color }} />
      {CLASSIFICATION_STYLES[classification].label}
    </span>
  ));

  return (
    <div className={sectionBox}>
      <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-3">Stvarno naspram očekivanog</h3>
      <p className="text-sm sm:text-base text-text-bright leading-snug">
        Proizvodnja je u ovom mjesecu <b className="text-amber">{analysis.actualVsExpectedPercent.toFixed(0)} %</b> očekivane prema vremenu.
      </p>
      {belowExpectedNote}
      <div
        role="img"
        aria-label={`Grafikon: stvarna proizvodnja po danu naspram očekivane prema vremenu, ukupno ${analysis.actualVsExpectedPercent.toFixed(0)} % očekivane`}
        className="relative w-full h-[220px] sm:h-[260px] mt-4"
      >
        <Chart type="bar" data={chartData} options={chartOptions} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 font-mono text-xs text-text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block w-3 h-0.5" style={{ background: EXPECTED_LINE_COLOR }} />
          očekivano
        </span>
        {legendItems}
      </div>
      <p className="font-mono text-xs text-text-dim leading-normal mt-3">
        Očekivano = instalirana snaga × osunčanost u ravnini panela (Open-Meteo) × {REFERENCE_PERFORMANCE_RATIO_LABEL}.
        Uspoređuje se {analysis.days.length} dana s podacima ({analysis.totalActualKwh.toFixed(0)} od {analysis.totalExpectedKwh.toFixed(0)} kWh).
        Model ne poznaje sjenu okolnih objekata ni snijeg na panelima.
      </p>
    </div>
  );
}
