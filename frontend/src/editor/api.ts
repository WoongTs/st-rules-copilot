import {
  ApiError,
  listDevices,
  listLocations,
  listRules
} from "../api/client";
import type {
  ApiErrorBody,
  DeviceSummary,
  LocationSummary,
  RuleSummary
} from "../types";
import type { RuleJson } from "./draft-model";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { ContextTarget } from "./command-context";

export type ListedRule = RuleSummary & { status?: string; iconTarget?: { deviceId: string; componentId: string } };

export interface RuleReader {
  context: (target: ContextTarget, statusOnly: boolean, signal: AbortSignal) => Promise<CapabilityContext>;
  locations: () => Promise<LocationSummary[]>;
  devices: (locationId: string) => Promise<DeviceSummary[]>;
  rules: (locationId: string) => Promise<ListedRule[]>;
  detail: (locationId: string, ruleId: string, signal: AbortSignal) => Promise<RuleJson>;
}

export const smartThingsReader: RuleReader = {
  async context(target, statusOnly, signal) {
    const query = new URLSearchParams({ locationId: target.locationId, deviceId: target.deviceId,
      capabilityId: target.capabilityId, componentId: target.componentId, statusOnly: String(statusOnly), purpose:target.purpose ?? "command" });
    if (target.version !== undefined) query.set("capabilityVersion", String(target.version));
    const response = await fetch(`/api/editor/capability-context?${query}`, { credentials: "same-origin", cache: "no-store", signal });
    const body = await response.json();
    if (!response.ok || isApiErrorBody(body)) throw new ApiError(response.status, isApiErrorBody(body) ? body : null);
    const context = body.context;
    if (!body.ok || !context || context.deviceId !== target.deviceId || context.componentId !== target.componentId ||
      context.capabilityId !== target.capabilityId || (target.version !== undefined && target.version !== context.capabilityVersion)) {
      throw new Error("선택한 기능과 조회 결과가 일치하지 않습니다.");
    }
    return context;
  },
  async locations() {
    return (await listLocations()).locations;
  },
  async devices(locationId) {
    return (await listDevices(locationId)).devices;
  },
  async rules(locationId) {
    return (await listRules(locationId)).rules.filter((rule) => rule.id);
  },
  async detail(locationId, ruleId, signal) {
    const query = new URLSearchParams({ locationId });
    const response = await fetch(`/api/smartthings/rules/${encodeURIComponent(ruleId)}?${query}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || isApiErrorBody(body)) {
      throw new ApiError(response.status, isApiErrorBody(body) ? body : null);
    }
    if (!isObject(body) || body.ok !== true || !isObject(body.rule)
      || body.rule.id !== ruleId || body.rule.locationId !== locationId) {
      throw new Error("요청한 위치와 Rule에 맞는 상세 정보를 받지 못했습니다.");
    }
    return body.rule as RuleJson;
  }
};

export function isConnectionError(error: unknown): boolean {
  return error instanceof ApiError && (
    error.status === 401
    || error.code === "MISSING_SESSION"
    || error.code === "SMARTTHINGS_PAT_EXPIRED"
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return isObject(value) && value.ok === false && typeof value.code === "string"
    && typeof value.messageForUser === "string";
}
