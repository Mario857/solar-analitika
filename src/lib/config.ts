import { Config, TariffPrices } from "@/lib/types";

export const DEFAULTS: Config = {
  token: "",
  /* Empty so a new user never analyses someone else's meter by default */
  meter: "",
  tariffModel: "single",
  fusionSolarCookie: "",
  fusionSolarStation: "",
  fusionSolarSubdomain: "uni004eu5",
  /* Jedinstvena tarifa from HEP Opskrba invoice 5/2026 (HEPI plavi) */
  energyPriceSingleTariff: 0.073059,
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
};

const STORAGE_KEY = "solar4";

export function loadConfig(): Config {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    return { ...DEFAULTS, ...stored };
  } catch {
    return { ...DEFAULTS };
  }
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
