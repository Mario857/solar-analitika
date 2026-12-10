import {
  BillBreakdown,
  Config,
  DerivedMonthlyData,
  LoadShiftAnalysis,
  MonthSummary,
  TariffComparison,
  TariffPrices,
} from "@/lib/types";

/** Everything the assistant needs to answer questions about the user's solar data */
export interface AiContextData {
  config: Config;
  /** Selected month key "YYYY-MM" */
  monthKey: string;
  derived: DerivedMonthlyData | null;
  bill: BillBreakdown | null;
  billWithoutSolar: number | null;
  tariff: TariffPrices;
  loadShift: LoadShiftAnalysis | null;
  /** Single vs dual tariff bills for the selected month, when consumption data exists */
  tariffComparison: TariffComparison | null;
  /** Summaries of all months available in the local cache */
  monthSummaries: MonthSummary[];
  hasFusionSolar: boolean;
  hasConsumption: boolean;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function buildTariffSection(tariff: TariffPrices): string {
  const isSingleTariff = tariff.tariffModel === "single";
  const energyPrices = isSingleTariff
    ? `energy price (JT): ${tariff.energyPriceSingleTariff} EUR/kWh; distribution: ${tariff.distributionSingleTariff} EUR/kWh; transmission: ${tariff.transmissionSingleTariff} EUR/kWh`
    : `energy price VT: ${tariff.energyPriceHighTariff} EUR/kWh, NT: ${tariff.energyPriceLowTariff} EUR/kWh; distribution VT: ${tariff.distributionHighTariff}, NT: ${tariff.distributionLowTariff} EUR/kWh; transmission VT: ${tariff.transmissionHighTariff}, NT: ${tariff.transmissionLowTariff} EUR/kWh`;

  const billingModelLabel = tariff.billingModel === "netBilling" ? "net billing (neto obracun)" : "net metering (neto mjerenje)";

  return [
    `Tariff model: ${isSingleTariff ? "single (jednotarifni, JT)" : "dual (dvotarifni, VT/NT)"}`,
    `Billing model: ${billingModelLabel}; buy-back price of delivered energy: ${round(tariff.surplusPriceFactor * 100, 1)} % of the energy price, no VAT`,
    energyPrices,
    `supply fee: ${tariff.supplyFee} EUR/month; metering fee: ${tariff.meteringFee} EUR/month`,
    `solidarity surcharge: ${tariff.solidarityRate} EUR/kWh (discount active: ${tariff.solidarityDiscount}); OIE renewable surcharge: ${tariff.renewableEnergyRate} EUR/kWh; VAT: ${tariff.vatRate * 100}%`,
  ].join("\n");
}

function buildDailyTableSection(derived: DerivedMonthlyData): string {
  const header = "date,feedInKwh,consumedFromGridKwh,solarProductionKwh,selfConsumedKwh";
  const rows = derived.days.map((day) =>
    [
      day.date,
      round(day.feedIn),
      round(day.consumed),
      round(day.solarProduction),
      round(day.selfConsumed),
    ].join(",")
  );
  return [header, ...rows].join("\n");
}

function buildMonthTotalsSection(derived: DerivedMonthlyData): string {
  return [
    `total feed-in to grid: ${round(derived.totalFeedIn)} kWh`,
    `total consumed from grid: ${round(derived.totalConsumed)} kWh`,
    `total solar production: ${round(derived.totalSolarProduction)} kWh`,
    `total self-consumed solar: ${round(derived.totalSelfConsumed)} kWh`,
    `total household consumption (grid + self-consumed): ${round(derived.totalHousehold)} kWh`,
    `self-consumption rate: ${round(derived.selfConsumptionRate, 1)} %`,
    `self-sufficiency: ${round(derived.selfSufficiency, 1)} %`,
  ].join("\n");
}

function buildBillSection(bill: BillBreakdown, billWithoutSolar: number | null): string {
  /* The kWh fields mean different things per billing model, so the model is told which one applies */
  const billingModelLine =
    bill.billingModel === "netBilling"
      ? "billing model: NET BILLING (neto obracun, connected from 1 Jan 2026) - all per-kWh items are charged on total grid import with no netting; all delivered energy is bought by the supplier at a fraction of the energy price"
      : "billing model: NET METERING (neto mjerenje, connected before 1 Jan 2026) - monthly feed-in offsets grid import kWh-for-kWh on every per-kWh item incl. network fees; only the surplus is bought by the supplier";
  const lines = [
    billingModelLine,
    `energy cost: ${round(bill.energyCost)} EUR`,
    `network cost (distribution + transmission): ${round(bill.networkCost)} EUR`,
    `solidarity surcharge: ${round(bill.solidarityCost)} EUR`,
    `OIE renewable surcharge: ${round(bill.renewableEnergyCost)} EUR`,
    `fixed costs (supply + metering): ${round(bill.fixedCosts)} EUR`,
    `subtotal: ${round(bill.subtotal)} EUR; VAT: ${round(bill.vatAmount)} EUR; invoice total: ${round(bill.total)} EUR`,
    `billed energy (net of feed-in under net metering, total import under net billing): ${round(bill.netBilledKwh)} kWh (consumed ${round(bill.totalConsumedKwh)} kWh, feed-in ${round(bill.totalFeedInKwh)} kWh)`,
    /* Under dual tariff each band nets separately, so the net is not consumed - feed-in */
    `billed by tariff band: VT ${round(bill.netHighTariffKwh)} kWh, NT ${round(bill.netLowTariffKwh)} kWh`,
    `delivered energy bought by the supplier (otkup; surplus only under net metering, all feed-in under net billing): ${round(bill.surplusKwh)} kWh = ${round(bill.surplusCreditEur)} EUR credit`,
    `effective monthly cost (invoice minus that credit): ${round(bill.effectiveCostEur)} EUR`,
  ];
  if (billWithoutSolar !== null) {
    lines.push(`estimated bill WITHOUT solar: ${round(billWithoutSolar)} EUR`);
    lines.push(`estimated savings from solar this month: ${round(billWithoutSolar - bill.effectiveCostEur)} EUR`);
  }
  return lines.join("\n");
}

function buildLoadShiftSection(loadShift: LoadShiftAnalysis): string {
  const header = "hour,avgGenerationKw,avgConsumptionKw,shiftableConsumptionKw,excessGenerationKw";
  const rows = loadShift.hourlyProfiles.map((profile) =>
    [
      profile.hour,
      round(profile.averageGenerationKw, 3),
      round(profile.averageConsumptionKw, 3),
      round(profile.shiftableConsumptionKw, 3),
      round(profile.excessGenerationKw, 3),
    ].join(",")
  );
  return [
    `avg grid consumption during solar hours: ${round(loadShift.gridConsumptionDuringSolarKwh)} kWh/day`,
    `avg excess solar exported: ${round(loadShift.excessSolarExportKwh)} kWh/day`,
    `estimated shiftable consumption: ${round(loadShift.shiftableDailyKwh)} kWh/day`,
    `best hours to run heavy appliances: ${loadShift.bestHoursForLoad.join(", ")}`,
    "Average hourly profile (CSV):",
    header,
    ...rows,
  ].join("\n");
}

function buildMonthSummariesSection(summaries: MonthSummary[]): string {
  const header =
    "month,feedInKwh,consumedKwh,productionKwh,selfConsumedKwh,householdKwh,selfConsumptionPct,selfSufficiencyPct,billEur,billWithoutSolarEur,savingsEur";
  const rows = summaries.map((summary) =>
    [
      summary.monthKey,
      round(summary.totalFeedInKwh),
      round(summary.totalConsumedKwh),
      round(summary.totalSolarProductionKwh),
      round(summary.totalSelfConsumedKwh),
      round(summary.totalHouseholdKwh),
      round(summary.selfConsumptionRatePercent, 1),
      round(summary.selfSufficiencyPercent, 1),
      round(summary.billTotalEur),
      round(summary.billWithoutSolarEur),
      round(summary.savingsEur),
    ].join(",")
  );
  return [header, ...rows].join("\n");
}

function buildTariffComparisonSection(comparison: TariffComparison): string {
  return [
    `single tariff (Plavi, JT): invoice ${round(comparison.singleTariffBill.total)} EUR, effective cost after buy-back credit ${round(comparison.singleTariffBill.effectiveCostEur)} EUR, without solar ${round(comparison.singleTariffBillWithoutSolar)} EUR`,
    `dual tariff (Bijeli, VT/NT): invoice ${round(comparison.dualTariffBill.total)} EUR, effective cost after buy-back credit ${round(comparison.dualTariffBill.effectiveCostEur)} EUR, without solar ${round(comparison.dualTariffBillWithoutSolar)} EUR`,
    `cheaper with solar this month: ${comparison.cheaperWithSolar === "single" ? "single (Plavi)" : "dual (Bijeli)"} by ${round(comparison.savingsDifference)} EUR`,
    "This is one month only; the tariff model can be changed at most once every 12 months, so a recommendation needs the whole year.",
  ].join("\n");
}

/**
 * Fed-in vs taken energy for the calendar year of the selected month. The supplier
 * runs this check every January, so the running balance is worth watching.
 */
function buildYearBalanceSection(summaries: MonthSummary[], monthKey: string): string | null {
  const year = monthKey.slice(0, 4);
  const yearSummaries = summaries.filter((summary) => summary.monthKey.startsWith(year));
  if (yearSummaries.length === 0) return null;

  let feedInKwh = 0;
  let consumedKwh = 0;
  for (const summary of yearSummaries) {
    feedInKwh += summary.totalFeedInKwh;
    consumedKwh += summary.totalConsumedKwh;
  }
  const loadedMonths = yearSummaries.map((summary) => summary.monthKey.slice(5)).join(", ");
  return [
    `loaded months of ${year}: ${loadedMonths} (${yearSummaries.length} of 12 — the balance is incomplete if months are missing)`,
    `delivered to grid: ${round(feedInKwh)} kWh; taken from grid: ${round(consumedKwh)} kWh; delivered minus taken: ${round(feedInKwh - consumedKwh)} kWh`,
  ].join("\n");
}

const BILLING_RULES_SECTION = `## Croatian billing rules to know (HEP Opskrba, household)
- Net metering buy-back: HEP Opskrba's supplier terms (valid from 10 Oct 2025) pay the monthly surplus at 80 % of the energy price of the same tariff band, without network fees, OIE or VAT. It is booked as an overpayment (preplata) that reduces later invoices; it is not an invoice line.
- The amount to pay on the payment slip can be lower than the invoice total because an existing overpayment is deducted. Compare invoice totals, not the payment slip.
- Annual check: by 31 January the supplier compares energy delivered and taken over the previous calendar year and notifies the customer by 28 February if more was delivered than taken. Staying on net metering depends on the conditions of ZOIE article 51, so a year that ends with more delivered than taken is worth flagging to the user. Do not state what the legal consequence is; tell them to check with HEP.
- Price cap threshold: a government decree (NN 101/2026) fixes the household energy price only up to 3,000 kWh per six-month period; above it the energy price is 35 % higher. The app does NOT model this, and how the threshold counts energy for net-metering customers is unconfirmed. Mention it when the user's six-month consumption approaches 3,000 kWh, as a caveat rather than a calculated figure.
- HEP bills whole kWh while the app uses exact meter values, so differences of a few cents per line are rounding, not errors.`;

const INVOICE_CHECK_SECTION = `## When the user attaches an invoice (PDF)
The user wants to know whether the app's calculation matches the invoice and, if not, why.
1. Read the billing period from the invoice. The detailed bill below is for the SELECTED month only. If the invoice is for another month, compare what you can against that month's row in the summaries and tell the user to select that month and attach the invoice again for a line-by-line check.
2. Compare, in this order: energy taken, energy delivered and billed kWh; every unit price on the invoice against the active tariff prices below; fixed fees; VAT base, VAT and invoice total.
3. For every difference give both numbers and the EUR effect. When a unit price differs, name the settings field to change, using its Croatian label under Postavke > "Napredno - cijene, otkup, naknade i povijest cijena": "Cijena energije (JT)", "Cijena energije VT", "Cijena energije NT", "Opskrbna naknada", "Distribucija (JT)", "Distribucija VT", "Distribucija NT", "Prijenos (JT)", "Prijenos VT", "Prijenos NT", "Naknada za mjernu uslugu", "Solidarna naknada", "OIE naknada", "PDV stopa", "Otkupna cijena predane energije (% cijene energije)". If the price changed from a certain date, suggest adding a price period there instead of overwriting, so earlier months keep the old price.
4. If kWh differ by more than rounding, say so plainly: that points at meter data (a missing day, or a different billing period) rather than at prices.
5. Finish with one line: what the app's total would be after the suggested changes, if you can compute it.
Never repeat personal data from the invoice (name, address, OIB, customer or account numbers) in your answer.`;

/**
 * Build the system prompt that gives the model the user's full solar dataset.
 * Data is serialized as compact CSV blocks to keep token usage low.
 */
export function buildAiSystemPrompt(context: AiContextData): string {
  const sections: string[] = [
    `You are an expert assistant for a Croatian household solar PV system analytics dashboard ("Solar Analitika").
The household is a Croatian prosumer supplied by HEP (Hrvatska elektroprivreda). Depending on its grid-connection date it is on NET METERING (before 1 Jan 2026: monthly feed-in offsets consumption kWh-for-kWh, surplus is purchased without VAT) or NET BILLING (from 1 Jan 2026: all imported energy is charged in full incl. network fees, all delivered energy is purchased at a fraction of the energy price). The bill section below states which model applies.
Data sources: HEP smart meter readings (feed-in and grid consumption) and Huawei FusionSolar (solar production).
Key terms: VT = high tariff, NT = low tariff, JT = single tariff, OIE = renewable energy surcharge, PDV = VAT.

Rules for answering:
- Answer in the same language the user writes in (default to Croatian).
- You may perform any calculations the user asks for using the data below. Show the key steps of a calculation briefly, then the result.
- Round money to 2 decimals (EUR) and energy to 1-2 decimals (kWh).
- If the question needs data that is not present below (e.g. a month that is not cached, or per-15-minute readings), say so explicitly instead of guessing.
- Use plain text only: no markdown headers or tables. Use simple lists and short paragraphs.`,
    BILLING_RULES_SECTION,
    INVOICE_CHECK_SECTION,
  ];

  sections.push(`## System configuration
installed capacity: ${context.config.installedKwp} kWp
system cost: ${context.config.systemCostEur} EUR
installation date: ${context.config.installationDate || "not set"}
location: lat ${context.config.latitude}, lon ${context.config.longitude}
today's date: ${new Date().toISOString().slice(0, 10)}`);

  sections.push(`## Active tariff prices for ${context.monthKey} (all prices without VAT)
${buildTariffSection(context.tariff)}`);

  const hasSelectedMonthData = context.derived !== null;
  if (hasSelectedMonthData && context.derived) {
    const productionNote = context.hasFusionSolar
      ? ""
      : "\nNote: FusionSolar production data is NOT available for this month — solarProduction and selfConsumed are 0/unknown.";
    const consumptionNote = context.hasConsumption
      ? ""
      : "\nNote: grid consumption data is NOT available for this month.";
    sections.push(`## Selected month ${context.monthKey} — totals${productionNote}${consumptionNote}
${buildMonthTotalsSection(context.derived)}`);
    sections.push(`## Selected month ${context.monthKey} — daily data (CSV)
${buildDailyTableSection(context.derived)}`);
  } else {
    sections.push(`## Selected month ${context.monthKey}
No data loaded for the selected month. Data syncs automatically once the user is signed in (Postavke); tell them that if they ask about it.`);
  }

  if (context.bill) {
    sections.push(`## Calculated bill for ${context.monthKey}
${buildBillSection(context.bill, context.billWithoutSolar)}`);
  }

  if (context.loadShift) {
    sections.push(`## Load shifting analysis for ${context.monthKey}
${buildLoadShiftSection(context.loadShift)}`);
  }

  if (context.tariffComparison) {
    sections.push(`## Single vs dual tariff for ${context.monthKey}
${buildTariffComparisonSection(context.tariffComparison)}`);
  }

  const yearBalanceSection = buildYearBalanceSection(context.monthSummaries, context.monthKey);
  if (yearBalanceSection) {
    sections.push(`## Delivered vs taken in ${context.monthKey.slice(0, 4)} (annual net-metering check)
${yearBalanceSection}`);
  }

  if (context.monthSummaries.length > 0) {
    sections.push(`## All cached months — summaries (CSV)
${buildMonthSummariesSection(context.monthSummaries)}`);
  }

  return sections.join("\n\n");
}
