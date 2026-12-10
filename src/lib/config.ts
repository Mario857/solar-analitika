import { BillingModel, Config, TariffPeriod, TariffPrices } from "@/lib/types";

/**
 * Default share of the energy price paid for delivered energy, per billing model.
 * - netMetering 0.8: HEP Opskrba buys the monthly surplus at 80 % of the energy price
 *   (Uvjeti opskrbljivača, valid from 10.10.2025). The owner's invoice (5/2026) paid
 *   0.073059 €/kWh, which is 80 % of the 0.091324 purchase price — it was earlier
 *   mistaken for the full energy tariff.
 * - netBilling 0.9: a PLACEHOLDER, not validated against an invoice. For households
 *   connected from 1 Jan 2026 the buy-back price follows a statutory formula (ZOIE,
 *   NN 78/25) and depends on the supplier and on how much is delivered, so the user
 *   must replace it with the figure from their own contract or invoice.
 */
export const DEFAULT_SURPLUS_PRICE_FACTORS: Record<BillingModel, number> = {
  netMetering: 0.8,
  netBilling: 0.9,
};

/** Narrow an untrusted value (a <select>/radio value or stored JSON) to a billing model without a type assertion */
export function parseBillingModel(value: unknown): BillingModel {
  return value === "netBilling" ? "netBilling" : "netMetering";
}

export const DEFAULTS: Config = {
  token: "",
  /* Empty so a new user never analyses someone else's meter by default */
  meter: "",
  tariffModel: "single",
  /* Net metering is the model the billing maths was validated against, and the one
     every household connected before 2026 is on — the safe default for old configs. */
  billingModel: "netMetering",
  surplusPriceFactor: DEFAULT_SURPLUS_PRICE_FACTORS.netMetering,
  fusionSolarCookie: "",
  fusionSolarStation: "",
  fusionSolarSubdomain: "uni004eu5",
  /* Jedinstvena tarifa from HEP Opskrba invoice 11/2026 (HEPI plavi); same figure as
     the HEPI price list. 0.073059 used here before was the buy-back price, not this one. */
  energyPriceSingleTariff: 0.091324,
  energyPriceHighTariff: 0.097189,
  energyPriceLowTariff: 0.047688,
  supplyFee: 0.982,
  distributionSingleTariff: 0.037608,
  /* Bijeli network items per HERA decisions for 2026 (NN 150/2025) */
  distributionHighTariff: 0.044446,
  distributionLowTariff: 0.020514,
  transmissionSingleTariff: 0.014716,
  transmissionHighTariff: 0.021256,
  transmissionLowTariff: 0.008175,
  meteringFee: 1.983,
  solidarityRate: 0.003982,
  solidarityDiscount: true,
  renewableEnergyRate: 0.013239,
  vatRate: 0.13,
  installedKwp: 10.8,
  systemCostEur: 0,
  installationDate: "",
  latitude: 45.815,
  longitude: 15.982,
  tariffHistory: [],
  openRouterApiKey: "",
  openRouterModel: "anthropic/claude-sonnet-4.5",
  /* Unset on purpose: guessing an orientation would produce a confident but
     wrong efficiency verdict, so the app asks instead. */
  panelTiltDegrees: null,
  panelAzimuthDegrees: null,
  isPanelArrayEastWest: false,
};

const STORAGE_KEY = "solar4";

export function loadConfig(): Config {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    return normalizeBillingFields({ ...DEFAULTS, ...stored });
  } catch {
    return { ...DEFAULTS };
  }
}

/** A stored factor is only trusted when it is a real, non-negative number */
function isUsableSurplusPriceFactor(storedFactor: unknown): storedFactor is number {
  return typeof storedFactor === "number" && Number.isFinite(storedFactor) && storedFactor >= 0;
}

/**
 * Configs saved before the billing-model choice existed have neither `billingModel`
 * nor `surplusPriceFactor`. The top-level fields are filled by the DEFAULTS spread,
 * but tariff-history periods are whole stored objects that the spread never reaches,
 * so they are patched here: a period without the fields inherits the household's
 * main setting (one meter has one billing model). Without this the bill for any
 * month covered by an old period would compute with `undefined` and show NaN.
 */
