/* Croatian number formatting (decimal comma, dot as thousands separator) for
   user-facing sentences. Kept in one place so every new text reads the same. */

const CROATIAN_LOCALE = "hr-HR";

export function formatNumberHr(value: number, fractionDigits: number): string {
  /* Rounding can turn a tiny negative into "-0" — show a plain zero instead */
  const roundingFactor = 10 ** fractionDigits;
  const roundedValue = Math.round(value * roundingFactor) / roundingFactor;
  const safeValue = roundedValue === 0 ? 0 : roundedValue;
  return safeValue.toLocaleString(CROATIAN_LOCALE, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

/** Exact euro amount as printed on a bill, e.g. "59,91 €" */
export function formatEurExact(value: number): string {
  return `${formatNumberHr(value, 2)} €`;
}

/** Rounded euro amount for estimates and headlines, e.g. "103 €" */
export function formatEurRounded(value: number): string {
  return `${formatNumberHr(value, 0)} €`;
}

export function formatKwhRounded(value: number): string {
  return `${formatNumberHr(value, 0)} kWh`;
}

export function formatKwhExact(value: number): string {
  return `${formatNumberHr(value, 1)} kWh`;
}

export function formatPercentRounded(value: number): string {
  return `${formatNumberHr(value, 0)} %`;
}
