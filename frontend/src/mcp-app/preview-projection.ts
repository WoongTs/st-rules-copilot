import { projectRule, type RuleJson } from "../editor/draft-model.ts";
import { deviceNamesFor, displayFlow, displayFromContext, temperatureUnitsFor } from "../editor/display-flow.ts";
import type { CommandData } from "../editor/CommandForm";
import { compileScalar } from "./scalar-compiler.ts";
import type { PreviewDevice } from "../../../worker/src/mcp-beta/contract.ts";

// A command or temperature should read the same in the card and in the chat.
// No additional metadata is fetched to produce a label.
export function previewProjection(devices: PreviewDevice[], data?: Pick<CommandData, "locationId" | "display" | "devices">) {
  const names = deviceNamesFor(devices.map(d => ({ ...d, capabilities: [] })));
  const unit = temperatureUnitsFor(devices);
  return (body: RuleJson) => {
    const raw = projectRule(body, { deviceNames: names });
    return data ? displayFromContext(raw, body, data, compileScalar, unit)
      : displayFlow(raw, body, undefined, unit, id => Object.hasOwn(names, id) ? names[id] : undefined);
  };
}
