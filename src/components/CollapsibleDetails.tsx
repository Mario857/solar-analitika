"use client";

import { ReactNode, useState } from "react";

interface CollapsibleDetailsProps {
  summaryLabel: string;
  children: ReactNode;
}

/**
 * Collapsed-by-default <details> for secondary content. Children mount only
 * while open: Chart.js measures its container on mount, so a chart created
 * inside a closed (zero-size) <details> would render blank.
 */
export default function CollapsibleDetails({ summaryLabel, children }: CollapsibleDetailsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const openContent = isOpen ? <div className="p-3 sm:p-4 border-t border-border">{children}</div> : null;

  return (
    <details
      className="mt-4 border border-border rounded-sm"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className="flex items-center min-h-10 px-3 py-2 cursor-pointer hover:bg-surface-2 font-mono text-xs text-text">
        {summaryLabel}
      </summary>
      {openContent}
    </details>
  );
}
