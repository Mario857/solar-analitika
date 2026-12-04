"use client";

import { TariffPrices, BillBreakdown } from "@/lib/types";
import ShareButton from "@/components/ShareButton";

interface BillPanelProps {
  bill: BillBreakdown;
  billWithoutSolar: number;
  tariff: TariffPrices;
}

const SAVINGS_DISPLAY_THRESHOLD = 1;
const PERCENT_PER_UNIT = 100;

/** Wording that differs between neto mjerenje (pre-2026 connections) and neto obračun (from 2026) */
interface BillingModelWording {
  /** Croatian name of the model, shown in the panel title */
  modelName: string;
  /** Tag on the billed-kWh summary box */
  billedKwhTag: string;
  /** Label of the delivered-energy credit row */
  creditLabel: string;
  /** Step-by-step explanation shown under "Kako je izračunato" */
  calculationSteps: string[];
  footnote: string;
}

const BILLING_MODEL_WORDING: Record<BillBreakdown["billingModel"], BillingModelWording> = {
  netMetering: {
    modelName: "neto mjerenje",
    billedKwhTag: "neto",
    creditLabel: "Otkup viška",
    calculationSteps: [
      "Predana energija poništava preuzetu 1:1 unutar mjeseca (kod dvotarifnog modela posebno VT i posebno NT).",
      "Energija, mrežarina (distribucija i prijenos), solidarna i OIE naknada naplaćuju se samo na preostale neto kWh.",
      "Fiksne naknade (opskrbna i mjerna) plaćaju se uvijek, na sve se dodaje PDV.",
      "Višak predane energije opskrbljivač otkupljuje po cijeni energije × otkupni postotak, bez PDV-a.",
    ],
    footnote:
      "Otkup viška opskrbljivač isplaćuje kao preplatu na računu (bez PDV-a) — ne pojavljuje se kao stavka računa. Izračun je provjeren na stvarnom HEP računu za jednotarifni model.",
  },
  netBilling: {
    modelName: "neto obračun",
    billedKwhTag: "sve preuzeto",
    creditLabel: "Predana energija",
    calculationSteps: [
      "Nema prebijanja kWh: energija, mrežarina (distribucija i prijenos), solidarna i OIE naknada naplaćuju se na svu energiju preuzetu iz mreže.",
      "Fiksne naknade (opskrbna i mjerna) plaćaju se uvijek, na sve se dodaje PDV.",
      "Sva predana energija vrednuje se po cijeni energije × otkupni postotak (kod dvotarifnog modela posebno VT i NT) i umanjuje trošak.",
    ],
    footnote:
      "Procjena za neto obračun nije provjerena na stvarnom računu. Otkupna cijena ovisi o vašem ugovoru i može se mijenjati iz mjeseca u mjesec — unesite postotak sa svog računa u Postavke → Napredno. Pretpostavlja se da se vrijednost predane energije obračunava bez PDV-a.",
  },
};

const billRow = "flex justify-between py-1.5 font-mono text-xs sm:text-sm";
const billTotalRow = "flex justify-between py-1.5 font-mono text-xs sm:text-sm border-t border-border-accent mt-1.5 pt-2 font-bold";

