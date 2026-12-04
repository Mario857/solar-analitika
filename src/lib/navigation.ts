import { MonthSelection } from "@/lib/types";

/** Leaf views — each one is a single panel on screen */
export type ViewId =
  | "dash" | "energy"
  | "hourly" | "table" | "compare" | "yearly"
  | "bill" | "roi"
  | "battery" | "optimize"
  | "ai"
  | "settings";

/** Top-level sections shown in the main tab row (settings lives behind the header gear) */
export type SectionId = "pregled" | "analiza" | "novac" | "simulacije" | "ai" | "postavke";

export interface ViewDefinition {
  id: ViewId;
  label: string;
  /** Short slug used in the URL (?view=...) */
  urlSlug: string;
  /** Whether the panel shows data for the selected month, so the month picker is relevant */
  dependsOnMonth: boolean;
}

export interface SectionDefinition {
  id: SectionId;
  label: string;
  /** First view is the default when the section is opened */
  views: ViewDefinition[];
}

export const SECTIONS: SectionDefinition[] = [
  {
    id: "pregled",
    label: "Pregled",
    views: [
      { id: "dash", label: "Nadzorna ploča", urlSlug: "nadzorna", dependsOnMonth: true },
      { id: "energy", label: "Energetski tok", urlSlug: "tok", dependsOnMonth: true },
    ],
  },
  {
    id: "analiza",
    label: "Analiza",
    views: [
      /* Also hosts the daily table and CSV export that used to be the separate "Tablica" view */
      { id: "hourly", label: "Detalji mjeseca", urlSlug: "satni", dependsOnMonth: true },
      { id: "compare", label: "Usporedba mjeseci", urlSlug: "usporedba", dependsOnMonth: false },
      { id: "yearly", label: "Godišnji pregled", urlSlug: "godisnji", dependsOnMonth: false },
    ],
  },
  {
    id: "novac",
    label: "Novac",
    views: [
      { id: "bill", label: "Račun i tarife", urlSlug: "racun", dependsOnMonth: true },
      { id: "roi", label: "Povrat investicije", urlSlug: "povrat", dependsOnMonth: true },
    ],
  },
  {
    id: "simulacije",
    label: "Što ako",
    views: [
      /* Battery simulation and load shifting answer the same question, so they share one page */
      { id: "battery", label: "Što ako", urlSlug: "sto-ako", dependsOnMonth: true },
    ],
  },
  {
    id: "ai",
    label: "AI",
    views: [{ id: "ai", label: "AI asistent", urlSlug: "ai", dependsOnMonth: false }],
  },
  {
    id: "postavke",
    label: "Postavke",
    views: [{ id: "settings", label: "Postavke", urlSlug: "postavke", dependsOnMonth: false }],
  },
];

/**
 * Slugs of views that were merged into another view. Old shared links and
 * bookmarks keep opening the page that now holds that content.
 */
const LEGACY_VIEW_SLUGS: Record<string, string> = {
  baterija: "sto-ako",
  pomak: "sto-ako",
  tablica: "satni",
};

/** Sections that appear in the main tab row; settings is reached from the header instead */
export const TAB_ROW_SECTIONS = SECTIONS.filter((section) => section.id !== "postavke");

const DEFAULT_SECTION = SECTIONS[0];

export interface NavigationState {
  section: SectionDefinition;
  view: ViewDefinition;
  /** Null when the URL names no (valid) month — callers fall back to the current month */
  month: MonthSelection | null;
}

export function findSectionForView(viewId: ViewId): SectionDefinition {
  return SECTIONS.find((section) => section.views.some((view) => view.id === viewId)) ?? DEFAULT_SECTION;
}

export function findView(viewId: ViewId): ViewDefinition {
  const section = findSectionForView(viewId);
  return section.views.find((view) => view.id === viewId) ?? section.views[0];
}

/** "2026-11" → { month: 11, year: 2026 }; anything malformed is ignored */
function parseMonthParam(rawMonth: string | null): MonthSelection | null {
  if (!rawMonth) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(rawMonth);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { month, year };
}

export function parseNavigationSearch(search: string): NavigationState {
  const params = new URLSearchParams(search);
  const section = SECTIONS.find((candidate) => candidate.id === params.get("tab")) ?? DEFAULT_SECTION;
  const requestedSlug = params.get("view") ?? "";
  const viewSlug = LEGACY_VIEW_SLUGS[requestedSlug] ?? requestedSlug;
  const view = section.views.find((candidate) => candidate.urlSlug === viewSlug) ?? section.views[0];
  return { section, view, month: parseMonthParam(params.get("month")) };
}

export function buildNavigationSearch(viewId: ViewId, month: MonthSelection): string {
  const section = findSectionForView(viewId);
  const view = findView(viewId);
  const params = new URLSearchParams();
  params.set("tab", section.id);
  /* The section's default view needs no parameter, keeping shared links short */
  if (view.id !== section.views[0].id) params.set("view", view.urlSlug);
  params.set("month", `${month.year}-${String(month.month).padStart(2, "0")}`);
  return `?${params.toString()}`;
}

/* history.pushState/replaceState fire no event, so we dispatch our own to
   notify useSyncExternalStore subscribers alongside the browser's popstate. */
const URL_CHANGE_EVENT = "solar-navigation-change";

export function subscribeToUrl(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(URL_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(URL_CHANGE_EVENT, onChange);
  };
}

export function getUrlSearchSnapshot(): string {
  return window.location.search;
}

/** The server has no URL state, so the first client render matches the defaults */
export function getServerUrlSearchSnapshot(): string {
  return "";
}

/**
 * Write navigation state to the URL. Tab changes push a history entry so the
 * back button returns to the previous tab; month steps replace it so clicking
 * through months does not flood the history.
 */
export function writeNavigationToUrl(search: string, shouldPushHistory: boolean) {
  if (search === window.location.search) return;
  const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
  if (shouldPushHistory) {
    window.history.pushState(null, "", nextUrl);
  } else {
    window.history.replaceState(null, "", nextUrl);
  }
  window.dispatchEvent(new Event(URL_CHANGE_EVENT));
}

/** Months as a single counter so shifting and range checks are plain arithmetic */
export function toMonthIndex(month: MonthSelection): number {
  return month.year * 12 + (month.month - 1);
}

export function fromMonthIndex(monthIndex: number): MonthSelection {
  return { year: Math.floor(monthIndex / 12), month: (monthIndex % 12) + 1 };
}
