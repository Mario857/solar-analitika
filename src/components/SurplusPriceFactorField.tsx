"use client";

import { BillingModel } from "@/lib/types";
import DecimalInput from "@/components/DecimalInput";
import { FIELD_GROUP_CLASSES, HELP_TEXT_CLASSES, INPUT_CLASSES, LABEL_CLASSES } from "@/components/SettingsStyles";

interface SurplusPriceFactorFieldProps {
  /** Unique prefix so the main config and each history period get their own input id */
  idPrefix: string;
  billingModel: BillingModel;
  /** Fraction of the energy price paid for delivered energy (0.9 = 90 %) */
  surplusPriceFactor: number;
  onSurplusPriceFactorChange: (surplusPriceFactor: number) => void;
}

const PERCENT_PER_UNIT = 100;

/* What "delivered energy" means differs per model, so the hint says which kWh the percentage applies to */
const HELP_TEXT_BY_BILLING_MODEL: Record<BillingModel, string> = {
  netMetering:
    "Prema vašem ugovoru/računu. Postotak cijene energije po kojem opskrbljivač otkupljuje mjesečni višak. 80 % odgovara uvjetima HEP Opskrbe i provjerenom HEP računu.",
  netBilling:
    "Prema vašem ugovoru/računu. Postotak cijene energije po kojem opskrbljivač otkupljuje svu predanu energiju. 90 % je samo početna pretpostavka — otkupna cijena ovisi o ugovoru i može se mijenjati.",
};

/**
 * Buy-back price as a percentage of the energy price. Stored as a fraction because
 * the billing maths multiplies by it, shown as a percentage because that is how
 * contracts and invoices state it.
 */
export default function SurplusPriceFactorField({
  idPrefix,
  billingModel,
  surplusPriceFactor,
  onSurplusPriceFactorChange,
}: SurplusPriceFactorFieldProps) {
  const inputId = `${idPrefix}-surplus-price-percent`;
  const helpTextId = `${inputId}-help`;

  /* A negative buy-back price would turn delivered energy into a cost — treat it as a typo */
  const handlePercentChange = (percent: number) => {
    onSurplusPriceFactorChange(Math.max(percent, 0) / PERCENT_PER_UNIT);
  };

  return (
    <div className={`${FIELD_GROUP_CLASSES} sm:max-w-md`}>
      <label htmlFor={inputId} className={LABEL_CLASSES}>Otkupna cijena predane energije (% cijene energije)</label>
      <DecimalInput
        id={inputId}
        className={INPUT_CLASSES}
        value={surplusPriceFactor * PERCENT_PER_UNIT}
        onValueChange={handlePercentChange}
        describedById={helpTextId}
      />
      <span id={helpTextId} className={HELP_TEXT_CLASSES}>{HELP_TEXT_BY_BILLING_MODEL[billingModel]}</span>
    </div>
  );
}
