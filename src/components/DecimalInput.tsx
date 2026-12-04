"use client";

import { useState } from "react";

interface DecimalInputProps {
  id: string;
  value: number;
  onValueChange: (value: number) => void;
  className: string;
  describedById?: string;
  placeholder?: string;
  /** Show an empty field instead of "0" so the placeholder hints at the expected value */
  isZeroShownEmpty?: boolean;
}

/* Tariff prices have up to 6 decimals; more than that is floating-point noise
   (e.g. 0.07305900000000001) and only makes the field harder to read. */
const MAX_DISPLAY_DECIMALS = 6;

function formatDecimal(value: number, isZeroShownEmpty: boolean): string {
  if (isZeroShownEmpty && value === 0) return "";
  return String(Number(value.toFixed(MAX_DISPLAY_DECIMALS)));
}

/* Croatian users type a decimal comma ("0,073"), so accept both separators. */
function parseDecimal(text: string): number {
  return Number(text.trim().replace(",", "."));
}

/**
 * Numeric text field that keeps the raw text while the user is typing.
 * A controlled number input would collapse partial values like "0," or "-"
 * to 0 mid-keystroke; here only complete numbers are committed upstream,
 * and the tidy formatted value is shown again once the field loses focus.
 */
export default function DecimalInput({
  id,
  value,
  onValueChange,
  className,
  describedById,
  placeholder,
  isZeroShownEmpty = false,
}: DecimalInputProps) {
  const [draftText, setDraftText] = useState<string | null>(null);
  const displayedText = draftText ?? formatDecimal(value, isZeroShownEmpty);

  const handleChange = (text: string) => {
    setDraftText(text);
    /* An emptied price field is usually mid-edit, not a real 0 € — keep the last
       value (restored on blur) unless empty is a meaningful "not set" state. */
    if (text.trim() === "" && !isZeroShownEmpty) return;
    const parsedValue = parseDecimal(text);
    if (Number.isFinite(parsedValue)) onValueChange(parsedValue);
  };

  return (
    <input
      id={id}
      className={className}
      type="text"
      inputMode="decimal"
      value={displayedText}
      onChange={(event) => handleChange(event.target.value)}
      onBlur={() => setDraftText(null)}
      aria-describedby={describedById}
      placeholder={placeholder}
    />
  );
}
