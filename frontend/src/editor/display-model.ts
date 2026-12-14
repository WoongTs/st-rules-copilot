import type { RuleJson, RuleProjection } from "./draft-model.ts";
import { compileSchema } from "./command-input.ts";
import type { CommandData } from "./CommandForm";
import { displayFromContext, temperatureUnitsFor } from "./display-flow.ts";

export { deviceDisplayName, deviceNamesFor } from "./display-flow.ts";

export function displayProjection(projection: RuleProjection, rule: RuleJson, data: Pick<CommandData, "locationId" | "devices" | "display">): RuleProjection {
  return displayFromContext(projection, rule, data, compileSchema, temperatureUnitsFor(data.devices));
}
