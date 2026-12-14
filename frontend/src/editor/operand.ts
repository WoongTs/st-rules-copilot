// Scalar decoding is shared by read-only projections and command editing.
// Keep JSON-schema compilation in the editor that actually validates commands.
export type Scalar = string | number | boolean;

export function decodeOperand(raw: unknown): Scalar | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const operand = raw as Record<string, unknown>;
  const keys = Object.keys(operand).filter(key => key !== "type");
  if (keys.length !== 1 || (operand.type !== undefined && operand.type !== keys[0])) return;
  const key = keys[0], value = operand[key];
  if (key === "string" && typeof value === "string" || key === "boolean" && typeof value === "boolean") return value;
  if ((key === "integer" || key === "decimal") && typeof value === "number" && Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER && (key !== "integer" || Number.isSafeInteger(value))) return value;
}
