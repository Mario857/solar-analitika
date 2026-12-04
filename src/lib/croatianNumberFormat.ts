/**
 * Croatian number formatting for UI text: decimal comma, dot as thousands
 * separator ("1.234,56"). Formatters are cached per precision because
 * constructing Intl.NumberFormat is expensive inside render loops.
 */
const formattersByFractionDigits = new Map<number, Intl.NumberFormat>();

export function formatCroatianNumber(value: number, fractionDigits: number): string {
  let formatter = formattersByFractionDigits.get(fractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("hr-HR", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    formattersByFractionDigits.set(fractionDigits, formatter);
  }
  return formatter.format(value);
}

/**
 * Plain decimal-comma number for CSV cells: no thousands separator and an ASCII
 * minus, so Croatian Excel parses the cell as a number rather than text.
 */
export function formatCsvNumber(value: number, fractionDigits: number): string {
  return value.toFixed(fractionDigits).replace(".", ",");
}
