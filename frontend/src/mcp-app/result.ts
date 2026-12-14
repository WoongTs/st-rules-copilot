import { z } from "zod"
import { stableJson } from "../editor/apply-contract.ts"
import type { OriginalView, PreviewDevice, PreviewResult } from "../../../worker/src/mcp-beta/contract.ts"
import { CARD_ICONS, cardIconUrl } from "../../../worker/src/card-icons.ts"
import type { RuleJson } from "../editor/rule-types.ts"

// Only a completed, versioned tool response may populate the editor.
// Do not let validation coerce or rebuild the two rule objects.
function isRule(x: unknown): x is RuleJson {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false
  const rule = x as Record<string, unknown>
  if (typeof rule.name !== "string" || !rule.name.trim() || !Array.isArray(rule.actions)) return false
  if (!rule.actions.length || !rule.actions.every(action =>
    action !== null && typeof action === "object" && !Array.isArray(action))) return false
  let remaining = 50_000
  function valid(value: unknown, depth: number): boolean {
    if (--remaining < 0 || depth > 78) return false
    if (value === null || typeof value === "string" || typeof value === "boolean") return true
    if (typeof value === "number") return Number.isFinite(value)
    if (typeof value !== "object") return false
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return false
    return Object.values(value).every(item => valid(item, depth + 1))
  }
  return valid(rule, 0)
}

const label = z.string().min(1)
export const previewDevices = z.array(z.object({
  deviceId: label, label, roomName: label.optional(), temperatureUnit: z.enum(["°C", "°F"]).optional(),
  components: z.array(z.object({
    componentId: label, capabilities: z.array(label),
    capabilityVersions: z.record(label, z.number().int().positive()).optional()
  })).optional()
})).refine(devices => new Set(devices.map(d => d.deviceId)).size === devices.length)
const issue = z.object({ path: label, message: label, suggestedPath: label.optional() })
const rule = z.custom<RuleJson>(isRule)
const basis = z.enum(["original", "unchanged"] satisfies OriginalView[])
const preview = z.object({
  view: basis.optional(), // Older cached results sent only the original in these two cases.
  schemaVersion: z.literal(1),
  target: z.union([
    z.strictObject({ locationId: label, ruleId: label, locationName: label.optional(), status: label.optional() }),
    z.strictObject({ locationId: label, draftKey: z.uuid(), locationName: label.optional() })
  ]),
  original: rule.nullable(),
  checked: rule.optional(),
  check: z.object({
    basis: basis.optional(), referencesOk: z.boolean(), errors: z.array(issue), notices: z.array(issue)
  }).refine(check => check.referencesOk === (check.errors.length === 0)),
  devices: previewDevices
}).refine(value => ("draftKey" in value.target) === (value.original === null))

// Only decorate the validated, newly parsed rows. Invalid or absent display
// metadata must not block the editor or create arbitrary network requests.
export function applyCardIcons(devices: PreviewDevice[], meta?: Record<string, unknown>) {
  const icons = meta?.[CARD_ICONS]
  if (!Array.isArray(icons)) return
  for (const tuple of icons) {
    if (!Array.isArray(tuple) || tuple.length !== 3) continue
    const [i, j, key] = tuple
    if (!Number.isSafeInteger(i) || !Number.isSafeInteger(j) || !cardIconUrl(key)) continue
    const component = devices[i]?.components?.[j]
    if (component) component.iconKey = key
  }
}

export function readResult(value: unknown, forRecheck = false, meta?: Record<string, unknown>): PreviewResult | undefined {
  const parsed = preview.safeParse(value)
  if (!parsed.success) return
  const { view, checked, ...base } = parsed.data
  applyCardIcons(base.devices, meta)
  // A saved Rule can populate the editor, but cannot verify a card edit.
  if (forRecheck && (view ?? base.check.basis) === "original") return
  if (view) {
    if (base.check.basis || checked || !base.original) return
    return { ...base, checked: base.original }
  }
  if (!checked || (base.check.basis && (!base.original || stableJson(base.original) !== stableJson(checked)))) return
  return { ...base, checked }
}
