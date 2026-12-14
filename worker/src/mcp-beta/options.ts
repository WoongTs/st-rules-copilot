import { z } from "zod";
import type { CapabilityContext } from "../capability-context.ts";
import type { OptionsInput, OptionsResult } from "./contract.ts";
import { deviceSummary } from "./preview.ts";

const id = z.string().min(1).max(256).refine(s => s === s.trim() && !/[\p{Cc}]/u.test(s));
const version = z.number().int().positive();

// A top-level object is required by MCP's tool schema. The discriminated
// union below also rejects ambiguous requests, instead of dropping keys.
export const optionsSchema = z.strictObject({
  locationId: id, ruleId: id.optional(), draftKey: z.uuid().optional(), kind: z.enum(["devices", "capability"]),
  deviceId: id.optional(), componentId: id.optional(), capabilityId: id.optional(),
  version: version.optional(), purpose: z.enum(["command", "condition"]).optional()
});
const scope = optionsSchema.pick({ locationId: true, ruleId: true, draftKey: true });
const request = z.discriminatedUnion("kind", [
  scope.extend({ kind: z.literal("devices") }),
  optionsSchema.extend({ kind: z.literal("capability"), deviceId: id, componentId: id, capabilityId: id })
]);
export function parseOptions(raw: unknown): OptionsInput {
  const { ruleId, draftKey, ...input } = request.parse(raw);
  if (ruleId && !draftKey) return { ...input, ruleId };
  if (draftKey && !ruleId) return { ...input, draftKey };
  throw Error("편집할 룰이나 새 초안을 하나만 지정하세요.");
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown) => typeof v === "string" || typeof v === "boolean" || typeof v === "number" && Number.isFinite(v);
const scalarKeys = new Set(["type", "enum", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum",
  "multipleOf", "minLength", "maxLength", "pattern"]);

// Keep every constraint needed for validation or leave the field unsupported.
// Never pass examples, defaults, live values or nested vendor documents.
function field(schema: unknown) {
  if (!object(schema)) return null;
  const entries = Object.entries(schema).filter(([key]) => !["title", "description", "default"].includes(key));
  if (entries.some(([key, value]) => !scalarKeys.has(key) ||
    !(key === "enum" ? Array.isArray(value) && value.every(scalar) : scalar(value)))) return null;
  return Object.fromEntries(entries);
}

function displayActions(presentation: CapabilityContext["presentation"], commands: unknown) {
  const automation = presentation?.automation;
  if (!object(automation) || !Array.isArray(automation.actions) || !object(commands)) return null;
  const actions = automation.actions.flatMap(action => {
    if (!object(action) || typeof action.displayType !== "string") return [];
    const control = action[action.displayType];
    if (!object(control)) return [];
    const binding = control.command;
    const input = object(binding) ? binding : control;
    const name = object(binding) ? binding.name : binding;
    if (typeof name !== "string" || !Object.hasOwn(commands, name)) return [];
    const command = commands[name];
    if (!object(command) || command.sensitive || !Array.isArray(command.arguments)) return [];
    const alternatives = Array.isArray(input.alternatives) ? input.alternatives
      .filter(a => object(a) && scalar(a.key) && typeof a.value === "string")
      .map(({ key, value }) => ({ key, value })) : [];
    const supportedValues = typeof input.supportedValues === "string" ? input.supportedValues : undefined;
    // CommandForm consumes just the binding and labels, not the control's native styling.
    return [{ displayType: "choice", ...(typeof action.label === "string" ? { label: action.label } : {}),
      choice: { command: { name, alternatives, ...(supportedValues ? { supportedValues } : {}) } } }];
  });
  return actions.length ? { automation: { actions } } : null;
}

function definitionFor(raw: CapabilityContext["definition"], condition: boolean) {
  if (!raw) throw Error();
  const name = typeof raw.name === "string" ? { name: raw.name } : {};
  if (condition) {
    if (!object(raw.attributes)) throw Error();
    const attributes = Object.fromEntries(Object.entries(raw.attributes).map(([id, attr]) => {
      const props = object(attr) && object(attr.schema) && object(attr.schema.properties) ? attr.schema.properties : {};
      return [id, { schema: { properties: { value: field(props.value) } } }];
    }));
    return { ...name, attributes };
  }
  if (!object(raw.commands)) throw Error();
  const commands = Object.fromEntries(Object.entries(raw.commands).map(([id, command]) => {
    if (!object(command) || command.sensitive) return [id, { sensitive: true, arguments: [] }];
    if (!Array.isArray(command.arguments)) return [id, {}];
    const args = command.arguments.map(arg => object(arg) && typeof arg.name === "string" &&
      (arg.optional === undefined || typeof arg.optional === "boolean")
      ? { name: arg.name, optional: !!arg.optional, schema: field(arg.schema) } : {});
    return [id, { arguments: args }];
  }));
  return { ...name, commands };
}

// Apply exactly the same boundary to a fixture or an authenticated source.
// Nothing here forwards the source's outer HTTP response or device state.
export function editorOptions(input: OptionsInput, result: OptionsResult) {
  if (input.kind === "devices" && result.kind === "devices") {
    return { kind: "devices" as const, devices: result.devices.map(device => deviceSummary({
      ...device, capabilities: device.components?.flatMap(c => c.capabilities) ?? []
    }, device.temperatureUnit)) };
  }
  if (input.kind !== "capability" || result.kind !== "capability") throw Error();
  const { deviceId, componentId, capabilityId, capabilityVersion, definition, presentation, warnings } = result.context;
  if (input.deviceId !== deviceId || input.componentId !== componentId || input.capabilityId !== capabilityId ||
      input.version !== undefined && input.version !== capabilityVersion ||
      warnings.some(w => ["UNKNOWN_LOCATION", "UNKNOWN_DEVICE", "DEVICE_COMPONENT_MISSING", "DEVICE_CAPABILITY_MISSING"].includes(w.code))) {
    throw Error();
  }
  const condition = input.purpose === "condition";
  return { kind: "capability" as const, context: {
    deviceId, componentId, capabilityId, capabilityVersion,
    definition: definitionFor(definition, condition),
    presentation: condition ? null : displayActions(presentation, definition?.commands)
  } };
}
