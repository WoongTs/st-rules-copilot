// The regular web editor can compile validated scalar schemas with Ajv.
import Ajv from "ajv";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import { commandChoices as choices, fieldFor as field, type CompileSchema } from "./command-fields.ts";

export { decodeOperand, encodeInputs, type CommandChoice, type Field, type InputValue, type Scalar } from "./command-fields.ts";

const ajv = new Ajv({ strict: true, logger: false, addUsedSchema: false });
export const compileSchema: CompileSchema = schema => {
  const validate = ajv.compile(schema);
  ajv.removeSchema(schema);
  return validate;
};

export function fieldFor(name: string, optional: boolean, source: unknown, code: string) {
  return field(name, optional, source, code, compileSchema);
}

export function commandChoices(context: CapabilityContext) {
  return choices(context, compileSchema);
}
