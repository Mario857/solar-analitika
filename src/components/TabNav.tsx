"use client";

import { KeyboardEvent } from "react";
import { TAB_ROW_SECTIONS, SectionDefinition, ViewId, findSectionForView } from "@/lib/navigation";

/** Shared id so every tab can point at the single panel region it controls */
export const TAB_PANEL_ID = "main-tab-panel";

interface TabNavProps {
  activeView: ViewId;
  onSelectView: (viewId: ViewId) => void;
}

interface TabButtonListProps {
  ariaLabel: string;
  items: { id: string; label: string }[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Visual weight: main sections vs the secondary sub-tab row */
  variant: "primary" | "secondary";
}

const BASE_TAB_CLASS = "font-mono font-medium rounded-sm border cursor-pointer whitespace-nowrap transition-all duration-150 focus-visible:outline-2 focus-visible:outline-amber focus-visible:outline-offset-2";
const VARIANT_CLASS = {
  primary: "text-sm px-4 py-2 border-border bg-transparent text-text-dim hover:text-text hover:border-border-accent",
  secondary: "text-xs px-3 py-1 border-transparent bg-transparent text-text-dim hover:text-text",
};
const ACTIVE_VARIANT_CLASS = {
  primary: " bg-amber! text-background! border-amber! font-bold!",
  secondary: " bg-surface-2! text-amber! border-border-accent! font-semibold!",
};

/**
 * One row of tabs. Rows wrap instead of scrolling because scrollbars are hidden
 * globally — a clipped, scroll-only row would hide tabs with no visual hint.
 * Arrow keys move between tabs (roving tabindex), per the WAI-ARIA tabs pattern.
 */
function TabButtonList({ ariaLabel, items, activeId, onSelect, variant }: TabButtonListProps) {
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
    <div role="tablist" aria-label={ariaLabel} className="flex flex-wrap gap-1.5" onKeyDown={handleKeyDown}>
      {items.map((item, itemIndex) => {
        const isActive = item.id === activeId;
        /* With nothing selected (e.g. settings open) the first tab stays reachable by Tab key */
        const isFocusable = isActive || (!hasActiveItem && itemIndex === 0);
        const activeClass = isActive ? ACTIVE_VARIANT_CLASS[variant] : "";
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={TAB_PANEL_ID}
            tabIndex={isFocusable ? 0 : -1}
            className={`${BASE_TAB_CLASS} ${VARIANT_CLASS[variant]}${activeClass}`}
            onClick={() => onSelect(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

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
  const subTabRow = subTabSection
    ? (
      <TabButtonList
        ariaLabel={`${subTabSection.label} — prikazi`}
        items={subTabSection.views}
        activeId={activeView}
        onSelect={handleSelectView}
        variant="secondary"
      />
    )
    : null;

  return (
    <nav aria-label="Glavna navigacija" className="flex flex-col gap-2">
      <TabButtonList
        ariaLabel="Odjeljci"
        items={TAB_ROW_SECTIONS}
        activeId={activeSection.id}
        onSelect={handleSelectSection}
        variant="primary"
      />
      {subTabRow}
    </nav>
  );
}
