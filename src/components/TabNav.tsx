"use client";

import { KeyboardEvent, ReactNode, useEffect, useRef, useState } from "react";
import { TAB_ROW_SECTIONS, SectionDefinition, ViewId, findSectionForView } from "@/lib/navigation";

/** Shared id so every tab can point at the single panel region it controls */
export const TAB_PANEL_ID = "main-tab-panel";

interface TabNavProps {
  activeView: ViewId;
  onSelectView: (viewId: ViewId) => void;
}

interface TabItem {
  id: string;
  label: string;
  /** Only the main sections carry an icon (shown in the phone bottom bar) */
  icon?: ReactNode;
}

interface TabButtonListProps {
  ariaLabel: string;
  items: TabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Main sections (bottom bar on phones) vs the views inside a section (segmented control on phones) */
  variant: "section" | "view";
}

interface ScrollEdges {
  hasHiddenStart: boolean;
  hasHiddenEnd: boolean;
}

/* All layout lives in globals.css (.section-tabs / .view-tabs) because the same
   markup is a top tab row on desktop and a bottom bar + segmented control on phones. */
const LIST_CLASS = { section: "section-tabs", view: "view-tabs" };
const TAB_CLASS = { section: "section-tab", view: "view-tab" };

/* Sub-pixel rounding can leave scrollLeft a hair short of the true end */
const SCROLL_EDGE_TOLERANCE_PX = 2;
/* Scroll slightly past the selected tab so the row's own padding is revealed and
   the first/last tab really reaches the edge (which also clears the fade) */
const ACTIVE_TAB_SCROLL_MARGIN_PX = 6;

/**
 * Icons for the phone bottom bar, matched to sections by position so the list
 * of sections can change without touching this file. Positions beyond the list
 * get GENERIC_SECTION_ICON. Inline SVG paths — no icon library needed.
 */
const SECTION_ICONS_BY_POSITION: ReactNode[] = [
  /* Dashboard tiles */
  <path key="tiles" d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z" />,
  /* Bar chart */
  <path key="bars" d="M3 21h18M6 21V11M12 21V4M18 21v-7" />,
  /* Euro coin */
  <g key="coin">
    <circle cx="12" cy="12" r="9" />
    <path d="M15.5 8.6a4.4 4.4 0 1 0 0 6.8M7 11h6M7 13.4h5" />
  </g>,
  /* Sliders — "what if" adjustments */
  <g key="sliders">
    <path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h10M18 18h2" />
    <circle cx="14" cy="6" r="2" />
    <circle cx="8" cy="12" r="2" />
    <circle cx="16" cy="18" r="2" />
  </g>,
  /* Sparkles — assistant */
  <path key="sparkles" d="M11 4l1.8 4.7L17.5 10.5l-4.7 1.8L11 17l-1.8-4.7L4.5 10.5l4.7-1.8zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />,
];

const GENERIC_SECTION_ICON: ReactNode = (
  <g>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="1.5" />
  </g>
);

function buildSectionIcon(sectionPosition: number): ReactNode {
  const iconShape = SECTION_ICONS_BY_POSITION[sectionPosition] ?? GENERIC_SECTION_ICON;
  return (
    <svg className="section-tab-icon" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {iconShape}
    </svg>
  );
}

/**
 * One row of tabs. On desktop rows wrap instead of scrolling because scrollbars
 * are hidden globally. On phones the view row scrolls sideways when it does not
 * fit, with faded edges as the hint that more tabs exist.
 * Arrow keys move between tabs (roving tabindex), per the WAI-ARIA tabs pattern.
 */
