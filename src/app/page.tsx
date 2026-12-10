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
  loadCachedTokens, saveCachedHepToken, saveCachedFsCookie, expireCachedHepToken, expireCachedFsCookie,
  HEP_API_BASE, FUSION_SOLAR_API, MONTH_NAMES,
} from "@/lib/config";
import {
  FriendlyError,
  HttpStatusError,
  StatusMessage,
  describeError,
  describeBackgroundSyncFailure,
  describeFusionSolarNoData,
  describeNoDataForMonth,
  describeSignInNeeded,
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
  averageTiltedIrradiance,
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
import EnergyFlow from "@/components/EnergyFlow";
import EnergyCharts from "@/components/EnergyCharts";
import HourlyProfile from "@/components/HourlyProfile";
import BillPanel from "@/components/BillPanel";
import DataTable from "@/components/DataTable";
import LoadShiftInsights from "@/components/LoadShiftInsights";
import RoiCalculator from "@/components/RoiCalculator";
import YearlyOverview from "@/components/YearlyOverview";
import HomeSummary from "@/components/HomeSummary";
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
import SyncIndicator from "@/components/SyncIndicator";
import SetupWizard from "@/components/SetupWizard";

/* Open-Meteo azimuth convention: 0 = south, −90 = east, 90 = west */
const EAST_AZIMUTH_DEGREES = -90;
const WEST_AZIMUTH_DEGREES = 90;

/** How many months the month picker shows at once */
const MONTH_WINDOW_SIZE = 6;
/* A year of history is what the yearly overview, degradation and ROI panels need */
const SETUP_HISTORY_MONTH_COUNT = 12;
/* Background sync keeps the same rolling year cached without anyone pressing a button */
const BACKGROUND_SYNC_MONTH_COUNT = 12;
/* HEP publishes new readings a few times a day at most, so re-fetching the month in
   progress more often than this only costs requests */
const CURRENT_MONTH_MAX_AGE_MS = 30 * 60 * 1000;

/** Nothing to report: data is on screen and the month bar shows how fresh it is */
const QUIET_STATUS: StatusMessage = { text: "", cls: "" };

interface ActiveTokens {
  hepToken: string;
  fsCookie: string;
}

/** How one automatic month fetch ended — carried as a value so concurrent fetches
    cannot overwrite each other's reason the way a shared ref would */
type MonthSyncResult =
  | { outcome: "fetched"; data: CachedMonthData }
  /* HEP answered cleanly but has no readings for the month */
  | { outcome: "no-data" }
  | { outcome: "failed"; failure: FriendlyError }
  /* No usable token; failure is set when a silent login was tried and rejected */
  | { outcome: "signed-out"; failure: FriendlyError | null };

/** Months the background sync still has to fetch; the first pending key is in flight */
interface BackgroundSyncProgress {
  completedMonths: number;
  totalMonths: number;
  pendingMonthKeys: string[];
}

/** One silent login per set of credentials per visit — a rejected password must
    not be re-sent on every month change */
interface SilentLoginAttempt {
  credentialsKey: string;
  tokenPromise: Promise<string | null>;
  hasFailed: boolean;
}

interface SilentLoginAttemptRef {
  current: SilentLoginAttempt | null;
}

function loginSilentlyOnce(
  attemptRef: SilentLoginAttemptRef,
  credentialsKey: string,
  login: () => Promise<string | null>
): Promise<string | null> {
  const previousAttempt = attemptRef.current;
  if (previousAttempt && previousAttempt.credentialsKey === credentialsKey) return previousAttempt.tokenPromise;
  const attempt: SilentLoginAttempt = { credentialsKey, tokenPromise: login(), hasFailed: false };
  /* The login helpers resolve to null on failure instead of rejecting */
  attempt.tokenPromise.then((token) => { attempt.hasFailed = token === null; });
  attemptRef.current = attempt;
  return attempt.tokenPromise;
}

/** "2026-11" -> { year: 2026, month: 11 } */
function parseMonthKey(monthKey: string): MonthSelection {
  return { year: parseInt(monthKey.slice(0, 4)), month: parseInt(monthKey.slice(5, 7)) };
}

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
  const [status, setStatus] = useState<StatusMessage>(QUIET_STATUS);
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
  /* Set when HEP answers 401/403 to a data request, i.e. the cached token is dead */
  const wasHepTokenRejectedRef = useRef(false);
  const lastHepFailureRef = useRef<FriendlyError | null>(null);
  /* FusionSolar is optional, so its failures never stop the analysis — but
     without remembering why, the user only ever saw "FS —" with no next step. */
  const lastFusionSolarFailureRef = useRef<FriendlyError | null>(null);

  /* Track a cache revision counter so YearlyOverview can react to new cached data */
  const [cacheRevision, setCacheRevision] = useState(0);

  /* Bumped to (re)start the background sync: on open, when the tab becomes visible
     again, and after a manual refresh obtained fresh tokens */
  const [syncRequestCount, setSyncRequestCount] = useState(0);
  /* Non-null while the background sync is fetching months other panels need */
  const [backgroundSyncProgress, setBackgroundSyncProgress] = useState<BackgroundSyncProgress | null>(null);
  /* Month fetches in flight, keyed by month: the selected-month loader and the
     background sync share one request instead of fetching the same month twice */
  const inFlightMonthSyncsRef = useRef(new Map<string, Promise<MonthSyncResult>>());
  /* Months already fetched (or found empty) during this visit — never fetched
     again automatically, only when the user presses refresh */
  const checkedMonthKeysRef = useRef(new Set<string>());
  /* "month|login source" pairs already tried for missing FusionSolar production */
  const fusionSolarRetryKeysRef = useRef(new Set<string>());
  /* The background sync outlives renders, so it reads the month on screen from here */
  const selectedMonthKeyRef = useRef("");
  const silentHepLoginRef = useRef<SilentLoginAttempt | null>(null);
  const silentFusionSolarLoginRef = useRef<SilentLoginAttempt | null>(null);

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
        const baseUrl = `/api/weather?latitude=${config.latitude}&longitude=${config.longitude}&start_date=${startDate}&end_date=${endDate}`;
        /* An east–west roof is two planes: fetch both faces and average them */
        const isEastWestArray = orientation !== null && orientation.tiltDegrees > 0 && config.isPanelArrayEastWest;
        const faceAzimuths = (() => {
          if (orientation === null) return [];
          if (isEastWestArray) return [EAST_AZIMUTH_DEGREES, WEST_AZIMUTH_DEGREES];
          return [orientation.azimuthDegrees];
        })();
        const faceUrls = orientation === null
          ? [baseUrl]
          : faceAzimuths.map((azimuthDegrees) => `${baseUrl}&tilt=${orientation.tiltDegrees}&azimuth=${azimuthDegrees}`);
        const responses = await Promise.all(faceUrls.map((faceUrl) => fetch(faceUrl)));
        if (cancelled || responses.some((response) => !response.ok)) return;
        const faces = await Promise.all(responses.map((response) => response.json()));
        if (cancelled || faces.some((face) => !face.hourly)) return;
        const data = faces.length === 2 ? averageTiltedIrradiance(faces[0], faces[1]) : faces[0];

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
  }, [hasData, selectedMonth, config.latitude, config.longitude, config.panelTiltDegrees, config.panelAzimuthDegrees, config.isPanelArrayEastWest]);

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
      const isTokenRejected = error instanceof HttpStatusError && (error.status === 401 || error.status === 403);
      if (isTokenRejected) {
        expireCachedHepToken();
        wasHepTokenRejectedRef.current = true;
      }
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
      const station = currentConfig.fusionSolarStation;
      const loadFusionSolarMonth = async (cookie: string) => {
        const fusionSolarResponse = await fetchFusionSolarData(cookie, station, month);
        fusionSolarData = parseFusionSolarResponse(fusionSolarResponse, month);
        hasFusionSolarData = Object.keys(fusionSolarData).length > 0;
        lastFusionSolarFailureRef.current = hasFusionSolarData ? null : describeFusionSolarNoData();
      };
      try {
        await loadFusionSolarMonth(fsCookie);
      } catch (error) {
        /* FusionSolar fetch failed — continue without it, but remember why */
        lastFusionSolarFailureRef.current = describeError("fs-data", error);
        /* The cookie's local expiry is a guess; once the server rejects it, stop
           trusting it and try the session login once before giving up. */
        expireCachedFsCookie();
        const freshCookie = await loginFusionSolarSilentlyOnce();
        if (freshCookie) {
          activeFsCookieRef.current = freshCookie;
          try {
            await loadFusionSolarMonth(freshCookie);
          } catch (retryError) {
            lastFusionSolarFailureRef.current = describeError("fs-data", retryError);
          }
        }
      }
    }

    /* Panel production for days already fetched never changes. A refresh that
       cannot reach FusionSolar must not wipe it — losing production turns
       self-consumption, savings and the whole month's story into blanks. */
    if (!hasFusionSolarData) {
      const previouslyCached = await getCachedMonth(toMonthPrefix(month));
      if (previouslyCached && previouslyCached.hasFusionSolar) {
        fusionSolarData = previouslyCached.fusionSolarDaily;
        hasFusionSolarData = true;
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

  /** Login to HEP and return a fresh token, or null on failure.
      The setup wizard passes its credentials directly — state set in the same
      handler is not visible to this render's closure yet. A silent login (background
      sync) keeps the failure reason but leaves the status line alone. */
  async function loginHep(sessionCredentials: SessionCredentials = credentials, isSilent = false): Promise<string | null> {
    const hasHepCredentials = sessionCredentials.hepUsername && sessionCredentials.hepPassword;
    if (!hasHepCredentials) return null;

    if (!isSilent) setStatus({ text: "HEP prijava...", cls: "" });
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
      reportHepLoginFailure(describeError("hep-login", `HEP prijava: ${loginResult.error || "neuspjeh"}`, { status: loginResponse.status }), isSilent);
    } catch (error) {
      reportHepLoginFailure(describeError("hep-login", error), isSilent);
    }
    return null;
  }

  function reportHepLoginFailure(failure: FriendlyError, isSilent: boolean) {
    if (isSilent) {
      lastHepFailureRef.current = failure;
      return;
    }
    setHepFailure(failure);
  }

  /** Show why HEP failed and keep it, so a later fallback cannot bury the cause */
  function setHepFailure(failure: FriendlyError) {
    lastHepFailureRef.current = failure;
    setStatus(toErrorStatus(failure));
  }

  /** Login to FusionSolar and return a fresh cookie, or null on failure */
  async function loginFusionSolar(sessionCredentials: SessionCredentials = credentials, isSilent = false): Promise<string | null> {
    const latestConfig = getConfigSnapshot();
    const hasAutoLoginCredentials = sessionCredentials.fusionSolarUsername && sessionCredentials.fusionSolarPassword;
    if (!hasAutoLoginCredentials || !latestConfig.fusionSolarStation) return null;

    if (!isSilent) setStatus({ text: "FusionSolar prijava...", cls: "" });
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

  /* True when a fetch can happen without asking the user for anything: a live
     cached token, a hand-pasted token, or session credentials not yet rejected. */
  function hasBackgroundTokenSource(): boolean {
    if (getValidCachedHepToken() !== "") return true;
    if (getManualOnlyHepToken() !== "") return true;
    const hasHepCredentials = credentials.hepUsername !== "" && credentials.hepPassword !== "";
    const silentAttempt = silentHepLoginRef.current;
    const wasRejected = silentAttempt !== null
      && silentAttempt.hasFailed
      && silentAttempt.credentialsKey === buildHepCredentialsKey();
    return hasHepCredentials && !wasRejected;
  }

  /* A token pasted into Settings by someone who never logs in. Once a login has
     cached a token, config.token is only a copy of it — so an expired cached token
     means the copy is dead too and is not worth a request. */
  function getManualOnlyHepToken(): string {
    const hasNeverLoggedIn = loadCachedTokens().hepToken === "";
    return hasNeverLoggedIn ? getConfigSnapshot().token : "";
  }

  function buildHepCredentialsKey(): string {
    return `${credentials.hepUsername}\n${credentials.hepPassword}`;
  }

  /**
   * Tokens for automatic fetches. Unlike resolveTokens this never writes to the
   * status line: cached token first, then one silent login with the session
   * credentials, and null when neither exists.
   */
  function hasFusionSolarCredentials(): boolean {
    return credentials.fusionSolarUsername !== "" && credentials.fusionSolarPassword !== "";
  }

  /** One silent FusionSolar login per credential set per visit; null without credentials */
  function loginFusionSolarSilentlyOnce(): Promise<string | null> {
    if (!hasFusionSolarCredentials()) return Promise.resolve(null);
    const fusionSolarCredentialsKey = `${credentials.fusionSolarUsername}\n${credentials.fusionSolarPassword}`;
    return loginSilentlyOnce(silentFusionSolarLoginRef, fusionSolarCredentialsKey, () => loginFusionSolar(credentials, true));
  }

  /** Identifies what a FusionSolar fetch would authenticate with right now */
  function getFusionSolarSourceKey(): string {
    const cachedTokens = loadCachedTokens();
    if (cachedTokens.fsCookieExpiry > Date.now()) return `cookie:${cachedTokens.fsCookieExpiry}`;
    return `login:${credentials.fusionSolarUsername}:${credentials.fusionSolarPassword.length}`;
  }

  /* A month cached without panel production while a station is configured is
     worth one more try as soon as FusionSolar is reachable again. */
  function canFetchFusionSolar(): boolean {
    if (!getConfigSnapshot().fusionSolarStation) return false;
    return loadCachedTokens().fsCookieExpiry > Date.now() || hasFusionSolarCredentials();
  }

  async function resolveBackgroundTokens(): Promise<ActiveTokens | null> {
    const cachedTokens = loadCachedTokens();

    let hepToken = getValidCachedHepToken() || getManualOnlyHepToken();
    const hasHepCredentials = credentials.hepUsername !== "" && credentials.hepPassword !== "";
    if (!hepToken && hasHepCredentials) {
      const freshToken = await loginSilentlyOnce(silentHepLoginRef, buildHepCredentialsKey(), () => loginHep(credentials, true));
      hepToken = freshToken ?? "";
    }
    if (!hepToken) return null;

    let fsCookie = cachedTokens.fsCookieExpiry > Date.now() ? cachedTokens.fsCookie : "";
    const hasFusionSolarCredentials = credentials.fusionSolarUsername !== "" && credentials.fusionSolarPassword !== "";
    if (!fsCookie && hasFusionSolarCredentials) {
      const fusionSolarCredentialsKey = `${credentials.fusionSolarUsername}\n${credentials.fusionSolarPassword}`;
      const freshCookie = await loginSilentlyOnce(silentFusionSolarLoginRef, fusionSolarCredentialsKey, () => loginFusionSolar(credentials, true));
      fsCookie = freshCookie ?? "";
    }
    if (!fsCookie) fsCookie = getConfigSnapshot().fusionSolarCookie;

    /* Store active tokens for reuse by yearly batch loading */
    activeHepTokenRef.current = hepToken;
    activeFsCookieRef.current = fsCookie;
    return { hepToken, fsCookie };
  }

  /* Whether a month deserves an automatic fetch right now. The month in progress
     grows all day, so it goes by age; every other month is fetched at most once
     per visit, when it is missing or was cached before it was complete. */
  function shouldSyncMonth(monthKey: string, cached: CachedMonthData | null): boolean {
    const currentMonthKey = toMonthPrefix(getCurrentMonthSelection());
    /* "YYYY-MM" keys compare chronologically; HEP has nothing for future months */
    if (monthKey > currentMonthKey) return false;
    /* A month without panel production gets one try per FusionSolar login source,
       even if it was already fetched this visit — otherwise typing the FusionSolar
       login after a sync would change nothing until the next visit. */
    const isMissingFusionSolar = cached !== null && !cached.hasFusionSolar && canFetchFusionSolar();
    const fusionSolarRetryKey = `${monthKey}|${getFusionSolarSourceKey()}`;
    if (isMissingFusionSolar && !fusionSolarRetryKeysRef.current.has(fusionSolarRetryKey)) return true;
    if (cached && monthKey === currentMonthKey) {
      return Date.now() - new Date(cached.cachedAt).getTime() > CURRENT_MONTH_MAX_AGE_MS;
    }
    if (checkedMonthKeysRef.current.has(monthKey)) return false;
    return cached === null || isCachedMonthStale(cached);
  }

  async function syncMonth(month: MonthSelection): Promise<MonthSyncResult> {
    const tokens = await resolveBackgroundTokens();
    if (!tokens) {
      /* Only a login that was actually tried has a reason worth showing */
      const wasLoginTried = silentHepLoginRef.current !== null && silentHepLoginRef.current.hasFailed;
      return { outcome: "signed-out", failure: wasLoginTried ? lastHepFailureRef.current : null };
    }

    /* The store, not this render's config: a sync started renders ago must still
       use the meter and station saved since */
    wasHepTokenRejectedRef.current = false;
    const monthKeyForRetry = toMonthPrefix(month);
    fusionSolarRetryKeysRef.current.add(`${monthKeyForRetry}|${getFusionSolarSourceKey()}`);
    let fetched = await fetchAndProcessMonth(month, tokens.hepToken, tokens.fsCookie, getConfigSnapshot());
    /* A silent login during the fetch changes the source; that attempt counts too */
    fusionSolarRetryKeysRef.current.add(`${monthKeyForRetry}|${getFusionSolarSourceKey()}`);
    if (!fetched && wasHepTokenRejectedRef.current) {
      /* HEP dropped the token before our guessed expiry. It is now marked expired,
         so resolving again logs in with the session credentials if there are any;
         without them the user is simply signed out — no point retrying month after month. */
      wasHepTokenRejectedRef.current = false;
      const freshTokens = await resolveBackgroundTokens();
      if (!freshTokens) return { outcome: "signed-out", failure: null };
      fetched = await fetchAndProcessMonth(month, freshTokens.hepToken, freshTokens.fsCookie, getConfigSnapshot());
    }
    const monthKey = toMonthPrefix(month);
    if (fetched) {
      checkedMonthKeysRef.current.add(monthKey);
      /* The cache changed even if the user has moved to another month meanwhile */
      setCacheRevision((previous) => previous + 1);
      return { outcome: "fetched", data: fetched };
    }
    const failure = lastHepFailureRef.current;
    /* A failed month stays unchecked so opening it again can retry */
    if (failure) return { outcome: "failed", failure };
    checkedMonthKeysRef.current.add(monthKey);
    return { outcome: "no-data" };
  }

  /** Fetch a month automatically, joining the request if that month is already in flight */
  function syncMonthOnce(month: MonthSelection): Promise<MonthSyncResult> {
    const monthKey = toMonthPrefix(month);
    const inFlightSync = inFlightMonthSyncsRef.current.get(monthKey);
    if (inFlightSync) return inFlightSync;
    const monthSync = syncMonth(month).finally(() => {
      inFlightMonthSyncsRef.current.delete(monthKey);
    });
    inFlightMonthSyncsRef.current.set(monthKey, monthSync);
    return monthSync;
  }

  /* Put the outcome of an automatic fetch of the month on screen. Whatever was
     already shown stays: with cached data a failure is only an amber note. */
  function showSelectedMonthSyncResult(result: MonthSyncResult, month: MonthSelection, hadCachedData: boolean) {
    if (result.outcome === "fetched") {
      applyCachedData(result.data);
      /* HEP data is enough for the dashboard; a FusionSolar problem is only a warning */
      const fusionSolarWarning = result.data.hasFusionSolar ? null : lastFusionSolarFailureRef.current;
      setStatus({ ...QUIET_STATUS, warning: fusionSolarWarning });
      return;
    }
    if (result.outcome === "signed-out") {
      setStatus({ ...describeSignInNeeded(), warning: result.failure });
      return;
    }
    if (hadCachedData) {
      const failure = result.outcome === "failed" ? result.failure : describeBackgroundSyncFailure();
      setStatus({ ...QUIET_STATUS, warning: failure });
      return;
    }
    const monthLabel = `${MONTH_NAMES[month.month]} ${month.year}`;
    const failure = result.outcome === "failed" ? result.failure : describeNoDataForMonth(monthLabel);
    setStatus(toErrorStatus(failure));
  }

  /* Show the selected month from cache straight away, then fetch it behind the
     scenes when it is missing, incomplete or (for the month in progress) older
     than half an hour. An effect event so the month effect sees the latest
     credentials and config without re-running when they change. */
  const loadSelectedMonth = useEffectEvent(async (month: MonthSelection, isCancelled: () => boolean) => {
    const monthKey = toMonthPrefix(month);
    selectedMonthKeyRef.current = monthKey;
    const cached = await getCachedMonth(monthKey);
    if (isCancelled()) return;

    if (cached) {
      applyCachedData(cached);
    } else {
      /* No cache for this month — clear stale data from previous month */
      setDataset(EMPTY_DATASET);
    }

    const isFutureMonth = monthKey > toMonthPrefix(getCurrentMonthSelection());
    if (isFutureMonth) {
      setAutoFetchMonthKey(null);
      setStatus(cached ? QUIET_STATUS : { text: "Budući mjesec — podataka još nema", cls: "" });
      return;
    }
    if (!hasBackgroundTokenSource()) {
      /* Cached data stays visible; the status line only invites the user to sign in */
      setAutoFetchMonthKey(null);
      setStatus(describeSignInNeeded());
      return;
    }
    if (!shouldSyncMonth(monthKey, cached)) {
      setAutoFetchMonthKey(null);
      /* Not cached and not worth a fetch means HEP already answered "nothing" this visit */
      const monthLabel = `${MONTH_NAMES[month.month]} ${month.year}`;
      setStatus(cached ? QUIET_STATUS : toErrorStatus(describeNoDataForMonth(monthLabel)));
      return;
    }

    setAutoFetchMonthKey(monthKey);
    setStatus(QUIET_STATUS);
    const result = await syncMonthOnce(month);
    if (isCancelled()) return;
    setAutoFetchMonthKey(null);
    showSelectedMonthSyncResult(result, month, cached !== null);
  });

  /* Session credentials are typed in Settings, so leaving Settings is the moment a
     signed-out app may have become able to fetch — re-run both loaders then,
     instead of making the user press refresh. */
  const isSettingsOpen = activeView.id === "settings";

  useEffect(() => {
    let cancelled = false;
    loadSelectedMonth(selectedMonth, () => cancelled);
    return () => { cancelled = true; };
  }, [selectedMonth, isSettingsOpen]);

  /* Keep the last year cached without any button: fetch the months that are
     missing, plus months cached before they were complete (or by older processing)
     — they feed the yearly view, ROI and degradation even when never opened.
     One month at a time, newest first, so HEP never sees a burst of requests. */
  const runBackgroundSync = useEffectEvent(async (isCancelled: () => boolean) => {
    if (!hasBackgroundTokenSource()) return;
    const currentMonthIndex = toMonthIndex(getCurrentMonthSelection());
    const currentMonthKey = toMonthPrefix(fromMonthIndex(currentMonthIndex));
    const cachedKeys = await getAllCachedMonthKeys();
    if (isCancelled()) return;

    const recentMonthKeys = Array.from({ length: BACKGROUND_SYNC_MONTH_COUNT }, (_, monthsBack) =>
      toMonthPrefix(fromMonthIndex(currentMonthIndex - monthsBack)));
    const olderCachedKeys = cachedKeys.filter((cachedKey) => !recentMonthKeys.includes(cachedKey)).sort().reverse();

    const pendingMonthKeys: string[] = [];
    const missingMonthKeys = new Set<string>();
    for (const candidateKey of [...recentMonthKeys, ...olderCachedKeys]) {
      const cached = cachedKeys.includes(candidateKey) ? await getCachedMonth(candidateKey) : null;
      if (isCancelled()) return;
      if (!shouldSyncMonth(candidateKey, cached)) continue;
      pendingMonthKeys.push(candidateKey);
      if (!cached) missingMonthKeys.add(candidateKey);
    }

    /* Set once HEP has nothing for a past month: everything older predates the
       meter or the plant, so asking for it would only waste requests */
    let hasReachedStartOfHistory = false;
    for (let pendingIndex = 0; pendingIndex < pendingMonthKeys.length; pendingIndex++) {
      const pendingKey = pendingMonthKeys[pendingIndex];
      if (hasReachedStartOfHistory && missingMonthKeys.has(pendingKey)) {
        checkedMonthKeysRef.current.add(pendingKey);
        continue;
      }
      setBackgroundSyncProgress({
        completedMonths: pendingIndex,
        totalMonths: pendingMonthKeys.length,
        pendingMonthKeys: pendingMonthKeys.slice(pendingIndex),
      });

      const pendingMonth = parseMonthKey(pendingKey);
      const result = await syncMonthOnce(pendingMonth);
      /* The effect cleanup already cleared the progress */
      if (isCancelled()) return;

      const isMonthOnScreen = selectedMonthKeyRef.current === pendingKey;
      if (result.outcome === "fetched" && isMonthOnScreen) {
        showSelectedMonthSyncResult(result, pendingMonth, true);
      }
      /* The month in progress can be legitimately empty on its first days */
      if (result.outcome === "no-data" && pendingKey !== currentMonthKey) {
        hasReachedStartOfHistory = true;
      }
      if (result.outcome === "failed" || result.outcome === "signed-out") {
        /* Whatever is on screen stays; the failure is only a quiet note. The
           remaining months wait for the next visit instead of failing one by one. */
        const failure = result.failure;
        if (failure) setStatus((previous) => ({ ...previous, warning: failure }));
        break;
      }
    }
    setBackgroundSyncProgress(null);
  });

  useEffect(() => {
    let cancelled = false;
    runBackgroundSync(() => cancelled);
    return () => {
      cancelled = true;
      setBackgroundSyncProgress(null);
    };
  }, [syncRequestCount, isSettingsOpen]);

  /* Coming back to the tab after a while should show current numbers without a
     click. Only with a live token — a login is never started just because the
     tab got focus. The sync itself skips a current month younger than 30 minutes. */
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (getValidCachedHepToken() === "") return;
      setSyncRequestCount((previous) => previous + 1);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  /**
   * Resolve active tokens using this priority:
   * 1. Cached tokens from localStorage (if not expired)
   * 2. Fresh login using session credentials
   * 3. Manual tokens from config (fallback)
   */
  async function resolveTokens(): Promise<ActiveTokens | null> {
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
      /* A rejected login is an error; having nothing to log in with is only an
         invitation to sign in — whatever is cached stays on screen either way */
      const loginFailure = lastHepFailureRef.current;
      setStatus(loginFailure ? toErrorStatus(loginFailure) : describeSignInNeeded());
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

  /** Manual refresh of the month on screen — the only fetch that ignores the
      once-per-visit rule, because the user asked for it */
  async function handleAnalyze() {
    setIsLoading(true);
    /* Stale reasons from an earlier run must not leak into this one */
    lastHepFailureRef.current = null;
    lastFusionSolarFailureRef.current = null;

    const tokens = await resolveTokens();
    if (!tokens) {
      setIsLoading(false);
      return;
    }

    setStatus(QUIET_STATUS);

    let cached = await fetchAndProcessMonth(selectedMonth, tokens.hepToken, tokens.fsCookie, config);

    /* If fetch failed and we were using a cached token, it may be expired.
       Try re-login with session credentials and retry once. */
    if (!cached) {
      const freshHepToken = await loginHep();
      if (freshHepToken) {
        tokens.hepToken = freshHepToken;
        activeHepTokenRef.current = freshHepToken;
        setStatus(QUIET_STATUS);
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
    checkedMonthKeysRef.current.add(cached.monthKey);
    setCacheRevision((prev) => prev + 1);
    /* The tokens are known to work now, so months the background sync could not
       reach earlier (signed out, expired token) can be picked up */
    setSyncRequestCount((previous) => previous + 1);

    /* HEP data is enough for the dashboard; a FusionSolar problem is only a warning */
    const fusionSolarWarning = cached.hasFusionSolar ? null : lastFusionSolarFailureRef.current;
    setStatus({ ...QUIET_STATUS, warning: fusionSolarWarning });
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
      /* Setup just asked HEP for this month — the background sync must not ask again */
      checkedMonthKeysRef.current.add(toMonthPrefix(month));
    }

    setSetupLoadProgress(null);
    setCacheRevision((previous) => previous + 1);
    setIsLoading(false);

    const selectedMonthData = await getCachedMonth(toMonthPrefix(selectedMonth));
    if (selectedMonthData) {
      applyCachedData(selectedMonthData);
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

  const syncingMonthKeys = backgroundSyncProgress ? backgroundSyncProgress.pendingMonthKeys : [];
  /* The first pending key is the month the background sync is fetching right now */
  const isBackgroundSyncingSelectedMonth = syncingMonthKeys[0] === monthKey;
  const isBusy = isLoading || autoFetchMonthKey === monthKey || isBackgroundSyncingSelectedMonth;
  const syncLabel = (() => {
    /* A count only helps when several months are queued */
    if (backgroundSyncProgress && backgroundSyncProgress.totalMonths > 1) {
      return `sinkronizacija ${backgroundSyncProgress.completedMonths + 1}/${backgroundSyncProgress.totalMonths}`;
    }
    if (isBusy || backgroundSyncProgress) return "sinkronizacija…";
    return "";
  })();

  /* New users (no saved token, no session login, nothing cached for this month)
     get a guided setup instead of an empty dashboard */
  const needsSetup = isClientRendered && !config.token && !credentials.hepUsername && !hasData;
  const isSetupWizardVisible = needsSetup || setupLoadProgress !== null;
  const setupWizard = isSetupWizardVisible
    ? <SetupWizard initialConfig={config} loadProgress={setupLoadProgress} onComplete={handleSetupComplete} />
    : null;

  const monthDashboardContent = hasData && derived ? (
    <div>
      <HomeSummary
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
        forecast={forecast}
        onOpenYearlyOverview={() => handleSelectView("yearly")}
      />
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
      <div id="share-chart" className={sectionBox}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-widest text-text-dim">Dnevni pregled — svi izvori</h3>
          <ShareButton targetId="share-chart" fileName="solar-dnevni-pregled" />
        </div>
        <MainChart sortedDays={sortedDays} dailyData={dailyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
      </div>
    </div>
  ) : null;
  /* Data arrives by itself, so an empty month explains that instead of pointing at a button */
  const emptyDashboardContent = (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Nadzorna ploča</h3>
      <p className={noteText}>Za ovaj mjesec još nema podataka. Dohvaćaju se automatski čim ste prijavljeni.</p>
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
      <p className={noteText}>Za ovaj mjesec još nema podataka.</p>
    </div>
  );

  /* "Detalji mjeseca": heatmap first, then the CSV export and the daily table
     that used to live on a separate "Tablica" view. */
  const hourlyContent = hasData && derived ? (
    <>
      <HourlyProfile sortedDays={sortedDays} hourlyData={hourlyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} />
      <DataTable dailyData={dailyData} derived={derived} hasFusionSolar={hasFusionSolar} hasConsumption={hasConsumption} selectedMonth={selectedMonth} />
    </>
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Detalji mjeseca</h3>
      <p className={noteText}>Za ovaj mjesec još nema podataka.</p>
    </div>
  );

  const tariffComparisonPanel = tariffComparison
    ? <TariffComparisonPanel comparison={tariffComparison} activeTariffModel={activeTariff.tariffModel} />
    : null;
  const billEmptyMessage = hasData ? "Potrebni podaci preuzete energije." : "Za ovaj mjesec još nema podataka.";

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

  /* "Što ako": battery verdict first, then load shifting — both on one page */
  const batteryContent = hasData && hasConsumption && derived && loadShiftAnalysis ? (
    <>
      <BatterySimulator
        sortedDays={sortedDays}
        hourlyData={hourlyData}
        derived={derived}
        tariff={activeTariff}
        selectedMonth={selectedMonth}
      />
      <LoadShiftInsights
        analysis={loadShiftAnalysis}
        hasFusionSolar={hasFusionSolar}
        sortedDays={sortedDays}
        hourlyData={hourlyData}
        derived={derived}
        tariff={activeTariff}
        selectedMonth={selectedMonth}
      />
    </>
  ) : (
    <div className={sectionBox}>
      <h3 className={sectionHeading}>Što ako</h3>
      <p className={noteText}>{billEmptyMessage}</p>
    </div>
  );

  const roiEmptyMessage = (() => {
    if (!hasData) return "Za ovaj mjesec još nema podataka.";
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
     data freshness stay in reach while scrolling long panels; on phones it would
     cover too much of the screen. */
  /* During first-run setup there is nothing to analyse yet, so the picker would only distract */
  const isMonthBarVisible = activeView.dependsOnMonth && !isSetupWizardVisible;
  const monthBar = isMonthBarVisible ? (
    <div className="flex gap-x-5 gap-y-3 items-center flex-wrap py-2 z-20 bg-background/95 sm:sticky sm:top-0">
      <MonthNav monthList={monthList} selectedMonth={selectedMonth} onPickMonth={handlePickMonth} onShiftMonth={handleShiftMonth} />
      <div className="flex gap-5 items-center flex-wrap">
        {/* No big call-to-action: data syncs by itself, refresh is a quiet extra */}
        <SyncIndicator
          fetchedAt={dataset.fetchedAt}
          syncLabel={syncLabel}
          isRefreshDisabled={isBusy}
          onRefresh={handleAnalyze}
        />
        <StatusLine
          status={status}
          isLoading={isBusy}
          onOpenSettings={handleOpenSettings}
          onRetry={handleAnalyze}
        />
      </div>
    </div>
  ) : null;

  return (
    <div className="app-shell relative z-1 w-full max-w-[1100px] flex flex-col gap-4 px-4 pt-6 pb-16 sm:px-6 md:px-10 md:gap-6 md:pt-10 md:pb-20">
      <Header meter={config.meter} isSettingsOpen={activeView.id === "settings"} onOpenSettings={handleOpenSettings} />
      <TabNav activeView={activeView.id} onSelectView={handleSelectView} />
      {monthBar}

      <div id={TAB_PANEL_ID} role="tabpanel" aria-label={activeView.label}>
        <div className={activeView.id === "settings" ? "block" : "hidden"}>
          <Settings config={config} credentials={credentials} onSave={handleSaveConfig} onReset={handleResetConfig} onCredentialsChange={setCredentials} />
        </div>

        <div className={activeView.id === "dash" ? "block" : "hidden"}>{dashboardContent}</div>

        <div className={activeView.id === "yearly" ? "block" : "hidden"}>
          <YearlyOverview config={config} onLoadMonth={handleLoadMonthForYearly} onOpenMonth={handleOpenMonthFromYearly} cacheRevision={cacheRevision} syncingMonthKeys={syncingMonthKeys} />
        </div>

        <div className={activeView.id === "energy" ? "block" : "hidden"}>{energyContent}</div>
        <div className={activeView.id === "hourly" ? "block" : "hidden"}>{hourlyContent}</div>
        <div className={activeView.id === "battery" ? "block" : "hidden"}>{batteryContent}</div>
        <div className={activeView.id === "compare" ? "block" : "hidden"}>
          <MonthComparison config={config} cacheRevision={cacheRevision} />
        </div>
        <div className={activeView.id === "roi" ? "block" : "hidden"}>{roiContent}</div>
        <div className={activeView.id === "bill" ? "block" : "hidden"}>{billContent}</div>
        <div className={activeView.id === "ai" ? "block" : "hidden"}>
          <AiChat
            config={config}
            monthKey={monthKey}
            derived={derived}
            bill={bill}
            billWithoutSolar={billWithoutSolar}
            tariff={activeTariff}
            loadShift={loadShiftAnalysis}
            tariffComparison={tariffComparison}
            hasFusionSolar={hasFusionSolar}
            hasConsumption={hasConsumption}
          />
        </div>
      </div>
      <Donate />
    </div>
  );
}
