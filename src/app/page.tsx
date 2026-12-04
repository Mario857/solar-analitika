"use client";

import { useState, useCallback, useEffect, useEffectEvent, useMemo, useRef, useSyncExternalStore } from "react";
import {
  Config,
  SessionCredentials,
  MonthSelection,
  CachedMonthData,
  DailyEnergyData,
  FusionSolarDay,
  HourlySample,
  HEPMeterRecord,
  DegradationAnalysis,
  MeasuredMonthSavings,
  WeatherDayRadiation,
  SetupWizardResult,
  SetupLoadProgress,
} from "@/lib/types";
import {
  saveConfig, resetConfig, resolveTariff,
  subscribeToConfig, getConfigSnapshot, getServerConfigSnapshot,
  loadCachedTokens, saveCachedHepToken, saveCachedFsCookie,
  HEP_API_BASE, FUSION_SOLAR_API, MONTH_NAMES,
} from "@/lib/config";
import {
  FriendlyError,
  HttpStatusError,
  StatusMessage,
  describeError,
  describeFusionSolarNoData,
  describeMissingHepCredentials,
  describeNoDataForMonth,
  toErrorStatus,
} from "@/lib/errorMessages";
import {
  processHEPRecords,
  parseFusionSolarResponse,
  calculateDerivedMetrics,
  calculateBill,
  calculateBillWithoutSolar,
  formatMonthForApi,
  analyzeLoadShifting,
  compareTariffModels,
  calculateSystemEfficiency,
  calculateExpectedProduction,
  resolvePanelOrientation,
  isDegradationConclusive,
  calculateDegradation,
  calculateRoi,
  calculateForecast,
  aggregateHourlyRadiationToDaily,
  calculateGhiScaleFactors,
  computeMonthSummary,
  toMonthPrefix,
} from "@/lib/calculations";
import { getCachedMonth, setCachedMonth, getAllCachedMonthKeys, isCachedMonthStale, CACHE_SCHEMA_VERSION } from "@/lib/cache";
import {
  ViewId,
  parseNavigationSearch, buildNavigationSearch, writeNavigationToUrl,
  subscribeToUrl, getUrlSearchSnapshot, getServerUrlSearchSnapshot,
  toMonthIndex, fromMonthIndex,
} from "@/lib/navigation";
import Header from "@/components/Header";
import TabNav, { TAB_PANEL_ID } from "@/components/TabNav";
import MonthNav from "@/components/MonthNav";
import Cards from "@/components/Cards";
import MainChart from "@/components/MainChart";
import Insights from "@/components/Insights";
import EnergyFlow from "@/components/EnergyFlow";
import EnergyCharts from "@/components/EnergyCharts";
import HourlyProfile from "@/components/HourlyProfile";
import BillPanel from "@/components/BillPanel";
import DataTable from "@/components/DataTable";
import LoadShiftInsights from "@/components/LoadShiftInsights";
import RoiCalculator from "@/components/RoiCalculator";
import YearlyOverview from "@/components/YearlyOverview";
import ProductionForecast from "@/components/ProductionForecast";
import Settings from "@/components/Settings";
import Donate from "@/components/Donate";
import ShareButton from "@/components/ShareButton";
import BatterySimulator from "@/components/BatterySimulator";
import TariffComparisonPanel from "@/components/TariffComparison";
import SystemEfficiencyPanel from "@/components/SystemEfficiencyPanel";
import DegradationPanel from "@/components/DegradationPanel";
import EfficiencySetupPrompt from "@/components/EfficiencySetupPrompt";
import ExpectedProductionChart from "@/components/ExpectedProductionChart";
import MonthComparison from "@/components/MonthComparison";
import AiChat from "@/components/AiChat";
import StatusLine from "@/components/StatusLine";
import SetupWizard from "@/components/SetupWizard";

/** How many months the month picker shows at once */
const MONTH_WINDOW_SIZE = 6;
/* A year of history is what the yearly overview, degradation and ROI panels need */
const SETUP_HISTORY_MONTH_COUNT = 12;

/** Everything the dashboard renders for one month — always replaced as a unit */
interface MonthDataset {
  dailyData: Record<string, DailyEnergyData>;
  fusionSolarDaily: Record<string, FusionSolarDay>;
  hourlyData: Record<string, Record<number, HourlySample>>;
  sortedDays: string[];
  hasConsumption: boolean;
  hasFusionSolar: boolean;
  /** ISO timestamp of when this month was fetched from HEP, null when nothing is shown */
  fetchedAt: string | null;
}

const EMPTY_DATASET: MonthDataset = {
  dailyData: {},
  fusionSolarDaily: {},
  hourlyData: {},
  sortedDays: [],
  hasConsumption: false,
  hasFusionSolar: false,
  fetchedAt: null,
};

/** Local "YYYY-MM-DD" — toISOString would shift the date across the UTC boundary */
function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** "podaci od 4.12. 18:30" — tells the user how old the numbers on screen are */
function formatDataFreshness(isoTimestamp: string): string {
  const fetchedDate = new Date(isoTimestamp);
  const hours = String(fetchedDate.getHours()).padStart(2, "0");
  const minutes = String(fetchedDate.getMinutes()).padStart(2, "0");
  return `podaci od ${fetchedDate.getDate()}.${fetchedDate.getMonth() + 1}. ${hours}:${minutes}`;
}

function getCurrentMonthSelection(): MonthSelection {
  const now = new Date();
  return { month: now.getMonth() + 1, year: now.getFullYear() };
}

/** A cached HEP token that has not expired lets us fetch without asking for the password */
function getValidCachedHepToken(): string {
  const cachedTokens = loadCachedTokens();
  const isTokenValid = cachedTokens.hepToken !== "" && cachedTokens.hepTokenExpiry > Date.now();
  return isTokenValid ? cachedTokens.hepToken : "";
}

function buildSuccessStatusText(hasFusionSolar: boolean): string {
  return `HEP ✓ ${hasFusionSolar ? "FusionSolar ✓" : "FS —"}`;
}

/* Rendering the setup wizard on the server would flash it for returning users,
   whose config only exists in localStorage — so it waits for the client. */
function subscribeToNothing(): () => void {
  return () => {};
}

function getCurrentMonthIndex(): number {
  const now = new Date();
  return toMonthIndex({ month: now.getMonth() + 1, year: now.getFullYear() });
}