function TabButtonList({ ariaLabel, items, activeId, onSelect, variant }: TabButtonListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollEdges, setScrollEdges] = useState<ScrollEdges>({ hasHiddenStart: false, hasHiddenEnd: false });

  function updateScrollEdges() {
    const list = listRef.current;
    if (!list) return;
    const hasHiddenStart = list.scrollLeft > SCROLL_EDGE_TOLERANCE_PX;
    const hasHiddenEnd = list.scrollLeft + list.clientWidth < list.scrollWidth - SCROLL_EDGE_TOLERANCE_PX;
    setScrollEdges((previous) => {
      const isUnchanged = previous.hasHiddenStart === hasHiddenStart && previous.hasHiddenEnd === hasHiddenEnd;
      return isUnchanged ? previous : { hasHiddenStart, hasHiddenEnd };
    });
  }

  /* The observer also reports the initial size, so the edges are measured on mount */
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const resizeObserver = new ResizeObserver(updateScrollEdges);
    resizeObserver.observe(list);
    return () => resizeObserver.disconnect();
  }, []);

  /* Keep the selected tab in view when the row scrolls. scrollLeft is set by hand
     because scrollIntoView could also move the page vertically. */
  useEffect(() => {
    const list = listRef.current;
    const activeTab = list?.querySelector<HTMLElement>("[role='tab'][aria-selected='true']");
    if (!list || !activeTab) return;
    const tabStart = activeTab.offsetLeft;
    const tabEnd = tabStart + activeTab.offsetWidth;
    if (tabStart < list.scrollLeft) list.scrollLeft = tabStart - ACTIVE_TAB_SCROLL_MARGIN_PX;
    if (tabEnd > list.scrollLeft + list.clientWidth) list.scrollLeft = tabEnd - list.clientWidth + ACTIVE_TAB_SCROLL_MARGIN_PX;
  }, [activeId]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keyOffsets: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };
    const offset = keyOffsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const currentIndex = items.findIndex((item) => item.id === activeId);
    const nextIndex = (currentIndex + offset + items.length) % items.length;
    onSelect(items[nextIndex].id);
    const tabButtons = event.currentTarget.querySelectorAll<HTMLButtonElement>("[role='tab']");
    tabButtons[nextIndex]?.focus();
  }

  const hasActiveItem = items.some((item) => item.id === activeId);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={LIST_CLASS[variant]}
      data-hidden-start={scrollEdges.hasHiddenStart}
      data-hidden-end={scrollEdges.hasHiddenEnd}
      onKeyDown={handleKeyDown}
      onScroll={updateScrollEdges}
    >
      {items.map((item, itemIndex) => {
        const isActive = item.id === activeId;
        /* With nothing selected (e.g. settings open) the first tab stays reachable by Tab key */
        const isFocusable = isActive || (!hasActiveItem && itemIndex === 0);
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={TAB_PANEL_ID}
            tabIndex={isFocusable ? 0 : -1}
            className={TAB_CLASS[variant]}
            onClick={() => onSelect(item.id)}
          >
            {item.icon}
            <span className="tab-label">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const SECTION_TAB_ITEMS: TabItem[] = TAB_ROW_SECTIONS.map((section, sectionPosition) => ({
  id: section.id,
  label: section.label,
  icon: buildSectionIcon(sectionPosition),
}));

export default function TabNav({ activeView, onSelectView }: TabNavProps) {
  const activeSection = findSectionForView(activeView);

  function handleSelectSection(sectionId: string) {
    const section = TAB_ROW_SECTIONS.find((candidate) => candidate.id === sectionId);
    if (section) onSelectView(section.views[0].id);
  }

  function handleSelectView(viewId: string) {
    const view = activeSection.views.find((candidate) => candidate.id === viewId);
    if (view) onSelectView(view.id);
  }

  /* Single-view sections (AI) and settings need no secondary row */
  const subTabSection: SectionDefinition | null = activeSection.views.length > 1 ? activeSection : null;
  /* Keyed by section so the scroll position and edge fades start fresh for each section's views */
  const subTabRow = subTabSection
    ? (
      <TabButtonList
        key={subTabSection.id}
        ariaLabel={`${subTabSection.label} — prikazi`}
        items={subTabSection.views}
        activeId={activeView}
        onSelect={handleSelectView}
        variant="view"
      />
    )
    : null;

  return (
    <nav aria-label="Glavna navigacija" className="flex flex-col gap-2">
      <TabButtonList
        ariaLabel="Odjeljci"
        items={SECTION_TAB_ITEMS}
        activeId={activeSection.id}
        onSelect={handleSelectSection}
        variant="section"
      />
      {subTabRow}
    </nav>
  );
}
