"use client";

import { useState } from "react";
import { TariffPeriod } from "@/lib/types";
import { DEFAULT_SURPLUS_PRICE_FACTORS, parseBillingModel } from "@/lib/config";
import SurplusPriceFactorField from "@/components/SurplusPriceFactorField";
import TariffPriceFields, { getEnergyFieldKeys, getNetworkFieldKeys, parseTariffModel } from "@/components/TariffPriceFields";
import {
  CHECKBOX_LABEL_CLASSES,
  DANGER_BUTTON_CLASSES,
  FIELD_GROUP_CLASSES,
  INPUT_CLASSES,
  LABEL_CLASSES,
  SECONDARY_BUTTON_CLASSES,
} from "@/components/SettingsStyles";

interface TariffPeriodEditorProps {
  idPrefix: string;
  period: TariffPeriod;
  periodNumber: number;
  onFieldChange: <Key extends keyof TariffPeriod>(key: Key, value: TariffPeriod[Key]) => void;
  onDelete: () => void;
}

export default function TariffPeriodEditor({ idPrefix, period, periodNumber, onFieldChange, onDelete }: TariffPeriodEditorProps) {
  /* Inline two-step delete: a period holds a dozen hand-copied prices, so a
     single misclick must not wipe it. */
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  const periodTitle = period.label || `Period ${periodNumber}`;
  const fieldKeys = [...getEnergyFieldKeys(period.tariffModel), ...getNetworkFieldKeys(period.tariffModel)];

  /* Periods are keyed by index, so this instance will show the next period after
     the delete — clear the confirm state first so it does not carry over. */
  const handleConfirmDelete = () => {
    setIsConfirmingDelete(false);
    onDelete();
  };

  /* Same rule as the main setting: a different model means a different typical buy-back price */
  const handleBillingModelChange = (selectedValue: string) => {
    const billingModel = parseBillingModel(selectedValue);
    onFieldChange("billingModel", billingModel);
    onFieldChange("surplusPriceFactor", DEFAULT_SURPLUS_PRICE_FACTORS[billingModel]);
  };

  const deleteControls = isConfirmingDelete ? (
    <div className="flex gap-3 flex-wrap items-center" role="group" aria-label="Potvrda brisanja perioda">
      <span className="font-mono text-xs text-text">Obrisati „{periodTitle}“?</span>
      <button type="button" className={DANGER_BUTTON_CLASSES} onClick={handleConfirmDelete}>Potvrdi brisanje</button>
      <button type="button" className={SECONDARY_BUTTON_CLASSES} onClick={() => setIsConfirmingDelete(false)}>Odustani</button>
    </div>
  ) : (
    <button type="button" className={DANGER_BUTTON_CLASSES} onClick={() => setIsConfirmingDelete(true)}>Obriši period</button>
  );

  return (
    <details className="mb-3 border border-border rounded-sm">
      <summary className="flex items-center min-h-10 px-3 py-2 cursor-pointer hover:bg-surface-2 font-mono text-xs text-text">
        {periodTitle} — od {period.validFrom}
      </summary>
      <div className="p-3 border-t border-border flex flex-col gap-4">
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3">
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={`${idPrefix}-label`} className={LABEL_CLASSES}>Naziv</label>
            <input id={`${idPrefix}-label`} className={INPUT_CLASSES} type="text" value={period.label} onChange={(event) => onFieldChange("label", event.target.value)} placeholder="npr. HEPI 2024" />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={`${idPrefix}-valid-from`} className={LABEL_CLASSES}>Vrijedi od datuma</label>
            <input id={`${idPrefix}-valid-from`} className={INPUT_CLASSES} type="date" value={period.validFrom} onChange={(event) => onFieldChange("validFrom", event.target.value)} />
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={`${idPrefix}-model`} className={LABEL_CLASSES}>Tarifni model</label>
            <select id={`${idPrefix}-model`} className={INPUT_CLASSES} value={period.tariffModel} onChange={(event) => onFieldChange("tariffModel", parseTariffModel(event.target.value))}>
              <option value="single">Jednotarifni (JT)</option>
              <option value="dual">Dvotarifni (VT/NT)</option>
            </select>
          </div>
          <div className={FIELD_GROUP_CLASSES}>
            <label htmlFor={`${idPrefix}-billing-model`} className={LABEL_CLASSES}>Model obračuna</label>
            <select id={`${idPrefix}-billing-model`} className={INPUT_CLASSES} value={period.billingModel} onChange={(event) => handleBillingModelChange(event.target.value)}>
              <option value="netMetering">Priključeni prije 1.1.2026. (neto mjerenje)</option>
              <option value="netBilling">Priključeni od 1.1.2026. (neto obračun)</option>
            </select>
          </div>
        </div>
        <TariffPriceFields idPrefix={idPrefix} prices={period} fieldKeys={fieldKeys} onFieldChange={onFieldChange} />
        <SurplusPriceFactorField
          idPrefix={idPrefix}
          billingModel={period.billingModel}
          surplusPriceFactor={period.surplusPriceFactor}
          onSurplusPriceFactorChange={(surplusPriceFactor) => onFieldChange("surplusPriceFactor", surplusPriceFactor)}
        />
        <label className={CHECKBOX_LABEL_CLASSES}>
          <input type="checkbox" className="size-4" checked={period.solidarityDiscount} onChange={(event) => onFieldChange("solidarityDiscount", event.target.checked)} />
          Oslobođenje od solidarne naknade
        </label>
        {deleteControls}
      </div>
    </details>
  );
}