/** Keep the visible month window still unless the selected month falls outside it */
function fitWindowEndToMonth(windowEndIndex: number, selectedIndex: number): number {
  if (selectedIndex > windowEndIndex) return selectedIndex;
  if (selectedIndex <= windowEndIndex - MONTH_WINDOW_SIZE) return selectedIndex + MONTH_WINDOW_SIZE - 1;
  return windowEndIndex;
}

export default function Home() {
  /* Config lives in an external store: the server snapshot is DEFAULTS and the
     client snapshot comes from localStorage, so hydration stays consistent
     without setting state inside an effect. */
  const config = useSyncExternalStore(subscribeToConfig, getConfigSnapshot, getServerConfigSnapshot);
  const [credentials, setCredentials] = useState<SessionCredentials>({
    hepUsername: "",
    hepPassword: "",
    fusionSolarUsername: "",
    fusionSolarPassword: "",
  });

  /* Tab and month live in the URL (?tab=novac&month=2026-11) so back, refresh and
     shared links restore the same screen. The server snapshot is empty, so the
     hydration render uses defaults and the real URL is applied right after. */
  const urlSearch = useSyncExternalStore(subscribeToUrl, getUrlSearchSnapshot, getServerUrlSearchSnapshot);
  const navigation = useMemo(() => parseNavigationSearch(urlSearch), [urlSearch]);
  const activeView = navigation.view;
  const [currentMonthIndex] = useState(getCurrentMonthIndex);
  const selectedMonthIndex = navigation.month ? toMonthIndex(navigation.month) : currentMonthIndex;
  /* Memoised on the index so effects keyed on selectedMonth only re-run on a real month change */
  const selectedMonth = useMemo(() => fromMonthIndex(selectedMonthIndex), [selectedMonthIndex]);

  /* The picker shows a sliding window of months; it only moves when the selection
     leaves it, so clicking a visible month never makes the row jump. */
  const [monthWindowEndIndex, setMonthWindowEndIndex] = useState(getCurrentMonthIndex);
  const visibleWindowEndIndex = fitWindowEndToMonth(monthWindowEndIndex, selectedMonthIndex);
  const monthList = useMemo(
    () => Array.from({ length: MONTH_WINDOW_SIZE }, (_, offset) =>
      fromMonthIndex(visibleWindowEndIndex - MONTH_WINDOW_SIZE + 1 + offset)),
    [visibleWindowEndIndex]
  );

  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<StatusMessage>({ text: "Unesite tokene u Postavkama", cls: "" });
  const [isCached, setIsCached] = useState(false);
  /* Month key being fetched automatically; compared to the selected month so a
     superseded fetch cannot leave the spinner running on another month */
  const [autoFetchMonthKey, setAutoFetchMonthKey] = useState<string | null>(null);
  /* Non-null while the first-run wizard downloads the initial year of history */
  const [setupLoadProgress, setSetupLoadProgress] = useState<SetupLoadProgress | null>(null);
  const isClientRendered = useSyncExternalStore(subscribeToNothing, () => true, () => false);

  /* One state object rather than refs: the data and the day index that indexes it
     must swap together. Mutating a ref and reading it during render lets React
     paint one month's totals against another month's day list. */
  const [dataset, setDataset] = useState<MonthDataset>(EMPTY_DATASET);
  const { dailyData, fusionSolarDaily, hourlyData, sortedDays, hasConsumption, hasFusionSolar } = dataset;
  const hasData = sortedDays.length > 0;

  /* Store active tokens so yearly batch loading can reuse them */
  const activeHepTokenRef = useRef<string>("");
  const activeFsCookieRef = useRef<string>("");

  /* Why HEP last failed (bad login, or an HTTP error from the data endpoint).
     Without this the generic "Nema podataka" hides the real cause — e.g. when
     HEP retired the /v1 path and every call started answering 405. */
  const lastHepFailureRef = useRef<FriendlyError | null>(null);
  /* FusionSolar is optional, so its failures never stop the analysis — but
     without remembering why, the user only ever saw "FS —" with no next step. */
  const lastFusionSolarFailureRef = useRef<FriendlyError | null>(null);

  /* Track a cache revision counter so YearlyOverview can react to new cached data */
  const [cacheRevision, setCacheRevision] = useState(0);

  /* Weather-based GHI scale factors for production forecast */
  const [weatherScaleFactors, setWeatherScaleFactors] = useState<Record<string, number>>({});
  /* Raw daily radiation data for system efficiency calculation */
  const [weatherRadiation, setWeatherRadiation] = useState<WeatherDayRadiation[]>([]);
  /* Degradation analysis from all cached months */
  const [degradationAnalysis, setDegradationAnalysis] = useState<DegradationAnalysis | null>(null);
  /* Real per-month savings across every cached month — the ROI baseline */
  const [measuredMonthSavings, setMeasuredMonthSavings] = useState<MeasuredMonthSavings[]>([]);

  function applyCachedData(cached: CachedMonthData) {
    setDataset({
      dailyData: cached.dailyData,
      fusionSolarDaily: cached.fusionSolarDaily,
      hourlyData: cached.hourlyData,
      sortedDays: cached.sortedDays,
      hasConsumption: cached.hasConsumption,
      hasFusionSolar: cached.hasFusionSolar,
      fetchedAt: cached.cachedAt,
    });
    setIsCached(true);
  }

  /* Fetch weather radiation data for the current month to compute forecast scale factors */
  useEffect(() => {
    if (!hasData) return;
    let cancelled = false;

    async function fetchWeather() {
      /* Past months come from the archive endpoint, so only the future needs
         clamping. Open-Meteo forecasts 16 days counting today, so the last
         day it accepts is today + 15; one day more and the whole request fails,
         so stay a day inside it (the server clock is UTC). */
      const today = new Date();
      const monthStart = new Date(selectedMonth.year, selectedMonth.month - 1, 1);
      const monthEnd = new Date(selectedMonth.year, selectedMonth.month, 0);
      const maxFuture = new Date(today);
      maxFuture.setDate(maxFuture.getDate() + 14);

      const clampedEnd = monthEnd > maxFuture ? maxFuture : monthEnd;
      if (monthStart > clampedEnd) return;

      const startDate = toLocalDateKey(monthStart);
      const endDate = toLocalDateKey(clampedEnd);

      try {
        /* Tilted irradiance is only requested once the user has entered how the
           panels are mounted; without it the route answers exactly as before. */
        const orientation = resolvePanelOrientation(config.panelTiltDegrees, config.panelAzimuthDegrees);
        const orientationQuery = orientation
          ? `&tilt=${orientation.tiltDegrees}&azimuth=${orientation.azimuthDegrees}`
          : "";
        const response = await fetch(
          `/api/weather?latitude=${config.latitude}&longitude=${config.longitude}&start_date=${startDate}&end_date=${endDate}${orientationQuery}`
        );
        if (!response.ok || cancelled) return;
        const data = await response.json();
        if (cancelled || !data.hourly) return;

        const dailyRadiation = aggregateHourlyRadiationToDaily(data);

        /* Split into historical (analyzed days) and forecast (remaining days).
           Local date key, not UTC — near midnight toISOString names another day. */
        const todayStr = toLocalDateKey(today);
        const historicalDays = dailyRadiation.filter((d) => d.date < todayStr);
        const forecastDays = dailyRadiation.filter((d) => d.date >= todayStr);

        const scaleFactors = calculateGhiScaleFactors(historicalDays, forecastDays);
        if (!cancelled) {
          setWeatherScaleFactors(scaleFactors);
          setWeatherRadiation(dailyRadiation);
        }
      } catch {
        /* Weather fetch failed — forecast will use flat averages */
      }
    }

    fetchWeather();
    return () => { cancelled = true; };
  }, [hasData, selectedMonth, config.latitude, config.longitude, config.panelTiltDegrees, config.panelAzimuthDegrees]);

  /* Derive whole-history analyses from every cached month: panel degradation, and
     the measured monthly savings that anchor the ROI projection. Extrapolating ROI
     from whichever single month happens to be open swings the annual figure by 2x+. */
  useEffect(() => {
    if (!hasData) return;
    let cancelled = false;

    async function loadHistory() {
      const allKeys = await getAllCachedMonthKeys();
      if (cancelled || allKeys.length === 0) return;

      const allCached: CachedMonthData[] = [];
      for (const key of allKeys) {
        const cached = await getCachedMonth(key);
        if (cancelled) return;
        if (cached) allCached.push(cached);
      }
      if (cancelled) return;

      setDegradationAnalysis(calculateDegradation(allCached, config.installedKwp));

      const savings: MeasuredMonthSavings[] = allCached
        .filter((cached) => cached.hasConsumption)
        .map((cached) => ({
          monthKey: cached.monthKey,
          savingsEur: computeMonthSummary(cached, config).savingsEur,
        }));
      setMeasuredMonthSavings(savings);
    }

    loadHistory();
    return () => { cancelled = true; };
  }, [hasData, cacheRevision, config]);

  /* saveConfig/resetConfig publish to the config store, which re-renders subscribers */
  const handleSaveConfig = useCallback((newConfig: Config) => {
    saveConfig(newConfig);
  }, []);

  const handleResetConfig = useCallback(() => {
    resetConfig();
  }, []);

  /** Tab changes push history (back returns to the previous tab); month steps replace it */
  function navigateTo(viewId: ViewId, monthIndex: number, shouldPushHistory: boolean) {
    setMonthWindowEndIndex(fitWindowEndToMonth(visibleWindowEndIndex, monthIndex));
    writeNavigationToUrl(buildNavigationSearch(viewId, fromMonthIndex(monthIndex)), shouldPushHistory);
  }

  function handleSelectView(viewId: ViewId) {
    navigateTo(viewId, selectedMonthIndex, true);
  }

  function handlePickMonth(month: MonthSelection) {
    navigateTo(activeView.id, toMonthIndex(month), false);
  }

  function handleShiftMonth(direction: -1 | 1) {
    navigateTo(activeView.id, selectedMonthIndex + direction, false);
  }

  function handleOpenSettings() {
    navigateTo("settings", selectedMonthIndex, true);
  }

  /** Yearly overview month cell: show that month on the dashboard */
  function handleOpenMonthFromYearly(month: MonthSelection) {
    navigateTo("dash", toMonthIndex(month), true);
    window.scrollTo({ top: 0 });
  }

  async function fetchHEPData(token: string, meter: string, month: string, direction: string): Promise<HEPMeterRecord[]> {
    const targetUrl = `${HEP_API_BASE}/${meter}/krivulja/mjesec/${month}/smjer/${direction}`;
    const response = await fetch("/api/hep", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: targetUrl, token }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new HttpStatusError(response.status, `HEP ${direction}: ${response.status}: ${errorText.slice(0, 100)}`);
    }
    return response.json();
  }

  async function fetchFusionSolarData(cookie: string, station: string, month: MonthSelection) {
    const startDate = new Date(month.year, month.month - 1, 1);
    const dateString = `${month.year}-${String(month.month).padStart(2, "0")}-01 00:00:00`;
    const targetUrl = `${FUSION_SOLAR_API}?stationDn=${encodeURIComponent(station)}&timeDim=4&timeZone=1.0&timeZoneStr=Europe%2FZagreb&queryTime=${startDate.getTime()}&dateStr=${encodeURIComponent(dateString)}&_=${Date.now()}`;
    const response = await fetch("/api/fs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: targetUrl, cookie }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new HttpStatusError(response.status, `FS: ${response.status}: ${errorText.slice(0, 100)}`);
    }
    const data = await response.json();
    if (data.failCode === 407 || data.failCode === 305 || data.failCode === 302) {
      throw new Error(`FS failCode ${data.failCode}: session expired — refresh cookie`);
    }
    return data;
  }

  /**
   * Core data fetching + processing logic, extracted so both handleAnalyze
   * and yearly batch loading can use it. Returns CachedMonthData or null on failure.
   */
  async function fetchAndProcessMonth(
    month: MonthSelection,
    hepToken: string,
    fsCookie: string,
    currentConfig: Config
  ): Promise<CachedMonthData | null> {
    const formattedMonth = formatMonthForApi(month);

    /* A fetch that gets this far supersedes any earlier login complaint */
    lastHepFailureRef.current = null;

    let generationRecords: HEPMeterRecord[];
    let consumptionRecords: HEPMeterRecord[] = [];

    try {
      generationRecords = await fetchHEPData(hepToken, currentConfig.meter, formattedMonth, "R");
    } catch (error) {
      lastHepFailureRef.current = describeError("hep-data", error);
      return null;
    }

    try {
      consumptionRecords = await fetchHEPData(hepToken, currentConfig.meter, formattedMonth, "P");
    } catch {
      consumptionRecords = [];
    }

    const hasConsumptionData = consumptionRecords.length > 0;

    let hasFusionSolarData = false;
    let fusionSolarData: Record<string, FusionSolarDay> = {};

    if (fsCookie && currentConfig.fusionSolarStation) {
      try {
        const fusionSolarResponse = await fetchFusionSolarData(fsCookie, currentConfig.fusionSolarStation, month);
        fusionSolarData = parseFusionSolarResponse(fusionSolarResponse, month);
        hasFusionSolarData = Object.keys(fusionSolarData).length > 0;
        lastFusionSolarFailureRef.current = hasFusionSolarData ? null : describeFusionSolarNoData();
      } catch (error) {
        /* FusionSolar fetch failed — continue without it, but remember why */
        lastFusionSolarFailureRef.current = describeError("fs-data", error);
      }
    }

    const { dailyData, hourlyData } = processHEPRecords(generationRecords, consumptionRecords, month);
    const days = Object.keys(dailyData).sort();
    if (days.length === 0) return null;

    const monthKey = toMonthPrefix(month);
    const cached: CachedMonthData = {
      monthKey,
      cachedAt: new Date().toISOString(),
      dailyData,
      fusionSolarDaily: fusionSolarData,
      hourlyData,
      sortedDays: days,
      hasConsumption: hasConsumptionData,
      hasFusionSolar: hasFusionSolarData,
      schemaVersion: CACHE_SCHEMA_VERSION,
    };

    await setCachedMonth(cached);
    return cached;
  }

  /** Login to HEP and return a fresh token, or null on failure */
  /* Fetch with the cached token only — never a password login, which needs the
     user's session credentials and should stay an explicit action. An effect event
     so the month effect sees the latest config without re-running when it changes. */
  const fetchMonthWithCachedToken = useEffectEvent(async (month: MonthSelection): Promise<CachedMonthData | null> => {
    const hepToken = getValidCachedHepToken();
    if (!hepToken) return null;
    const cachedTokens = loadCachedTokens();
    const fsCookie = cachedTokens.fsCookieExpiry > Date.now() ? cachedTokens.fsCookie : config.fusionSolarCookie;
    return fetchAndProcessMonth(month, hepToken, fsCookie, config);
  });

  /* Show the selected month from cache, and fetch it automatically when a valid
     cached token exists: missing months are fetched outright, and the current
     month (which grows every day) is shown from cache then refreshed behind it. */
  useEffect(() => {
    let cancelled = false;
    async function loadSelectedMonth() {
      const monthKey = toMonthPrefix(selectedMonth);
      const currentMonthKey = toMonthPrefix(getCurrentMonthSelection());
      const cached = await getCachedMonth(monthKey);
      if (cancelled) return;

      /* "YYYY-MM" keys compare chronologically; HEP has nothing for future months */
      const isFutureMonth = monthKey > currentMonthKey;
      const canAutoFetch = !isFutureMonth && getValidCachedHepToken() !== "";
      /* The current month grows daily; a stale month was cached before it was
         complete or by older processing logic. Both are shown, then replaced. */
      const shouldRefreshInBackground = cached !== null && (monthKey === currentMonthKey || isCachedMonthStale(cached));

      if (cached) {
        applyCachedData(cached);
        setStatus({ text: "Predmemorija", cls: "cached" });
      } else {
        /* No cache for this month — clear stale data from previous month */
        setDataset(EMPTY_DATASET);
        setIsCached(false);
      }

      const shouldAutoFetch = canAutoFetch && (cached === null || shouldRefreshInBackground);
      if (!shouldAutoFetch) {
        setAutoFetchMonthKey(null);
        if (!cached) setStatus({ text: "Nema podataka — kliknite Analiziraj", cls: "" });
        return;
      }

      setAutoFetchMonthKey(monthKey);
      const fetchingText = shouldRefreshInBackground ? "Predmemorija — osvježavanje..." : "Dohvaćanje podataka...";
      setStatus({ text: fetchingText, cls: shouldRefreshInBackground ? "cached" : "" });

      const fetched = await fetchMonthWithCachedToken(selectedMonth);
      /* The fetch already wrote the cache, so other panels may use it even if the user moved on */
      if (fetched) setCacheRevision((previous) => previous + 1);
      if (cancelled) return;
      setAutoFetchMonthKey(null);

      if (fetched) {
        applyCachedData(fetched);
        setIsCached(false);
        const fusionSolarWarning = fetched.hasFusionSolar ? null : lastFusionSolarFailureRef.current;
        setStatus({ text: buildSuccessStatusText(fetched.hasFusionSolar), cls: "ok", warning: fusionSolarWarning });
        return;
      }
      if (shouldRefreshInBackground) {
        /* Cached data is still on screen — a failed refresh only needs a quiet note */
        setStatus({ text: "Predmemorija — osvježavanje nije uspjelo", cls: "cached" });
        return;
      }
      const monthLabel = `${MONTH_NAMES[selectedMonth.month]} ${selectedMonth.year}`;
      setStatus(toErrorStatus(lastHepFailureRef.current ?? describeNoDataForMonth(monthLabel)));
    }
    loadSelectedMonth();
    return () => { cancelled = true; };
  }, [selectedMonth]);

  /* Months cached before they were complete (or by older processing) feed the
     yearly view, ROI and degradation even when never opened again — so refresh
     them once per visit, quietly, whenever a valid token allows it. */
  useEffect(() => {
    let cancelled = false;
    async function refreshStaleMonths() {
      if (getValidCachedHepToken() === "") return;
      const currentMonthKey = toMonthPrefix(getCurrentMonthSelection());
      const cachedKeys = await getAllCachedMonthKeys();
      let refreshedCount = 0;
      for (const cachedKey of cachedKeys) {
        if (cancelled) return;
        /* The month in progress is refreshed whenever it is opened */
        if (cachedKey >= currentMonthKey) continue;
        const cached = await getCachedMonth(cachedKey);
        if (!cached || !isCachedMonthStale(cached)) continue;
        const month: MonthSelection = { year: parseInt(cachedKey.slice(0, 4)), month: parseInt(cachedKey.slice(5, 7)) };
        const fetched = await fetchMonthWithCachedToken(month);
        if (fetched) refreshedCount++;
      }
      if (!cancelled && refreshedCount > 0) setCacheRevision((previous) => previous + 1);
    }
    refreshStaleMonths();
    return () => { cancelled = true; };
  }, []);

  /** Login to HEP and return a fresh token, or null on failure.
      The setup wizard passes its credentials directly — state set in the same
      handler is not visible to this render's closure yet. */
  async function loginHep(sessionCredentials: SessionCredentials = credentials): Promise<string | null> {
    const hasHepCredentials = sessionCredentials.hepUsername && sessionCredentials.hepPassword;
    if (!hasHepCredentials) return null;

    setStatus({ text: "HEP prijava...", cls: "" });
    try {
      const loginResponse = await fetch("/api/hep-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: sessionCredentials.hepUsername,
          password: sessionCredentials.hepPassword,
        }),
      });
      const loginResult = await loginResponse.json();
      if (loginResult.success && loginResult.token) {
        saveCachedHepToken(loginResult.token);
        /* Persist token in config so it's visible in Settings. Read the store, not
           this render's config, so a config saved moments ago is not overwritten. */
        saveConfig({ ...getConfigSnapshot(), token: loginResult.token });
        lastHepFailureRef.current = null;
        return loginResult.token;
      }
      setHepFailure(describeError("hep-login", `HEP prijava: ${loginResult.error || "neuspjeh"}`, { status: loginResponse.status }));
    } catch (error) {
      setHepFailure(describeError("hep-login", error));
    }
    return null;
  }

  /** Show why HEP failed and keep it, so a later fallback cannot bury the cause */
  function setHepFailure(failure: FriendlyError) {
    lastHepFailureRef.current = failure;
    setStatus(toErrorStatus(failure));
  }

  /** Login to FusionSolar and return a fresh cookie, or null on failure */
  async function loginFusionSolar(sessionCredentials: SessionCredentials = credentials): Promise<string | null> {
    const latestConfig = getConfigSnapshot();
    const hasAutoLoginCredentials = sessionCredentials.fusionSolarUsername && sessionCredentials.fusionSolarPassword;
    if (!hasAutoLoginCredentials || !latestConfig.fusionSolarStation) return null;

    setStatus({ text: "FusionSolar prijava...", cls: "" });
    try {
      const loginResponse = await fetch("/api/fs-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: sessionCredentials.fusionSolarUsername,
          password: sessionCredentials.fusionSolarPassword,
          subdomain: latestConfig.fusionSolarSubdomain,
        }),
      });
      const loginResult = await loginResponse.json();
      if (loginResult.success && loginResult.cookie) {
        saveCachedFsCookie(loginResult.cookie);
        /* Persist cookie in config so it's visible in Settings */
        saveConfig({ ...getConfigSnapshot(), fusionSolarCookie: loginResult.cookie });
        lastFusionSolarFailureRef.current = null;
        return loginResult.cookie;
      }
      lastFusionSolarFailureRef.current = describeError("fs-login", `FusionSolar prijava: ${loginResult.error || "neuspjeh"}`, { status: loginResponse.status });
    } catch (error) {
      /* FS login failed — continue without it, but keep the reason for the warning */
      lastFusionSolarFailureRef.current = describeError("fs-login", error);
    }
    return null;
  }

  /**
   * Resolve active tokens using this priority:
   * 1. Cached tokens from localStorage (if not expired)
   * 2. Fresh login using session credentials
   * 3. Manual tokens from config (fallback)
   */
  async function resolveTokens(): Promise<{ hepToken: string; fsCookie: string } | null> {
    const cached = loadCachedTokens();
    const now = Date.now();

    /* --- HEP token --- */
    let hepToken = "";

    /* Try cached token first */
    if (cached.hepToken && cached.hepTokenExpiry > now) {
      hepToken = cached.hepToken;
    }

    /* No cached token — try login */
    if (!hepToken) {
      const freshToken = await loginHep();
      if (freshToken) {
        hepToken = freshToken;
      }
    }

    /* Still no token — fall back to manual token from config */
    if (!hepToken && config.token) {
      hepToken = config.token;
    }

    if (!hepToken) {
      /* A rejected login explains more than the generic "enter credentials" */
      setStatus(toErrorStatus(lastHepFailureRef.current ?? describeMissingHepCredentials()));
      return null;
    }

    /* --- FusionSolar cookie --- */
    let fsCookie = "";

    /* Try cached cookie first */
    if (cached.fsCookie && cached.fsCookieExpiry > now) {
      fsCookie = cached.fsCookie;
    }

    /* No cached cookie — try login */
    if (!fsCookie) {
      const freshCookie = await loginFusionSolar();
      if (freshCookie) {
        fsCookie = freshCookie;
      }
    }

    /* Still no cookie — fall back to manual cookie from config */
    if (!fsCookie && config.fusionSolarCookie) {
      fsCookie = config.fusionSolarCookie;
    }

    /* Store active tokens for reuse by yearly batch loading */
    activeHepTokenRef.current = hepToken;
    activeFsCookieRef.current = fsCookie;

    return { hepToken, fsCookie };
  }

  async function handleAnalyze() {
    setIsLoading(true);
    setIsCached(false);
    /* Stale reasons from an earlier run must not leak into this one */
    lastHepFailureRef.current = null;
    lastFusionSolarFailureRef.current = null;

    const tokens = await resolveTokens();
    if (!tokens) {
      setIsLoading(false);
      return;
    }

    setStatus({ text: "Dohvaćanje podataka...", cls: "" });

    let cached = await fetchAndProcessMonth(selectedMonth, tokens.hepToken, tokens.fsCookie, config);

    /* If fetch failed and we were using a cached token, it may be expired.
       Try re-login with session credentials and retry once. */
    if (!cached) {
      const freshHepToken = await loginHep();
      if (freshHepToken) {
        tokens.hepToken = freshHepToken;
        activeHepTokenRef.current = freshHepToken;
        setStatus({ text: "Token obnovljen, ponovni pokušaj...", cls: "" });
        cached = await fetchAndProcessMonth(selectedMonth, tokens.hepToken, tokens.fsCookie, config);
      }
    }

    if (!cached) {
      /* A recorded HEP failure is the real cause; a clean run that simply found
         no records for the month is the only case that deserves "Nema podataka". */
      const monthLabel = `${MONTH_NAMES[selectedMonth.month]} ${selectedMonth.year}`;
      const failure = lastHepFailureRef.current ?? describeNoDataForMonth(monthLabel);
      setStatus(toErrorStatus(failure));
      setIsLoading(false);
      return;
    }

    applyCachedData(cached);
    setIsCached(false);
    setCacheRevision((prev) => prev + 1);

    const finalStatus = `HEP ✓ ${cached.hasFusionSolar ? "FusionSolar ✓" : "FS —"}`;
    /* HEP data is enough for the dashboard; a FusionSolar problem is only a warning */
    const fusionSolarWarning = cached.hasFusionSolar ? null : lastFusionSolarFailureRef.current;
    setStatus({ text: finalStatus, cls: "ok", warning: fusionSolarWarning });
    setIsLoading(false);
  }

  /**
   * Callback for YearlyOverview: fetch a single month using stored tokens.
   * Returns "ok" on success, "no-data" if month has no records (e.g. no panels installed),
   * or "auth-error" if login is needed. Does NOT update the main dashboard state.
   */
  async function handleLoadMonthForYearly(
    month: MonthSelection,
    forceRefresh = false
  ): Promise<"ok" | "no-data" | "auth-error"> {
    /* Check cache first (skip if force-refreshing) */
    if (!forceRefresh) {
      const monthKey = toMonthPrefix(month);
      const existing = await getCachedMonth(monthKey);
      if (existing) return "ok";
    }

    /* Need tokens — try to login if not already done */
    if (!activeHepTokenRef.current) {
      const tokens = await resolveTokens();
      if (!tokens) return "auth-error";
    }

    let cached = await fetchAndProcessMonth(
      month,
      activeHepTokenRef.current,
      activeFsCookieRef.current,
      config
    );

    /* If fetch failed, token may be stale — try re-login once */
    if (!cached) {
      const freshHepToken = await loginHep();
      const freshFsCookie = await loginFusionSolar();
      if (freshHepToken) {
        activeHepTokenRef.current = freshHepToken;
      }
      if (freshFsCookie) {
        activeFsCookieRef.current = freshFsCookie;
      }
      if (freshHepToken) {
        cached = await fetchAndProcessMonth(
          month,
          activeHepTokenRef.current,
          activeFsCookieRef.current,
          config
        );
      } else {
        return "auth-error";
      }
    }

    if (cached) {
      setCacheRevision((prev) => prev + 1);
      return "ok";
    }
    return "no-data";
  }

  /**
   * First-run wizard finished: persist config, log in with the entered credentials,
   * then download the last 12 months (newest first, so the dashboard fills quickly).
   * Resolves to an error message for the wizard to show, or null on success.
   */
  async function handleSetupComplete(result: SetupWizardResult): Promise<string | null> {
    saveConfig(result.config);
    setIsLoading(true);

    const hepToken = await loginHep(result.credentials);
    if (!hepToken) {
      setIsLoading(false);
      return lastHepFailureRef.current?.message ?? "HEP prijava nije uspjela";
    }
    /* Progress first, credentials second: the wizard hides once credentials exist
       unless progress is showing, and on a failed login it must stay with its error */
    setSetupLoadProgress({ completedMonths: 0, totalMonths: SETUP_HISTORY_MONTH_COUNT, currentMonthLabel: "prijava" });
    setCredentials(result.credentials);
    const fsCookie = (await loginFusionSolar(result.credentials)) ?? "";
    activeHepTokenRef.current = hepToken;
    activeFsCookieRef.current = fsCookie;

    const currentMonth = getCurrentMonthSelection();
    let loadedMonthCount = 0;
    for (let monthsBack = 0; monthsBack < SETUP_HISTORY_MONTH_COUNT; monthsBack++) {
      const monthDate = new Date(currentMonth.year, currentMonth.month - 1 - monthsBack, 1);
      const month: MonthSelection = { month: monthDate.getMonth() + 1, year: monthDate.getFullYear() };
      const monthLabel = `${MONTH_NAMES[month.month]} ${month.year}`;
      setSetupLoadProgress({ completedMonths: monthsBack, totalMonths: SETUP_HISTORY_MONTH_COUNT, currentMonthLabel: monthLabel });
      setStatus({ text: `Učitavanje ${monthsBack + 1}/${SETUP_HISTORY_MONTH_COUNT} — ${monthLabel}`, cls: "" });
      /* The store, not this render's config: it was saved a few lines above */
      const fetched = await fetchAndProcessMonth(month, hepToken, fsCookie, getConfigSnapshot());
      if (fetched) loadedMonthCount++;
    }

    setSetupLoadProgress(null);
    setCacheRevision((previous) => previous + 1);
    setIsLoading(false);

    const selectedMonthData = await getCachedMonth(toMonthPrefix(selectedMonth));
    if (selectedMonthData) {
      applyCachedData(selectedMonthData);
      setIsCached(false);
    }
    setStatus({ text: `Učitano ${loadedMonthCount}/${SETUP_HISTORY_MONTH_COUNT} mjeseci`, cls: "ok" });
    return null;
  }

  const derived = hasData
    ? calculateDerivedMetrics(sortedDays, dailyData, fusionSolarDaily, hasFusionSolar)
    : null;
  /* Resolve tariff prices for the selected month */
  const monthKey = toMonthPrefix(selectedMonth);
  const activeTariff = resolveTariff(config, monthKey);
  /* Without production data self-consumption is unknown — bill estimates fall back to feed-in */
  const selfConsumedForBill = hasFusionSolar && derived ? derived.totalSelfConsumed : null;
  const bill = hasData && hasConsumption
    ? calculateBill(sortedDays, dailyData, activeTariff)
    : null;
  const billWithoutSolar = hasData && hasConsumption
    ? calculateBillWithoutSolar(sortedDays, dailyData, activeTariff, selfConsumedForBill)
    : null;
  const loadShiftAnalysis = hasData && hasConsumption
    ? analyzeLoadShifting(sortedDays, hourlyData)
    : null;
  const tariffComparison = hasData && hasConsumption
    ? compareTariffModels(sortedDays, dailyData, activeTariff, selfConsumedForBill)
    : null;

  /* Efficiency and expected production are judged against irradiance in the
     plane of the panels. Until tilt and azimuth are set neither is computed —
     horizontal irradiance gave a false "possible losses" warning on tilted roofs.
     The explicit orientation check also covers the moment after the user clears
     the fields, while radiation fetched for the old orientation is still in state. */
  const hasPanelOrientation = resolvePanelOrientation(config.panelTiltDegrees, config.panelAzimuthDegrees) !== null;
  const canJudgeProduction = hasData && derived !== null && hasFusionSolar && hasPanelOrientation;
  const systemEfficiency = canJudgeProduction && derived
    ? calculateSystemEfficiency(derived, weatherRadiation, config.installedKwp)
    : null;
  /* expectedProduction.actualVsExpectedPercent is the month-level "production vs
     weather" figure, ready for the home screen to pick up. */
  const expectedProduction = canJudgeProduction && derived
    ? calculateExpectedProduction(derived, weatherRadiation, config.installedKwp)
    : null;

  const forecast = hasData && derived
    ? calculateForecast(selectedMonth, derived, dailyData, activeTariff, hasConsumption, hasFusionSolar, weatherScaleFactors)
    : null;

  /* Savings against the real monthly cost: invoice minus surplus payout (otkup) */
  const measuredSavings = bill && billWithoutSolar !== null ? billWithoutSolar - bill.effectiveCostEur : 0;
  const roiAnalysis = hasData && hasConsumption && measuredSavings > 0 && config.systemCostEur > 0
    ? calculateRoi(measuredSavings, selectedMonth, config.systemCostEur, config.installationDate, measuredMonthSavings)
    : null;

  const sectionBox = "bg-surface-1 border border-border rounded-default p-4 mb-4 sm:p-6 sm:mb-6 md:p-8 md:mb-8";
  const sectionHeading = "font-mono text-xs font-semibold uppercase tracking-widest text-text-dim mb-4";
  const noteText = "font-mono text-xs text-text-dim leading-normal mt-3";

  const analyzeButtonLabel = isCached ? "OSVJEŽI" : "ANALIZIRAJ";
  const isAutoFetchingSelectedMonth = autoFetchMonthKey === monthKey;
  const isBusy = isLoading || isAutoFetchingSelectedMonth;
  const dataFreshnessLabel = dataset.fetchedAt ? formatDataFreshness(dataset.fetchedAt) : "";

  /* New users (no saved token, no session login, nothing cached for this month)
     get a guided setup instead of an empty dashboard */
  const needsSetup = isClientRendered && !config.token && !credentials.hepUsername && !hasData;
  const isSetupWizardVisible = needsSetup || setupLoadProgress !== null;
  const setupWizard = isSetupWizardVisible
    ? <SetupWizard initialConfig={config} loadProgress={setupLoadProgress} onComplete={handleSetupComplete} />
    : null;

  const forecastPanel = forecast
    ? <ProductionForecast forecast={forecast} hasFusionSolar={hasFusionSolar} />
    : null;

  const monthDashboardContent = hasData && derived ? (
    <div>
      <div id="share-cards">
        <Cards
          sortedDays={sortedDays}
          dailyData={dailyData}
          derived={derived}
          bill={bill}
          billWithoutSolar={billWithoutSolar}
          hasFusionSolar={hasFusionSolar}
          hasConsumption={hasConsumption}
          config={config}
          selectedMonth={selectedMonth}
          cacheRevision={cacheRevision}
        />
      </div>
      {forecastPanel}
      <div id="share-chart" className={sectionBox}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim">Dnevni pregled — svi izvori</h3>
          <ShareButton targetId="share-chart" fileName="solar-dnevni-pregled" />
        </div>
        <MainChart sortedDays={sortedDays} dailyData={dailyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
      </div>
      <Insights sortedDays={sortedDays} dailyData={dailyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} bill={bill} billWithoutSolar={billWithoutSolar} />
    </div>
  ) : null;
  /* The analyse button moved to the month bar, so an empty month needs its own hint */
  const emptyDashboardContent = (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Nadzorna ploča</h3>
      <p className={noteText}>Za ovaj mjesec još nema podataka. Kliknite Analiziraj iznad.</p>
    </div>
  );
  const dashboardContent = setupWizard ?? monthDashboardContent ?? emptyDashboardContent;

  /* Specific yield needs no irradiance, so it can be shown even without a verdict */
  const monthlySpecificYieldKwhPerKwp = derived && config.installedKwp > 0 && derived.totalSolarProduction > 0
    ? derived.totalSolarProduction / config.installedKwp
    : null;
  const systemEfficiencyPanel = (() => {
    if (!hasData || !derived || !hasFusionSolar) return null;
    if (systemEfficiency) {
      return <SystemEfficiencyPanel efficiency={systemEfficiency} installedKwp={config.installedKwp} />;
    }
    return (
      <EfficiencySetupPrompt
        hasPanelOrientation={hasPanelOrientation}
        specificYieldKwhPerKwp={monthlySpecificYieldKwhPerKwp}
        onOpenSettings={handleOpenSettings}
      />
    );
  })();
  const expectedProductionChart = expectedProduction
    ? <ExpectedProductionChart analysis={expectedProduction} />
    : null;
  /* No placeholder on purpose: with under two years of history the "trend" is
     just weather, and a panel saying so would only add noise to the screen. */
  const degradationPanel = isDegradationConclusive(degradationAnalysis)
    ? <DegradationPanel analysis={degradationAnalysis} installedKwp={config.installedKwp} />
    : null;

  const energyContent = hasData && derived ? (
    <>
      <EnergyFlow derived={derived} hasFusionSolar={hasFusionSolar} />
      {expectedProductionChart}
      <EnergyCharts sortedDays={sortedDays} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
      {systemEfficiencyPanel}
      {degradationPanel}
    </>
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Energetski tok</h3>
      <p className={noteText}>Pokrenite analizu.</p>
    </div>
  );

  const hourlyContent = hasData && derived ? (
    <HourlyProfile sortedDays={sortedDays} hourlyData={hourlyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Satni profil</h3>
      <p className={noteText}>Pokrenite analizu.</p>
    </div>
  );

  const tariffComparisonPanel = tariffComparison
    ? <TariffComparisonPanel comparison={tariffComparison} activeTariffModel={activeTariff.tariffModel} />
    : null;
  const billEmptyMessage = hasData ? "Potrebni podaci preuzete energije." : "Pokrenite analizu.";

  const billContent = hasData && hasConsumption && bill && billWithoutSolar !== null ? (
    <>
      <div id="share-bill">
        <BillPanel bill={bill} billWithoutSolar={billWithoutSolar} tariff={activeTariff} />
      </div>
      {tariffComparisonPanel}
    </>
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Procjena računa</h3>
      <p className={noteText}>{billEmptyMessage}</p>
    </div>
  );

  const tableContent = hasData && derived ? (
    <DataTable dailyData={dailyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Tablica</h3>
      <p className={noteText}>Pokrenite analizu.</p>
    </div>
  );

  const optimizeContent = hasData && loadShiftAnalysis ? (
    <LoadShiftInsights analysis={loadShiftAnalysis} hasFusionSolar={hasFusionSolar} />
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Optimizacija potrošnje</h3>
      <p className={noteText}>{billEmptyMessage}</p>
    </div>
  );

  const batteryContent = hasData && hasConsumption && derived ? (
    <BatterySimulator
      sortedDays={sortedDays}
      hourlyData={hourlyData}
      derived={derived}
      tariff={activeTariff}
      selectedMonth={selectedMonth}
    />
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Simulacija baterije</h3>
      <p className={noteText}>{billEmptyMessage}</p>
    </div>
  );

  const roiEmptyMessage = (() => {
    if (!hasData) return "Pokrenite analizu.";
    if (config.systemCostEur <= 0) return "Unesite cijenu sustava u Postavkama.";
    return "Potrebni podaci preuzete energije i ušteda > 0 €.";
  })();

  const roiContent = roiAnalysis ? (
    <RoiCalculator
      analysis={roiAnalysis}
      systemCostEur={config.systemCostEur}
      selectedMonth={selectedMonth}
      hasInstallationDate={!!config.installationDate}
    />
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>ROI — Povrat investicije</h3>
      <p className={noteText}>{roiEmptyMessage}</p>
    </div>
  );

  /* Only month-based views get the picker; on yearly/comparison/AI/settings it would
     suggest a filter that does nothing. Sticky from sm up so the month and the
     analyse button stay in reach while scrolling long panels; on phones it would
     cover too much of the screen. */
  /* During first-run setup there is nothing to analyse yet, so the picker would only distract */
  const isMonthBarVisible = activeView.dependsOnMonth && !isSetupWizardVisible;
  const monthBar = isMonthBarVisible ? (
    <div className="flex gap-x-5 gap-y-3 items-center flex-wrap py-2 z-20 bg-background/95 sm:sticky sm:top-0">
      <MonthNav monthList={monthList} selectedMonth={selectedMonth} onPickMonth={handlePickMonth} onShiftMonth={handleShiftMonth} />
      <div className="flex gap-5 items-center flex-wrap">
        <button
          className="bg-amber text-background border-none rounded-sm px-6 py-2.5 font-body text-sm font-bold cursor-pointer transition-all duration-150 whitespace-nowrap hover:bg-[#f5b030] hover:-translate-y-px active:translate-y-0 disabled:opacity-35 disabled:cursor-wait disabled:translate-y-0"
          onClick={handleAnalyze}
          disabled={isBusy}
        >
          {analyzeButtonLabel}
        </button>
        <StatusLine
          status={status}
          isLoading={isBusy}
          onOpenSettings={handleOpenSettings}
          onRetry={handleAnalyze}
        />
        <span className="font-mono text-xs text-text-dim">{dataFreshnessLabel}</span>
      </div>
    </div>
  ) : null;

  return (
    <div className="relative z-1 w-full max-w-[1100px] flex flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 md:px-10 md:gap-6 md:pt-10 md:pb-20">
      <Header meter={config.meter} isSettingsOpen={activeView.id === "settings"} onOpenSettings={handleOpenSettings} />
      <TabNav activeView={activeView.id} onSelectView={handleSelectView} />
      {monthBar}

      <div id={TAB_PANEL_ID} role="tabpanel" aria-label={activeView.label}>
        <div className={activeView.id === "settings" ? "block" : "hidden"}>
          <Settings config={config} credentials={credentials} onSave={handleSaveConfig} onReset={handleResetConfig} onCredentialsChange={setCredentials} />
        </div>

        <div className={activeView.id === "dash" ? "block" : "hidden"}>{dashboardContent}</div>

        <div className={activeView.id === "yearly" ? "block" : "hidden"}>
          <YearlyOverview config={config} onLoadMonth={handleLoadMonthForYearly} onOpenMonth={handleOpenMonthFromYearly} cacheRevision={cacheRevision} />
        </div>

        <div className={activeView.id === "energy" ? "block" : "hidden"}>{energyContent}</div>
        <div className={activeView.id === "hourly" ? "block" : "hidden"}>{hourlyContent}</div>
        <div className={activeView.id === "optimize" ? "block" : "hidden"}>{optimizeContent}</div>
        <div className={activeView.id === "battery" ? "block" : "hidden"}>{batteryContent}</div>
        <div className={activeView.id === "compare" ? "block" : "hidden"}>
          <MonthComparison config={config} cacheRevision={cacheRevision} />
        </div>
        <div className={activeView.id === "roi" ? "block" : "hidden"}>{roiContent}</div>
        <div className={activeView.id === "bill" ? "block" : "hidden"}>{billContent}</div>
        <div className={activeView.id === "table" ? "block" : "hidden"}>{tableContent}</div>
        <div className={activeView.id === "ai" ? "block" : "hidden"}>
          <AiChat
            config={config}
            monthKey={monthKey}
            derived={derived}
            bill={bill}
            billWithoutSolar={billWithoutSolar}
            tariff={activeTariff}
            loadShift={loadShiftAnalysis}
            hasFusionSolar={hasFusionSolar}
            hasConsumption={hasConsumption}
          />
        </div>
      </div>
      <Donate />
    </div>
  );
}
