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

  /* No badge before a meter is configured — "OMM" alone reads as broken */
  const meterBadge = meter
    ? <span className="font-mono text-xs text-text-dim bg-surface-2 px-3 py-1.5 rounded-2xl border border-border">OMM {meter}</span>
    : null;

  return (
    <div className="flex items-center justify-between flex-wrap gap-5">
      <div className="flex items-center gap-4">
        <img src="/icons/icon.svg" alt="Solar Analitika" width={40} height={40} className="rounded-lg" />
        <h1 className="text-xl sm:text-2xl font-bold text-text-bright">
          <b className="text-amber">Solar</b> Analitika
        </h1>
      </div>
      <div className="flex gap-3 items-center flex-wrap">
        {meterBadge}
        <button
          type="button"
          aria-label="Postavke"
          aria-pressed={isSettingsOpen}
          title="Postavke"
          className={`flex items-center justify-center w-9 h-9 rounded-full border cursor-pointer transition-all duration-150 focus-visible:outline-2 focus-visible:outline-amber focus-visible:outline-offset-2 ${settingsButtonStateClass}`}
          onClick={onOpenSettings}
        >
          {/* Gear icon (Feather "settings"), inline so no icon library is needed */}
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