function normalizeBillingFields(config: Config): Config {
  const billingModel = parseBillingModel(config.billingModel);
  /* Stored JSON is not guaranteed to match the Config type, hence the runtime checks */
  const storedFactor: unknown = config.surplusPriceFactor;
  const surplusPriceFactor = isUsableSurplusPriceFactor(storedFactor)
    ? storedFactor
    : DEFAULT_SURPLUS_PRICE_FACTORS[billingModel];
  const storedPeriods: TariffPeriod[] = Array.isArray(config.tariffHistory) ? config.tariffHistory : [];

  const tariffHistory = storedPeriods.map((period) => {
    const storedPeriodModel: unknown = period.billingModel;
    const hasOwnBillingModel = storedPeriodModel === "netMetering" || storedPeriodModel === "netBilling";
    const periodBillingModel = hasOwnBillingModel ? parseBillingModel(storedPeriodModel) : billingModel;
    /* A period that names its own model but no factor gets that model's default,
       not the main factor, which may belong to the other model */
    const fallbackFactor = hasOwnBillingModel ? DEFAULT_SURPLUS_PRICE_FACTORS[periodBillingModel] : surplusPriceFactor;
    const storedPeriodFactor: unknown = period.surplusPriceFactor;
    return {
      ...period,
      billingModel: periodBillingModel,
      surplusPriceFactor: isUsableSurplusPriceFactor(storedPeriodFactor) ? storedPeriodFactor : fallbackFactor,
    };
  });

  return { ...config, billingModel, surplusPriceFactor, tariffHistory };
}

/**
 * Config as an external store so components can read it with useSyncExternalStore
 * instead of setting state inside an effect. The snapshot must be referentially
 * stable between changes — returning a fresh object every call would spin React
 * in an endless re-render loop.
 */
const CONFIG_CHANGE_EVENT = "solar-config-change";
const SERVER_SNAPSHOT: Config = { ...DEFAULTS };
let configSnapshot: Config | null = null;

export function getConfigSnapshot(): Config {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (configSnapshot === null) configSnapshot = loadConfig();
  return configSnapshot;
}

export function getServerConfigSnapshot(): Config {
  return SERVER_SNAPSHOT;
}

export function subscribeToConfig(onChange: () => void): () => void {
  window.addEventListener(CONFIG_CHANGE_EVENT, onChange);
  /* Another tab writing to localStorage should update this one too */
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CONFIG_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function publishConfig(config: Config): void {
  configSnapshot = config;
  window.dispatchEvent(new Event(CONFIG_CHANGE_EVENT));
}

/** Credential keys that must never be persisted */
const SENSITIVE_KEYS = ["hepUsername", "hepPassword", "fusionSolarUsername", "fusionSolarPassword"];

export function saveConfig(config: Config): void {
  const safeConfig: Config = { ...config };
  /* Credential keys are not part of Config, but older builds may have merged
     them in — strip them from the serialized copy before they reach storage. */
  const serializable: Record<string, unknown> = { ...safeConfig };
  for (const key of SENSITIVE_KEYS) {
    delete serializable[key];
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  publishConfig(safeConfig);
}

export function resetConfig(): Config {
  const config = { ...DEFAULTS };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  publishConfig(config);
  return config;
}

/**
 * Resolve the active tariff prices for a given month.
 * Finds the latest TariffPeriod whose validFrom <= month start.
 * Falls back to the default Config prices if no period matches.
 */
export function resolveTariff(config: Config, monthKey: string): TariffPrices {
  /* monthKey is "YYYY-MM" — compare as first day of the month */
  const monthStart = `${monthKey}-01`;

  const applicablePeriods = config.tariffHistory
    .filter((period) => period.validFrom <= monthStart)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));

  if (applicablePeriods.length > 0) {
    const period = applicablePeriods[0];
    return {
      tariffModel: period.tariffModel,
      billingModel: period.billingModel,
      surplusPriceFactor: period.surplusPriceFactor,
      energyPriceSingleTariff: period.energyPriceSingleTariff,
      energyPriceHighTariff: period.energyPriceHighTariff,
      energyPriceLowTariff: period.energyPriceLowTariff,
      supplyFee: period.supplyFee,
      distributionSingleTariff: period.distributionSingleTariff,
      distributionHighTariff: period.distributionHighTariff,
      distributionLowTariff: period.distributionLowTariff,
      transmissionSingleTariff: period.transmissionSingleTariff,
      transmissionHighTariff: period.transmissionHighTariff,
      transmissionLowTariff: period.transmissionLowTariff,
      meteringFee: period.meteringFee,
      solidarityRate: period.solidarityRate,
      solidarityDiscount: period.solidarityDiscount,
      renewableEnergyRate: period.renewableEnergyRate,
      vatRate: period.vatRate,
    };
  }

  /* No matching period — use default config prices */
  return {
    tariffModel: config.tariffModel,
    billingModel: config.billingModel,
    surplusPriceFactor: config.surplusPriceFactor,
    energyPriceSingleTariff: config.energyPriceSingleTariff,
    energyPriceHighTariff: config.energyPriceHighTariff,
    energyPriceLowTariff: config.energyPriceLowTariff,
    supplyFee: config.supplyFee,
    distributionSingleTariff: config.distributionSingleTariff,
    distributionHighTariff: config.distributionHighTariff,
    distributionLowTariff: config.distributionLowTariff,
    transmissionSingleTariff: config.transmissionSingleTariff,
    transmissionHighTariff: config.transmissionHighTariff,
    transmissionLowTariff: config.transmissionLowTariff,
    meteringFee: config.meteringFee,
    solidarityRate: config.solidarityRate,
    solidarityDiscount: config.solidarityDiscount,
    renewableEnergyRate: config.renewableEnergyRate,
    vatRate: config.vatRate,
  };
}

