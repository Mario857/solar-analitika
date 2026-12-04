"use client";

interface EfficiencySetupPromptProps {
  /** False while tilt/azimuth are missing; true when they are set but irradiance has not arrived */
  hasPanelOrientation: boolean;
  /** Month production per installed kWp — needs no irradiance, so it is always honest */
  specificYieldKwhPerKwp: number | null;
  onOpenSettings: () => void;
}

/**
 * Shown instead of the efficiency verdict when it cannot be computed honestly.
 * Without panel tilt and azimuth the only available irradiance is horizontal,
 * and a Performance Ratio against that misjudges tilted roofs by season.
 */
export default function EfficiencySetupPrompt({ hasPanelOrientation, specificYieldKwhPerKwp, onOpenSettings }: EfficiencySetupPromptProps) {
  const promptContent = hasPanelOrientation
    ? (
      <p className="font-mono text-xs text-text-dim leading-normal">
        Podaci o osunčanosti u ravnini panela za ovaj mjesec još nisu dostupni, pa ocjena učinkovitosti nije prikazana.
      </p>
    )
    : (
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-mono text-xs text-text leading-normal">
          Unesite nagib i orijentaciju panela u Postavkama za ocjenu učinkovitosti
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="font-mono text-xs text-amber border border-amber/30 rounded-sm px-4 py-2 min-h-10 hover:bg-amber/10 transition-colors cursor-pointer"
        >
          Otvori Postavke
        </button>
      </div>
    );

  const specificYieldNote = specificYieldKwhPerKwp !== null
    ? (
      <p className="font-mono text-xs text-text-dim leading-normal mt-2">
        Specifični prinos ovog mjeseca: <b className="text-cyan">{specificYieldKwhPerKwp.toFixed(1)} kWh/kWp</b>
      </p>
    )
    : null;

  return (
    <div className="bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6">
      <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-3">Učinkovitost sustava</h3>
      {promptContent}
      {specificYieldNote}
    </div>
  );
}
