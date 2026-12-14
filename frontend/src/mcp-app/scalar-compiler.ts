import type { CompileSchema } from "../editor/command-fields.ts";

const annotations = new Set(["type", "title", "description", "default", "enum"]);
const bounds = new Set(["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]);
const lengths = new Set(["minLength", "maxLength"]);

function unsupported(): never {
  throw new Error("카드에서 확인할 수 없는 값 형식입니다.");
}

// The host disallows unsafe-eval. Interpret only these normalized scalar constraints.
// Reject unknown keywords, including patterns, instead of silently dropping a check.
export const compileScalar: CompileSchema = schema => {
  const kind = schema.type;
  const numeric = kind === "number" || kind === "integer";
  if (!numeric && kind !== "string" && kind !== "boolean") unsupported();
  const acceptsType = (value: unknown) => numeric
    ? typeof value === "number" && Number.isFinite(value) && (kind !== "integer" || Number.isSafeInteger(value))
    : typeof value === kind;
  for (const [key, value] of Object.entries(schema)) {
    if (annotations.has(key)) {
      if ((key === "title" || key === "description") && typeof value !== "string") unsupported();
      if (key === "enum" && (!Array.isArray(value) || !value.length || !value.every(acceptsType) ||
        new Set(value).size !== value.length)) unsupported();
    } else if (numeric && bounds.has(key)) {
      if (typeof value !== "number" || !Number.isFinite(value) || (key === "multipleOf" && value <= 0)) unsupported();
    } else if (kind === "string" && lengths.has(key)) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) unsupported();
    } else unsupported();
  }
  const options = Array.isArray(schema.enum) ? new Set(schema.enum) : null;
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, minLength, maxLength } = schema;
  return value => {
    if (!acceptsType(value) || (options && !options.has(value))) return false;
    if (typeof value === "number") {
      return (typeof minimum !== "number" || value >= minimum) &&
        (typeof maximum !== "number" || value <= maximum) &&
        (typeof exclusiveMinimum !== "number" || value > exclusiveMinimum) &&
        (typeof exclusiveMaximum !== "number" || value < exclusiveMaximum) &&
        (typeof multipleOf !== "number" || Number.isInteger(value / multipleOf));
    }
    if (typeof value === "string") {
      const length = [...value].length;
      return (typeof minLength !== "number" || length >= minLength) &&
        (typeof maxLength !== "number" || length <= maxLength);
    }
    return true;
  };
};