/** Cached API tokens with expiry timestamps */
interface CachedTokens {
  hepToken: string;
  hepTokenExpiry: number;
  fsCookie: string;
  fsCookieExpiry: number;
}

const TOKENS_KEY = "solar4_tokens";
/** HEP tokens typically last ~24h, cache for 20h to be safe */
const HEP_TOKEN_TTL_MS = 20 * 60 * 60 * 1000;
/** FusionSolar cookies typically last ~12h, cache for 10h */
const FS_COOKIE_TTL_MS = 10 * 60 * 60 * 1000;

export function loadCachedTokens(): CachedTokens {
  if (typeof window === "undefined") return { hepToken: "", hepTokenExpiry: 0, fsCookie: "", fsCookieExpiry: 0 };
  try {
    const raw = localStorage.getItem(TOKENS_KEY);
    return raw ? JSON.parse(raw) : { hepToken: "", hepTokenExpiry: 0, fsCookie: "", fsCookieExpiry: 0 };
  } catch {
    return { hepToken: "", hepTokenExpiry: 0, fsCookie: "", fsCookieExpiry: 0 };
  }
}

export function saveCachedHepToken(token: string): void {
  const existing = loadCachedTokens();
  existing.hepToken = token;
  existing.hepTokenExpiry = Date.now() + HEP_TOKEN_TTL_MS;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(existing));
}

export function saveCachedFsCookie(cookie: string): void {
  const existing = loadCachedTokens();
  existing.fsCookie = cookie;
  existing.fsCookieExpiry = Date.now() + FS_COOKIE_TTL_MS;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(existing));
}

/**
 * Mark the cached HEP token as expired after HEP itself rejected it. The local
 * expiry is only a guess: HEP can drop a token much earlier (e.g. after a login
 * elsewhere), and trusting the guess leaves the app retrying a dead token.
 * The token string is kept so "a login has happened before" stays knowable.
 */
export function expireCachedHepToken(): void {
  const existing = loadCachedTokens();
  existing.hepTokenExpiry = 0;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(existing));
}

/** Same as expireCachedHepToken, for a FusionSolar cookie the server no longer accepts */
export function expireCachedFsCookie(): void {
  const existing = loadCachedTokens();
  existing.fsCookieExpiry = 0;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(existing));
}

export function clearCachedTokens(): void {
  localStorage.removeItem(TOKENS_KEY);
}

/* HEP versions this path prefix — it moved v1 -> v1.1 in Aug 2026 and v1.1 -> v1.2
   in Sep 2026. A retired prefix answers POST with an IIS 405 page rather than a
   JSON error, so a sudden 405 on login usually means it has moved again. */
export const HEP_API_ROOT = "https://mjerenje.hep.hr/mjerenja/v1.2/api";
export const HEP_API_BASE = `${HEP_API_ROOT}/data/omm`;
export const FUSION_SOLAR_API =
  "https://uni004eu5.fusionsolar.huawei.com/rest/pvms/web/station/v3/overview/energy-balance";

export const MONTH_NAMES = [
  "",
  "Sij",
  "Velj",
  "Ožu",
  "Tra",
  "Svi",
  "Lip",
  "Srp",
  "Kol",
  "Ruj",
  "Lis",
  "Stu",
  "Pro",
];
