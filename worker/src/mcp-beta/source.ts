import type { RuleJson } from "../../../frontend/src/editor/rule-types.ts";
import { resolveDeviceIcon } from "../../../frontend/src/editor/device-icons.ts";
import { cardIconUrl, type CardIcon } from "../card-icons.ts";
import {
  extractCommandArgumentSchemas, normalizeCapabilityContext, trimCapabilityPresentation
} from "../capability-context.ts";
import { isRuleResponseField } from "../editor/apply-contract.ts";
import { AppError } from "../errors.ts";
import { SmartThingsClient } from "../smartthings.ts";
import { TokenStore } from "../token-store.ts";
import type { DeviceSummary, Env, RuleDetail } from "../types.ts";
import type { OptionsInput, RuleRef, PreviewDevice, PreviewSource } from "./contract.ts";
import { deviceSummary, PreviewError, previewFromSource, scanDraft, validBody } from "./preview.ts";

type Capability = Extract<OptionsInput, { kind: "capability" }>;

// Both reads are scoped by locationId. The Worker rejects a returned Rule
// with a conflicting ID or location before the device list is requested.
export async function readOriginal(client: SmartThingsClient, { locationId, ruleId }: RuleRef) {
  return originalBody(await client.getRuleDetail(locationId, ruleId));
}

export function originalBody(rule: RuleDetail) {
  const original = Object.fromEntries(Object.entries(rule).filter(([key]) => !isRuleResponseField(key))) as RuleJson;
  if (!validBody(original)) throw new PreviewError("원본 룰의 동작을 확인하지 못했습니다.");
  return { original, status: rule.status };
}

async function readLocation(client: SmartThingsClient, locationId: string) {
  const page = { complete: true };
  const locations = await client.listLocations(page);
  const location = locations.find(item => item.locationId === locationId);
  if (!location) throw new PreviewError("이 연결에서 해당 장소를 확인하지 못했습니다.");
  return { location, locations, locationsComplete: page.complete };
}

async function inventory(client: SmartThingsClient, locationId: string, appearance: boolean) {
  const deviceRead = { complete: true };
  const listed = await client.listDevices(locationId, appearance, deviceRead);
  const full = listed.filter(d => d.deviceId && (!d.locationId || d.locationId === locationId));
  // An appearance-only main component can supply a picture but must never
  // change how the existing capability check treats incomplete inventories.
  const devices = appearance ? full.map(device => {
    const components = device.components?.filter(c => c.capabilities.length);
    if (components?.length === device.components?.length) return device;
    deviceRead.complete = false;
    return { ...device, components };
  }) : full;
  return { devices, full, devicesComplete: deviceRead.complete && listed.length === devices.length };
}

// Resolve against the complete inventory before the card loses unused components
// (e.g. icemaker may rely on main). Emit only indices into the returned rows.
export function cardIcons(rows: PreviewDevice[], inventory: DeviceSummary[]): CardIcon[] {
  const byId = new Map(inventory.map(device => [device.deviceId, device]));
  const icons: CardIcon[] = [];
  rows.forEach((row, i) => {
    const device = byId.get(row.deviceId);
    row.components?.forEach(({ componentId }, j) => {
      const key = resolveDeviceIcon(device, componentId, candidate => !!cardIconUrl(candidate));
      if (key) icons.push([i, j, key]);
    });
  });
  return icons;
}

