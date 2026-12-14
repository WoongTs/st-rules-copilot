import { z } from "zod";
import type { Icon } from "@modelcontextprotocol/sdk/types.js";
export { mcpRuleStatusChangesPaused, toolDescriptions, toolNames, toolSummaries } from "./ai-instructions";

// Only advertised during MCP discovery, never in tool results or model instructions.
export function mcpIcons(url: URL): Icon[] {
  return [{ src: url.origin + "/st-rule-copilot-256.png", mimeType: "image/png", sizes: ["256x256"] }];
}

export const locationIdSchema = z
  .string()
  .trim()
  .min(1)
  .describe("SmartThings location ID returned by listLocations.");

export const optionalLocationIdSchema = locationIdSchema
  .optional()
  .describe("Optional SmartThings location ID used to filter devices.");

export const deviceListCursorSchema = z.coerce
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER)
  .optional()
  .describe("Optional nextCursor from a previous listDevices result. Continue while hasMore is true. Use the example index only on the final page if present.");

export const ruleIdSchema = z
  .string()
  .trim()
  .min(1)
  .describe("SmartThings Rule ID shown to the user.");

// Both OAuth MCP endpoints use the editor schemas. Actions and browser cookies retain their own schemas.
export const editorId = z.string().regex(/^[\w-]{1,256}$/);
export const editorRulesSchema = z.strictObject({ locationId: editorId });
export const editorDetailSchema = editorRulesSchema.extend({ ruleId: editorId });

export const ruleJsonSchema = z
  .object({
    name: z.string().trim().min(1).describe("SmartThings Rule name."),
    actions: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .describe("SmartThings Rules actions array.")
  })
  .catchall(z.unknown());

export const targetRuleStatusSchema = z
  .enum(["Enabled", "Disabled"])
  .describe("Target SmartThings Rule status.");

export const ruleJsonReferenceCheckSchema = z.object({
  locationId: locationIdSchema,
  ruleJson: ruleJsonSchema.describe(
    "Full draft for read-only reference checks. For updates, display the saved original and this exact checked replacement as two complete JSON blocks. Recheck every edit before requesting approval."
  )
});

export const editorDiagnosticSchema = z.strictObject({
  locationId: editorId,
  ruleJson: ruleJsonSchema.describe("Standalone reference diagnosis of the supplied Rule JSON.")
});

export const createRuleConfirmedSchema = ruleJsonReferenceCheckSchema.extend({
  ruleJson: ruleJsonSchema.describe(
    "Final SmartThings Rule JSON shown to the user in chat."
  )
});

export const updateRuleConfirmedSchema = z.object({
  locationId: locationIdSchema,
  ruleId: ruleIdSchema,
  ruleJson: ruleJsonSchema.describe(
    "Exact checked replacement shown alongside the saved original and explicitly approved in chat. Include name/actions and optional sequence/timeZoneId. Omit read-only response fields."
  )
});

export const deleteRuleConfirmedSchema = z.object({
  locationId: locationIdSchema,
  ruleId: ruleIdSchema
});

export const setRuleStatusConfirmedSchema = z.object({
  locationId: locationIdSchema,
  ruleId: ruleIdSchema,
  targetStatus: targetRuleStatusSchema
});
