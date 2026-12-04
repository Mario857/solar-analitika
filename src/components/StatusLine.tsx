"use client";

import { FriendlyError, StatusActionKind, StatusMessage, STATUS_ACTION_LABELS } from "@/lib/errorMessages";

const STATUS_COLOR_MAP: Record<string, string> = {
  err: "text-red",
  ok: "text-green",
  cached: "text-cyan",
};

interface StatusLineProps {
  status: StatusMessage;
  isLoading: boolean;
  onOpenSettings: () => void;
  onRetry: () => void;
}

interface StatusActionButtonProps {
  action: StatusActionKind | null | undefined;
  isLoading: boolean;
  onOpenSettings: () => void;
  onRetry: () => void;
}

interface TechnicalDetailProps {
  detail: string | undefined;
}

/**
 * Raw upstream text stays one click away: users never need it, but it is exactly
 * what a bug report needs (e.g. the HTTP status when HEP moves an endpoint).
 */
function TechnicalDetail({ detail }: TechnicalDetailProps) {
  if (!detail) return null;
  return (
    <details className="font-mono text-xs text-text-dim">
      <summary className="cursor-pointer select-none">Detalji</summary>
      <span className="block mt-1 break-all">{detail}</span>
    </details>
  );
}

function StatusActionButton({ action, isLoading, onOpenSettings, onRetry }: StatusActionButtonProps) {
  /* A retry while the analysis is already running would just race the first one */
  if (!action || (action === "retry" && isLoading)) return null;
  const handleClick = action === "open-settings" ? onOpenSettings : onRetry;
  return (
    <button
      type="button"
      className="font-mono text-xs text-amber underline underline-offset-2 bg-transparent border-none p-0 cursor-pointer hover:text-text-bright"
      onClick={handleClick}
    >
      {STATUS_ACTION_LABELS[action]}
    </button>
  );
}

interface StatusWarningProps {
  warning: FriendlyError | null | undefined;
  isLoading: boolean;
  onOpenSettings: () => void;
  onRetry: () => void;
}

/** Secondary problem (FusionSolar down, a failed background refresh): data is still
    on screen, so this is amber, not red */
function StatusWarning({ warning, isLoading, onOpenSettings, onRetry }: StatusWarningProps) {
  if (!warning) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap font-mono text-xs text-amber">
      <span>⚠ {warning.message}</span>
      <StatusActionButton action={warning.action} isLoading={isLoading} onOpenSettings={onOpenSettings} onRetry={onRetry} />
      <TechnicalDetail detail={warning.detail} />
    </div>
  );
}

export default function StatusLine({ status, isLoading, onOpenSettings, onRetry }: StatusLineProps) {
  const statusColorClass = STATUS_COLOR_MAP[status.cls] || "text-text-dim";

  /* Data syncs by itself and the month bar shows its own freshness and spinner, so
     this line stays empty until there is something the user should know or do. */
  const statusRow = status.text
    ? (
      <div className={`flex items-center gap-2 flex-wrap font-mono text-xs min-h-5 ${statusColorClass}`}>
        <span>{status.text}</span>
        <StatusActionButton action={status.action} isLoading={isLoading} onOpenSettings={onOpenSettings} onRetry={onRetry} />
        <TechnicalDetail detail={status.detail} />
      </div>
    )
    : null;

  return (
    <div className="flex flex-col gap-1 min-w-0" role="status" aria-live="polite">
      {statusRow}
      <StatusWarning warning={status.warning} isLoading={isLoading} onOpenSettings={onOpenSettings} onRetry={onRetry} />
    </div>
  );
}