// Reuse the same authenticated, location-filtered inventory for version checks
// and any optional presentation read. Never fetch device state.
async function capability(
  client: Pick<SmartThingsClient, "getCapabilityDefinition" | "getCapabilityPresentation">,
  devices: DeviceSummary[], input: Capability
) {
  const { deviceId, componentId, capabilityId, version } = input;
  const matches = devices.filter(d => d.deviceId === deviceId);
  const parts = matches[0]?.components?.filter(c => c.componentId === componentId);
  const capabilityVersion = parts?.[0]?.capabilityVersions?.[capabilityId];
  if (matches.length !== 1 || parts?.length !== 1 || !parts[0].capabilities.includes(capabilityId) ||
      capabilityId === "." || capabilityId === ".." || !capabilityVersion || !Number.isSafeInteger(capabilityVersion) ||
      capabilityVersion < 1 || version !== undefined && version !== capabilityVersion) {
    throw new PreviewError("기기의 기능과 버전을 다시 확인하세요.");
  }
  const sameCapability = (value: Record<string, unknown>) => value && typeof value === "object" && !Array.isArray(value) &&
    (value.id === undefined || value.id === capabilityId) &&
    (value.version === undefined || value.version === capabilityVersion || value.version === String(capabilityVersion));
  const definition = await client.getCapabilityDefinition(capabilityId, capabilityVersion);
  if (!sameCapability(definition)) {
    throw new PreviewError("해당 기기의 기능 정의를 확인하지 못했습니다.");
  }
  let presentation = null;
  if (input.purpose !== "condition" &&
      extractCommandArgumentSchemas(definition).some(command => !command.sensitive && command.arguments.length)) {
    try {
      const raw = await client.getCapabilityPresentation(capabilityId, capabilityVersion);
      if (!sameCapability(raw)) throw new PreviewError("기기 기능 버전이 바뀌었습니다.");
      presentation = trimCapabilityPresentation(raw, "automationOnly");
    } catch (error) {
      // A missing presentation still permits validation against its definition.
      if (!(error instanceof AppError && error.status === 404)) throw error;
    }
  }
  return { deviceId, componentId, capabilityId, capabilityVersion, definition,
    deviceStatus: null, presentation, ...normalizeCapabilityContext(definition, null, presentation) };
}

export function workerPreviewSource(env: Env, connectionId: string, card = false): PreviewSource {
  // Recheck the connection on every tool call. Keep one client for all
  // reads in that call, never across sessions or even successive previews.
  async function clientFor({ locationId, ruleId }: { locationId: string; ruleId?: string }) {
    if (!/^[\w-]{1,256}$/.test(locationId) || (ruleId !== undefined && !/^[\w-]{1,256}$/.test(ruleId))) {
      throw new PreviewError("장소와 룰을 다시 확인하세요.");
    }
    const { pat } = await new TokenStore(env).requirePat(connectionId);
    return new SmartThingsClient(env, pat);
  }
  return {
    async preview(input) {
      const { locationId } = input;
      const client = await clientFor(input);
      const { location, locations, locationsComplete } = await readLocation(client, locationId);
      const saved = input.newRule ? null : await readOriginal(client, input);
      const original = saved?.original ?? null;
      const target = input.newRule
        ? { locationId, locationName: location.name, draftKey: input.draftKey ?? crypto.randomUUID() }
        : { locationId, locationName: location.name, ruleId: input.ruleId,
            ...(typeof saved?.status === "string" ? { status: saved.status } : {}) };
      const candidate = input.ruleJson ?? original;
      if (!candidate) throw new PreviewError("룰 초안이 필요합니다.");
      const scanned = scanDraft(locationId, candidate, original);
      // A host can render this result in a card even when it called the tool
      // through a text session. Reuse the inventory read for display metadata.
      const selection = scanned.ids.size ? await inventory(client, locationId, true) : { devices: [], full: [], devicesComplete: true };
      const { full, ...validation } = selection;
      const result = previewFromSource(input, {
        target, original, scanned, inventory: { locations, locationsComplete, ...validation }
      });
      return { ...result, icons: cardIcons(result.devices, full) };
    },
    async options(input) {
      const client = await clientFor(input);
      if (input.ruleId !== undefined) await readOriginal(client, input);
      else await readLocation(client, input.locationId);
      const { devices, full } = await inventory(client, input.locationId, card && input.kind === "devices");
      if (input.kind === "capability") return { kind: "capability", context: await capability(client, devices, input) };
      const rows = devices.map(device => deviceSummary(device));
      return { kind: "devices", devices: rows, ...(card ? { icons: cardIcons(rows, full) } : {}) };
    }
  };
}
