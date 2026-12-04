"use client";

import { BillingModel } from "@/lib/types";
import { parseBillingModel } from "@/lib/config";

interface BillingModelChoiceProps {
  /** Unique prefix so the Settings form and the setup wizard never share radio names or ids */
  idPrefix: string;
  billingModel: BillingModel;
  onBillingModelChange: (billingModel: BillingModel) => void;
}

interface BillingModelOption {
  billingModel: BillingModel;
  title: string;
  description: string;
}

/* Users know when their plant was connected, not what the model is called, so the
   connection date leads and the official term follows in brackets. */
const BILLING_MODEL_OPTIONS: BillingModelOption[] = [
  {
    billingModel: "netMetering",
    title: "Priključeni prije 1.1.2026. (neto mjerenje)",
    description: "Predana energija poništava preuzetu 1:1 unutar mjeseca, uključujući mrežarinu; plaća se samo razlika, a višak se otkupljuje.",
  },
  {
    billingModel: "netBilling",
    title: "Priključeni od 1.1.2026. (neto obračun)",
    description: "Mrežarina i naknade plaćaju se na svu preuzetu energiju, a sva predana energija otkupljuje se po nižoj cijeni i umanjuje trošak.",
  },
];

const OPTION_BASE_CLASSES = "flex items-start gap-3 min-h-10 p-3 border rounded-sm cursor-pointer transition-colors duration-150";
const OPTION_SELECTED_CLASSES = "border-amber bg-surface-2";
const OPTION_UNSELECTED_CLASSES = "border-border hover:border-border-accent";

/**
 * Plain-language choice between the two household billing models. Shared by
 * Settings and the setup wizard so both always offer the same wording.
 */
export default function BillingModelChoice({ idPrefix, billingModel, onBillingModelChange }: BillingModelChoiceProps) {
  const optionElements = BILLING_MODEL_OPTIONS.map((option) => {
    const isSelected = option.billingModel === billingModel;
    const stateClasses = isSelected ? OPTION_SELECTED_CLASSES : OPTION_UNSELECTED_CLASSES;
    const optionId = `${idPrefix}-${option.billingModel}`;
    const descriptionId = `${optionId}-description`;
    return (
      <label key={option.billingModel} htmlFor={optionId} className={`${OPTION_BASE_CLASSES} ${stateClasses}`}>
        <input
          id={optionId}
          type="radio"
          className="size-4 mt-0.5 shrink-0"
          name={`${idPrefix}-billing-model`}
          value={option.billingModel}
          checked={isSelected}
          onChange={(event) => onBillingModelChange(parseBillingModel(event.target.value))}
          aria-describedby={descriptionId}
        />
        <span className="flex flex-col gap-1">
          <span className="font-mono text-sm text-text">{option.title}</span>
          <span id={descriptionId} className="font-mono text-xs text-text-dim leading-normal">{option.description}</span>
        </span>
      </label>
    );
  });

  return (
    <fieldset className="border-0 p-0 m-0 min-w-0">
      <legend className="font-mono text-xs font-medium uppercase tracking-wider text-text-dim mb-2 p-0">
        Kada je elektrana priključena na mrežu?
      </legend>
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">{optionElements}</div>
      <p className="font-mono text-xs text-text-dim leading-normal mt-2">
        Razlika: kod neto mjerenja isplati se svaki predani kWh jednako kao potrošeni, a kod neto obračuna najviše vrijedi energija koju potrošite sami. Ako niste sigurni, provjerite ugovor o opskrbi ili račun.
      </p>
    </fieldset>
  );
}
