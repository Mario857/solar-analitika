"use client";

import { HomeAlert } from "@/lib/alerts";

/** Shows only when something needs attention — an empty list renders nothing at all */
export default function HomeAlertLine({ alerts }: { alerts: HomeAlert[] }) {
  if (alerts.length === 0) return null;

  return (
    <div role="status" className="border border-amber/40 bg-amber/10 rounded-default px-4 py-2.5 mb-3 flex gap-3 items-baseline">
      <span className="font-mono text-xs font-bold uppercase tracking-wider text-amber shrink-0">Provjerite</span>
      <div className="text-xs leading-relaxed text-text">
        {alerts.map((alert) => <p key={alert.kind}>{alert.message}</p>)}
      </div>
    </div>
  );
}
