"use client";

interface HeaderProps {
  meter: string;
  isSettingsOpen: boolean;
  onOpenSettings: () => void;
}

export default function Header({ meter, isSettingsOpen, onOpenSettings }: HeaderProps) {
  const settingsButtonStateClass = isSettingsOpen
    ? "border-amber text-amber bg-surface-2"
    : "border-border text-text-dim bg-transparent hover:text-amber hover:border-amber";

  /* No badge before a meter is configured — "OMM" alone reads as broken.
     OMM = obračunsko mjerno mjesto, the HEP metering point number.
     Phones show it as a quiet line under the title; from sm up it is a badge beside the gear. */
  const meterLine = meter
    ? <span className="block font-mono text-xs text-text-dim leading-tight truncate sm:hidden">OMM {meter}</span>
    : null;
  const meterBadge = meter
    ? <span className="hidden sm:inline font-mono text-xs text-text-dim bg-surface-2 px-3 py-1.5 rounded-2xl border border-border">OMM {meter}</span>
    : null;

  return (
    <header className="flex items-center justify-between gap-3 sm:gap-5">
      <div className="flex items-center gap-3 min-w-0 sm:gap-4">
        <img src="/icons/icon.svg" alt="" width={40} height={40} className="rounded-lg w-9 h-9 shrink-0 sm:w-10 sm:h-10" />
        <div className="min-w-0">
          <h1 className="type-page-title truncate">
            <b className="text-amber">Solar</b> Analitika
          </h1>
          {meterLine}
        </div>
      </div>
      <div className="flex gap-3 items-center shrink-0">
        {meterBadge}
        <button
          type="button"
          aria-label="Postavke"
          aria-pressed={isSettingsOpen}
          title="Postavke"
          className={`flex items-center justify-center w-11 h-11 rounded-full border cursor-pointer transition-all duration-150 ${settingsButtonStateClass}`}
          onClick={onOpenSettings}
        >
          {/* Gear icon (Feather "settings"), inline so no icon library is needed */}
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>
    </header>
  );
}
