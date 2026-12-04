"use client";

import { useState, useMemo } from "react";
import { Bar, Line } from "react-chartjs-2";
import { BatteryConfig, BatterySimulationResult, DerivedMonthlyData, HourlySample, MonthSelection, TariffPrices } from "@/lib/types";
import { simulateBattery, BATTERY_PRESETS } from "@/lib/calculations";
import { formatCroatianNumber } from "@/lib/croatianNumberFormat";
import { CHART_OPTIONS } from "@/components/ChartSetup";
import CollapsibleDetails from "@/components/CollapsibleDetails";
import ShareButton from "@/components/ShareButton";

interface BatterySimulatorProps {
  sortedDays: string[];
  hourlyData: Record<string, Record<number, HourlySample>>;
  derived: DerivedMonthlyData;
  tariff: TariffPrices;
  selectedMonth: MonthSelection;
}

/** Below this the bill change is noise from rounding and round-trip losses, not a real saving */
const MEANINGFUL_SAVINGS_EUR = 0.5;
/** Typical warranty/lifetime of a home battery — a longer payback never pays off */
const EXPECTED_BATTERY_LIFETIME_YEARS = 15;
/** simulateBattery reports 99+ years when the battery never pays for itself */
const PAYBACK_NEVER_YEARS = 99;

const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
const cardBox = "bg-surface-2 border border-border rounded-sm p-3 sm:p-4 text-center";
const cardLabel = "font-mono text-xs text-text-dim uppercase tracking-wider";
const cardValue = "font-mono text-sm sm:text-base font-bold mt-1";
const cardNote = "font-mono text-xs text-text-dim mt-1";
const detailRow = "flex justify-between py-1.5 font-mono text-xs sm:text-sm border-b border-border last:border-b-0";

/** "+12,40" / "−1,98" / "0,00" — the sign matters because a battery can also raise the bill */
function formatSignedEur(amountEur: number): string {
  const roundedAmount = Math.round(amountEur * 100) / 100;
  if (roundedAmount === 0) return formatCroatianNumber(0, 2);
  const sign = roundedAmount > 0 ? "+" : "";
  return `${sign}${formatCroatianNumber(roundedAmount, 2)}`;
}

