"use client";

import { useState } from "react";

const IBAN = "HR7124020063208975836";
const COPIED_FEEDBACK_MS = 2000;

interface DonateProps {
  iban?: string;
}

/* Rendered as a quiet footer line at the bottom of the page so it never competes with the dashboard */
export default function Donate({ iban = IBAN }: DonateProps) {
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(iban);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), COPIED_FEEDBACK_MS);
  };

  const copyLabel = isCopied ? "Kopirano!" : "Kopiraj";

  return (
    <footer className="flex items-center justify-center gap-x-2 gap-y-1 flex-wrap border-t border-border pt-3 font-mono text-xs text-text-dim">
      {/* The full sentence would wrap to three lines on a phone, so it gets a short form there */}
      <span className="hidden sm:inline">Solar Analitika je besplatna — podržite razvoj donacijom:</span>
      <span className="sm:hidden">Donacije:</span>
      <span className="flex items-center gap-2">
        <span className="hidden sm:inline">IBAN</span>
        <code className="text-text bg-surface-2 px-1.5 py-0.5 rounded-sm select-all">{iban}</code>
        <button
          type="button"
          onClick={handleCopy}
          aria-live="polite"
          className="tap-target text-text-dim bg-transparent px-1.5 py-0.5 rounded-sm border border-border cursor-pointer transition-colors duration-150 hover:text-text hover:border-text-dim"
        >
          {copyLabel}
        </button>
      </span>
    </footer>
  );
}
