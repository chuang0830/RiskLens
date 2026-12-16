import Decimal from "decimal.js";

export function roundDecimal(value: string): string;
export function roundDecimal(value: string | null): string | null;
export function roundDecimal(value: string | null): string | null {
  return value === null
    ? null
    : new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed();
}
