"use client";

import { TariffPrices } from "@/lib/types";
import DecimalInput from "@/components/DecimalInput";
import { FIELD_GROUP_CLASSES, HELP_TEXT_CLASSES, INPUT_CLASSES, LABEL_CLASSES } from "@/components/SettingsStyles";

/** Keys of TariffPrices that hold a number */
type NumericTariffPricesKey = {
  [Key in keyof TariffPrices]: TariffPrices[Key] extends number ? Key : never;
}[keyof TariffPrices];

/**
 * Keys rendered as plain price/rate inputs. `surplusPriceFactor` is numeric too but
 * is entered as a percentage with its own explanation, so SurplusPriceFactorField
 * handles it instead of the generic grid.
 */
export type NumericTariffKey = Exclude<NumericTariffPricesKey, "surplusPriceFactor">;

interface TariffFieldDescriptor {
  label: string;
  unit: string;
  /** Plain-language explanation — HEP invoice line names are cryptic abbreviations */
  helpText: string;
}

/* Labels mirror the line items on a HEP invoice so users can copy values across. */
const TARIFF_FIELD_DESCRIPTORS: Record<NumericTariffKey, TariffFieldDescriptor> = {
  energyPriceSingleTariff: { label: "Cijena energije (JT)", unit: "€/kWh", helpText: "Jednotarifni model — ista cijena kroz cijeli dan" },
  energyPriceHighTariff: { label: "Cijena energije VT", unit: "€/kWh", helpText: "Viša (dnevna) tarifa" },
  energyPriceLowTariff: { label: "Cijena energije NT", unit: "€/kWh", helpText: "Niža (noćna) tarifa" },
  supplyFee: { label: "Opskrbna naknada", unit: "€/mj", helpText: "Fiksni mjesečni iznos opskrbljivača" },
  distributionSingleTariff: { label: "Distribucija (JT)", unit: "€/kWh", helpText: "Naknada za korištenje distribucijske mreže (HEP ODS)" },
  distributionHighTariff: { label: "Distribucija VT", unit: "€/kWh", helpText: "Naknada za distribucijsku mrežu u višoj tarifi" },
  distributionLowTariff: { label: "Distribucija NT", unit: "€/kWh", helpText: "Naknada za distribucijsku mrežu u nižoj tarifi" },
  transmissionSingleTariff: { label: "Prijenos (JT)", unit: "€/kWh", helpText: "Naknada za korištenje prijenosne mreže (HOPS)" },
  transmissionHighTariff: { label: "Prijenos VT", unit: "€/kWh", helpText: "Naknada za prijenosnu mrežu u višoj tarifi" },
  transmissionLowTariff: { label: "Prijenos NT", unit: "€/kWh", helpText: "Naknada za prijenosnu mrežu u nižoj tarifi" },
  meteringFee: { label: "Naknada za mjernu uslugu", unit: "€/mj", helpText: "Fiksni mjesečni iznos za očitanje brojila" },
  solidarityRate: { label: "Solidarna naknada", unit: "€/kWh", helpText: "Naknada za zaštitu ugroženih kupaca energije" },
  renewableEnergyRate: { label: "OIE naknada", unit: "€/kWh", helpText: "Naknada za poticanje obnovljivih izvora energije" },
  vatRate: { label: "PDV stopa", unit: "udio", helpText: "Porez na dodanu vrijednost, npr. 0.13 = 13 %" },
};

const SINGLE_TARIFF_ENERGY_KEYS: NumericTariffKey[] = ["energyPriceSingleTariff", "supplyFee"];
const DUAL_TARIFF_ENERGY_KEYS: NumericTariffKey[] = ["energyPriceHighTariff", "energyPriceLowTariff", "supplyFee"];
const SINGLE_TARIFF_NETWORK_KEYS: NumericTariffKey[] = [
  "distributionSingleTariff", "transmissionSingleTariff", "meteringFee", "solidarityRate", "renewableEnergyRate", "vatRate",
];
const DUAL_TARIFF_NETWORK_KEYS: NumericTariffKey[] = [
  "distributionHighTariff", "distributionLowTariff", "transmissionHighTariff", "transmissionLowTariff",
  "meteringFee", "solidarityRate", "renewableEnergyRate", "vatRate",
];

/** Narrow a <select> value to a tariff model without a type assertion */
export function parseTariffModel(value: string): TariffPrices["tariffModel"] {
  return value === "dual" ? "dual" : "single";
}

/** Energy price fields relevant to the given tariff model */
export function getEnergyFieldKeys(tariffModel: TariffPrices["tariffModel"]): NumericTariffKey[] {
  return tariffModel === "single" ? SINGLE_TARIFF_ENERGY_KEYS : DUAL_TARIFF_ENERGY_KEYS;
}

/** Network fee and tax fields relevant to the given tariff model */
export function getNetworkFieldKeys(tariffModel: TariffPrices["tariffModel"]): NumericTariffKey[] {
  return tariffModel === "single" ? SINGLE_TARIFF_NETWORK_KEYS : DUAL_TARIFF_NETWORK_KEYS;
}

interface TariffPriceFieldsProps {
  /** Unique prefix so several grids (main config + history periods) never share input ids */
  idPrefix: string;
  prices: TariffPrices;
  fieldKeys: NumericTariffKey[];
  onFieldChange: (key: NumericTariffKey, value: number) => void;
}

export default function TariffPriceFields({ idPrefix, prices, fieldKeys, onFieldChange }: TariffPriceFieldsProps) {
  return (
    <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3">
      {fieldKeys.map((fieldKey) => {
        const descriptor = TARIFF_FIELD_DESCRIPTORS[fieldKey];
        const inputId = `${idPrefix}-${fieldKey}`;
        const helpTextId = `${inputId}-help`;
        return (
          <div key={fieldKey} className={FIELD_GROUP_CLASSES}>
            <label htmlFor={inputId} className={LABEL_CLASSES}>
              {descriptor.label} ({descriptor.unit})
            </label>
            <DecimalInput
              id={inputId}
              className={INPUT_CLASSES}
              value={prices[fieldKey]}
              onValueChange={(value) => onFieldChange(fieldKey, value)}
              describedById={helpTextId}
            />
            <span id={helpTextId} className={HELP_TEXT_CLASSES}>{descriptor.helpText}</span>
          </div>
        );
      })}
    </div>
  );
}
