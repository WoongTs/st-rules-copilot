import { DURATION_UNIT_LABELS } from "./rule-types.ts";

// Format only for reading. Numeric inputs and JSON keep their original unit.
export function durationText(value: number, unit: string): string {
  if (unit === "Minute" && Number.isSafeInteger(value) && value >= 60) {
    const minutes = value % 60;
    return Math.floor(value / 60) + "시간" + (minutes ? " " + minutes + "분" : "");
  }
  return String(value) + (DURATION_UNIT_LABELS[unit] ?? unit);
}