export default function BillPanel({ bill, billWithoutSolar, tariff }: BillPanelProps) {
  const isSingleTariff = tariff.tariffModel === "single";
  /* Read from the bill, not the tariff, so the wording always matches the numbers shown */
  const isNetBilling = bill.billingModel === "netBilling";
  const wording = BILLING_MODEL_WORDING[bill.billingModel];
  // Savings compare against effective cost (invoice minus otkup payout), not just the invoice
  const savings = billWithoutSolar - bill.effectiveCostEur;

  let energyCostBreakdown: React.ReactNode;
  let networkCostBreakdown: React.ReactNode;

  if (isSingleTariff) {
    energyCostBreakdown = (
      <div className={billRow}>
        <span className="text-text-dim">{bill.netBilledKwh.toFixed(0)} kWh × {tariff.energyPriceSingleTariff}</span>
        <span className="text-text font-medium">{bill.energyCost.toFixed(2)} €</span>
      </div>
    );
    networkCostBreakdown = (
      <>
        <div className={billRow}>
          <span className="text-text-dim">Dist × {tariff.distributionSingleTariff}</span>
          <span className="text-text font-medium">{(bill.netBilledKwh * tariff.distributionSingleTariff).toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">Prij × {tariff.transmissionSingleTariff}</span>
          <span className="text-text font-medium">{(bill.netBilledKwh * tariff.transmissionSingleTariff).toFixed(2)} €</span>
        </div>
      </>
    );
  } else {
    /* Taken from the bill rather than recomputed, so the panel can never show a
       different net than the one the total was actually charged on */
    const netHighTariff = bill.netHighTariffKwh;
    const netLowTariff = bill.netLowTariffKwh;

    energyCostBreakdown = (
      <>
        <div className={billRow}>
          <span className="text-text-dim">VT {netHighTariff.toFixed(0)} × {tariff.energyPriceHighTariff}</span>
          <span className="text-text font-medium">{(netHighTariff * tariff.energyPriceHighTariff).toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">NT {netLowTariff.toFixed(0)} × {tariff.energyPriceLowTariff}</span>
          <span className="text-text font-medium">{(netLowTariff * tariff.energyPriceLowTariff).toFixed(2)} €</span>
        </div>
      </>
    );
    networkCostBreakdown = (
      <>
        <div className={billRow}>
          <span className="text-text-dim">Dist VT</span>
          <span className="text-text font-medium">{(netHighTariff * tariff.distributionHighTariff).toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">Dist NT</span>
          <span className="text-text font-medium">{(netLowTariff * tariff.distributionLowTariff).toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">Prij VT</span>
          <span className="text-text font-medium">{(netHighTariff * tariff.transmissionHighTariff).toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">Prij NT</span>
          <span className="text-text font-medium">{(netLowTariff * tariff.transmissionLowTariff).toFixed(2)} €</span>
        </div>
      </>
    );
  }

  const billedKwhSummaryText = (() => {
    /* Net billing charges every imported kWh, so there is no subtraction to show */
    if (isNetBilling && isSingleTariff) return "Preuzeto iz mreže =";
    if (isNetBilling) return `Preuzeto VT ${bill.netHighTariffKwh.toFixed(0)} + NT ${bill.netLowTariffKwh.toFixed(0)} =`;
    if (isSingleTariff) return `Preuz. ${bill.totalConsumedKwh.toFixed(0)} − Pred. ${bill.totalFeedInKwh.toFixed(0)} =`;
    /* Dual tariff nets VT and NT separately, so the total net is NOT preuzeto − predano */
    return `Neto VT ${bill.netHighTariffKwh.toFixed(0)} + NT ${bill.netLowTariffKwh.toFixed(0)} =`;
  })();

  const solidarityLabel = bill.solidarityCost > 0 ? "Solidarna" : "Solidarna (popust)";
  const totalSupplyCost = bill.energyCost + bill.solidarityCost + bill.renewableEnergyCost + tariff.supplyFee;
  const totalNetworkCost = bill.networkCost + tariff.meteringFee;

  const savingsRow = savings > SAVINGS_DISPLAY_THRESHOLD ? (
    <div className={billRow}>
      <span className="text-text-dim">Ušteda solara</span>
      <span className="text-green font-medium">~{savings.toFixed(2)} €</span>
    </div>
  ) : null;

  /* The credit never appears as an invoice line: under net metering only the monthly
     surplus is bought, under net billing all delivered energy is. Either way the
     real cost of the month is the invoice total minus this credit. */
  const effectiveCostValueClass = bill.effectiveCostEur <= 0 ? "text-green text-base" : "text-text-bright text-base";
  const surplusPricePercentText = `${(tariff.surplusPriceFactor * PERCENT_PER_UNIT).toFixed(0)} %`;
  const hasDeliveredEnergyCredit = bill.surplusCreditEur > 0;
  /* Under net billing the credit is the whole point of the model, so the rows stay
     visible even at 0 € (e.g. a winter month with no feed-in). */
  const shouldShowCreditRows = hasDeliveredEnergyCredit || isNetBilling;
  const surplusCreditRows = shouldShowCreditRows ? (
    <>
      <div className={billRow}>
        <span className="text-text-dim">
          {wording.creditLabel} ({bill.surplusKwh.toFixed(0)} kWh, {surplusPricePercentText} cijene energije)
        </span>
        <span className="text-green font-medium">−{bill.surplusCreditEur.toFixed(2)} €</span>
      </div>
      <div className={billTotalRow}>
        <span className="text-text-dim">STVARNI TROŠAK</span>
        <span className={effectiveCostValueClass}>{bill.effectiveCostEur.toFixed(2)} €</span>
      </div>
    </>
  ) : null;

  const tariffModelName = isSingleTariff ? "Plavi JT" : "Bijeli VT/NT";
  const calculationStepItems = wording.calculationSteps.map((step) => <li key={step}>{step}</li>);

  return (
    <div className="bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim">Račun — {tariffModelName} — {wording.modelName}</h3>
        <ShareButton targetId="share-bill" fileName="solar-racun" />
      </div>

      <div
        className="flex justify-between py-2 font-mono text-xs sm:text-sm mb-3 border border-border-accent p-2 rounded-sm bg-surface-2"
      >
        <span className="text-text-dim">
          {billedKwhSummaryText} <b>{bill.netBilledKwh.toFixed(0)} kWh</b>
        </span>
        <span className="text-green font-medium">{wording.billedKwhTag}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8">
        <div>
          <h4 className="font-mono text-xs uppercase tracking-wide text-text-dim mb-3 pb-2 border-b border-border">Opskrba</h4>
          {energyCostBreakdown}
          <div className={billRow}>
            <span className="text-text-dim">{solidarityLabel}</span>
            <span className="text-text font-medium">{bill.solidarityCost.toFixed(2)} €</span>
          </div>
          <div className={billRow}>
            <span className="text-text-dim">OIE</span>
            <span className="text-text font-medium">{bill.renewableEnergyCost.toFixed(2)} €</span>
          </div>
          <div className={billRow}>
            <span className="text-text-dim">Opskrbna</span>
            <span className="text-text font-medium">{tariff.supplyFee.toFixed(2)} €</span>
          </div>
          <div className={billTotalRow}>
            <span className="text-text-dim">Σ Opskrba</span>
            <span className="text-amber">{totalSupplyCost.toFixed(2)} €</span>
          </div>
        </div>

        <div>
          <h4 className="font-mono text-xs uppercase tracking-wide text-text-dim mb-3 pb-2 border-b border-border">Mreža</h4>
          {networkCostBreakdown}
          <div className={billRow}>
            <span className="text-text-dim">Mjerna</span>
            <span className="text-text font-medium">{tariff.meteringFee.toFixed(2)} €</span>
          </div>
          <div className={billTotalRow}>
            <span className="text-text-dim">Σ Mreža</span>
            <span className="text-amber">{totalNetworkCost.toFixed(2)} €</span>
          </div>
        </div>
      </div>

      <div className="mt-4 sm:mt-6 border-t border-border pt-4">
        <div className={billRow}>
          <span className="text-text-dim">Osnovica</span>
          <span className="text-text font-medium">{bill.subtotal.toFixed(2)} €</span>
        </div>
        <div className={billRow}>
          <span className="text-text-dim">PDV {(tariff.vatRate * 100).toFixed(0)}%</span>
          <span className="text-text font-medium">{bill.vatAmount.toFixed(2)} €</span>
        </div>
        <div className={billTotalRow}>
          <span className="text-text-dim">UKUPNO</span>
          <span className="text-text-bright text-base">{bill.total.toFixed(2)} €</span>
        </div>
        {surplusCreditRows}
        {savingsRow}
      </div>

      <details className="mt-4 border-t border-border pt-2">
        <summary className="flex items-center min-h-10 font-mono text-xs font-medium uppercase tracking-wider text-text-dim cursor-pointer hover:text-amber">
          Kako je izračunato ({wording.modelName})
        </summary>
        <ol className="list-decimal pl-5 mt-1 flex flex-col gap-1 font-mono text-xs text-text-dim leading-normal">
          {calculationStepItems}
        </ol>
      </details>

      <p className="font-mono text-xs text-text-dim leading-normal mt-3">{wording.footnote}</p>
    </div>
  );
}