export default function BatterySimulator({ sortedDays, hourlyData, derived, tariff, selectedMonth }: BatterySimulatorProps) {
  const [selectedPresetIndex, setSelectedPresetIndex] = useState(1);
  const [customCapacity, setCustomCapacity] = useState<number | null>(null);

  const batteryConfig: BatteryConfig = useMemo(() => {
    if (customCapacity !== null) {
      return { capacityKwh: customCapacity, maxChargeRateKw: customCapacity / 2, maxDischargeRateKw: customCapacity / 2, roundTripEfficiency: 0.9 };
    }
    return BATTERY_PRESETS[selectedPresetIndex].config;
  }, [customCapacity, selectedPresetIndex]);

  const simulation: BatterySimulationResult = useMemo(
    () => simulateBattery(sortedDays, hourlyData, derived, tariff, batteryConfig, selectedMonth),
    [sortedDays, hourlyData, derived, tariff, batteryConfig, selectedMonth]
  );

  const hourLabels = Array.from({ length: 24 }, (_, hourIndex) => `${String(hourIndex).padStart(2, "0")}:00`);

  const profileChartData = {
    labels: hourLabels,
    datasets: [
      {
        label: "Proizvodnja (kWh)",
        data: simulation.averageHourlyProfile.map((hourState) => hourState.generationKwh),
        backgroundColor: "#f0a420",
        borderRadius: 2,
        order: 3,
      },
      {
        label: "Potrošnja (kWh)",
        data: simulation.averageHourlyProfile.map((hourState) => -hourState.consumptionKwh),
        backgroundColor: "#e05252",
        borderRadius: 2,
        order: 3,
      },
      {
        label: "Punjenje bat. (kWh)",
        data: simulation.averageHourlyProfile.map((hourState) => hourState.chargedKwh > 0.001 ? -hourState.chargedKwh : null),
        backgroundColor: "#3b82f6",
        borderRadius: 2,
        order: 2,
      },
      {
        label: "Pražnjenje bat. (kWh)",
        data: simulation.averageHourlyProfile.map((hourState) => hourState.dischargedKwh > 0.001 ? hourState.dischargedKwh : null),
        backgroundColor: "#22d3ee",
        borderRadius: 2,
        order: 2,
      },
    ],
  };

  const socChartData = {
    labels: hourLabels,
    datasets: [
      {
        label: "Stanje napunjenosti (kWh)",
        data: simulation.averageHourlyProfile.map((hourState) => hourState.stateOfChargeKwh),
        backgroundColor: "#3b82f680",
        borderColor: "#3b82f6",
        borderWidth: 2,
        fill: true,
        tension: 0.3,
        pointRadius: 0,
      },
    ],
  };

  const socChartOptions = {
    ...CHART_OPTIONS,
    scales: {
      ...CHART_OPTIONS.scales,
      y: {
        ...CHART_OPTIONS.scales?.y,
        min: 0,
        max: batteryConfig.capacityKwh,
        title: { display: true, text: "kWh", color: "#8496aa", font: { size: 12 } },
      },
    },
  };

  const capacityText = String(batteryConfig.capacityKwh).replace(".", ",");
  const batteryCostEur = batteryConfig.capacityKwh * 500;
  const monthlySavingsEur = simulation.monthlySavingsEur;
  const doesBatteryReduceBill = monthlySavingsEur > MEANINGFUL_SAVINGS_EUR;
  const hasFinitePayback = doesBatteryReduceBill && simulation.paybackYears < PAYBACK_NEVER_YEARS;
  const paybackText = `${formatCroatianNumber(simulation.paybackYears, 1)} god.`;

  /* The verdict is derived from the simulated bill difference, not from an assumed
     billing model: under full netting it comes out ≤ 0, under other models it may not. */
  const verdictText = (() => {
    if (!doesBatteryReduceBill) {
      return `Prema vašem modelu obračuna baterija od ${capacityText} kWh ne bi smanjila vaš račun (ušteda ${formatSignedEur(monthlySavingsEur)} €/mj).`;
    }
    const savingsSentence = `Baterija od ${capacityText} kWh smanjila bi vaš račun za oko ${formatCroatianNumber(monthlySavingsEur, 2)} €/mj`;
    if (!hasFinitePayback) return `${savingsSentence}.`;
    if (simulation.paybackYears > EXPECTED_BATTERY_LIFETIME_YEARS) {
      return `${savingsSentence}, ali bi se isplatila tek za oko ${paybackText} — dulje od očekivanog vijeka baterije (~${EXPECTED_BATTERY_LIFETIME_YEARS} god.).`;
    }
    return `${savingsSentence} i isplatila bi se za oko ${paybackText}.`;
  })();
  const verdictColorClass = doesBatteryReduceBill ? "text-green" : "text-text-bright";

  const savingsValueColorClass = (() => {
    if (monthlySavingsEur > MEANINGFUL_SAVINGS_EUR) return "text-green";
    if (monthlySavingsEur < -MEANINGFUL_SAVINGS_EUR) return "text-red";
    return "text-text-dim";
  })();

  const paybackCardText = hasFinitePayback ? paybackText : "nema povrata";
  const paybackColorClass = hasFinitePayback && simulation.paybackYears <= EXPECTED_BATTERY_LIFETIME_YEARS ? "text-amber" : "text-text-dim";

  /* Self-consumption/self-sufficiency need gross panel production, which only
     FusionSolar provides — show "—" rather than a number derived from feed-in. */
  const selfConsumptionWithBattery = simulation.selfConsumptionWithBatteryPercent;
  const selfConsumptionWithoutBattery = simulation.selfConsumptionWithoutBatteryPercent;
  const hasSelfConsumptionData = selfConsumptionWithBattery !== null && selfConsumptionWithoutBattery !== null;
  const selfConsumptionText = hasSelfConsumptionData ? `${formatCroatianNumber(selfConsumptionWithBattery, 0)} %` : "—";
  const selfConsumptionNote = hasSelfConsumptionData
    ? `bez baterije ${formatCroatianNumber(selfConsumptionWithoutBattery, 0)} %`
    : "potreban FusionSolar";

  const selfSufficiency = simulation.selfSufficiencyWithBatteryPercent;
  const selfSufficiencyText = selfSufficiency !== null ? `${formatCroatianNumber(selfSufficiency, 0)} %` : "—";

  const presetButtons = BATTERY_PRESETS.map((preset, index) => {
    const isActive = customCapacity === null && selectedPresetIndex === index;
    const activeClass = isActive
      ? "bg-amber text-background border-amber font-bold"
      : "bg-surface-2 text-text-dim border-border hover:border-border-accent hover:text-text";
    return (
      <button
        key={preset.label}
        type="button"
        aria-pressed={isActive}
        onClick={() => { setSelectedPresetIndex(index); setCustomCapacity(null); }}
        className={`font-mono text-xs min-h-10 px-3 py-1.5 rounded-sm border transition-all duration-150 cursor-pointer ${activeClass}`}
      >
        {preset.label}
      </button>
    );
  });

  const detailRows: { label: string; value: string }[] = [
    { label: "Trošak bez baterije", value: `${formatCroatianNumber(simulation.billWithoutBatteryEur, 2)} €` },
    { label: "Trošak s baterijom", value: `${formatCroatianNumber(simulation.billWithBatteryEur, 2)} €` },
    { label: "Procjena godišnje uštede", value: `${formatSignedEur(simulation.estimatedAnnualSavingsEur)} €` },
    { label: "Samodostatnost s baterijom", value: selfSufficiencyText },
    { label: "Pohranjeno u bateriju", value: `${formatCroatianNumber(simulation.totalEnergyStoredKwh, 1)} kWh` },
    { label: "Ispražnjeno iz baterije", value: `${formatCroatianNumber(simulation.totalEnergyDischargedKwh, 1)} kWh` },
    { label: "Gubici baterije", value: `${formatCroatianNumber(simulation.totalBatteryLossKwh, 1)} kWh` },
    { label: "Izvoz u mrežu s baterijom", value: `${formatCroatianNumber(simulation.totalGridExportWithBatteryKwh, 1)} kWh` },
  ];

  return (
    <div id="share-battery" className={sectionBox}>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim">Što ako dodam bateriju?</h3>
        <ShareButton targetId="share-battery" fileName="solar-baterija" />
      </div>

      <p className={`text-base sm:text-lg font-semibold leading-snug mb-5 ${verdictColorClass}`} aria-live="polite">
        {verdictText}
      </p>

      {/* Battery size selector */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {presetButtons}
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            placeholder="Vlastito"
            aria-label="Vlastiti kapacitet baterije (kWh)"
            className="font-mono text-xs bg-surface-2 border border-border rounded-sm min-h-10 px-2.5 py-1.5 w-28 text-text placeholder:text-text-dim focus:border-amber focus:outline-none"
            value={customCapacity ?? ""}
            onChange={(event) => {
              const enteredCapacity = parseFloat(event.target.value);
              setCustomCapacity(enteredCapacity > 0 ? enteredCapacity : null);
            }}
          />
          <span className="font-mono text-xs text-text-dim">kWh</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className={cardBox}>
          <div className={cardLabel}>Ušteda / mj.</div>
          <div className={`${cardValue} ${savingsValueColorClass}`}>{formatSignedEur(monthlySavingsEur)} €</div>
        </div>
        <div className={cardBox}>
          <div className={cardLabel}>Povrat ulaganja</div>
          <div className={`${cardValue} ${paybackColorClass}`}>{paybackCardText}</div>
          <div className={cardNote}>uz ~{formatCroatianNumber(batteryCostEur, 0)} €</div>
        </div>
        <div className={cardBox}>
          <div className={cardLabel}>Samopotrošnja</div>
          <div className={`${cardValue} text-cyan`}>{selfConsumptionText}</div>
          <div className={cardNote}>{selfConsumptionNote}</div>
        </div>
        <div className={cardBox}>
          <div className={cardLabel}>Uvoz iz mreže</div>
          <div className={`${cardValue} text-blue`}>{formatCroatianNumber(simulation.totalGridImportWithBatteryKwh, 0)} kWh</div>
          <div className={cardNote}>bez baterije {formatCroatianNumber(simulation.totalGridImportWithoutBatteryKwh, 0)} kWh</div>
        </div>
      </div>

      <CollapsibleDetails summaryLabel="Detalji simulacije baterije">
        <div className="mb-5">
          {detailRows.map((row) => (
            <div key={row.label} className={detailRow}>
              <span className="text-text-dim">{row.label}</span>
              <span className="text-text font-medium">{row.value}</span>
            </div>
          ))}
        </div>

        <h4 className="font-mono text-xs uppercase tracking-wider text-text-dim mb-3">Prosječni dnevni profil s baterijom</h4>
        <div role="img" aria-label="Grafikon: Prosječni dnevni profil s baterijom" className="h-[250px] sm:h-[300px] mb-5">
          <Bar data={profileChartData} options={CHART_OPTIONS} />
        </div>

        <h4 className="font-mono text-xs uppercase tracking-wider text-text-dim mb-3">Prosječno stanje napunjenosti</h4>
        <div role="img" aria-label="Grafikon: Prosječno stanje napunjenosti" className="h-[180px] sm:h-[220px]">
          <Line data={socChartData} options={socChartOptions} />
        </div>

        <p className="font-mono text-xs text-text-dim mt-4 leading-normal">
          Simulacija po satima: višak solarne energije puni bateriju, a manjak je prazni prije uvoza iz mreže
          (učinkovitost {formatCroatianNumber(batteryConfig.roundTripEfficiency * 100, 0)} %). Račun s baterijom i bez nje računa se
          istim modelom obračuna, a cijena baterije procijenjena je na 500 €/kWh.
        </p>
      </CollapsibleDetails>
    </div>
  );
}
