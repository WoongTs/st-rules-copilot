import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { normalizeCapabilityContext } from "../../../worker/src/capability-context.ts";
import type { CommandData } from "../editor/CommandForm";
import { createContextPool, type ContextTarget } from "../editor/command-context.ts";
import { failureMessage, failureReason, sameTarget, targetRef, type OptionsInput, type PreviewDevice, type PreviewResult } from "../../../worker/src/mcp-beta/contract.ts";
import { applyCardIcons, previewDevices } from "./result.ts";

export type ReadOptions = (input: OptionsInput, signal: AbortSignal) =>
  Promise<{ isError?: boolean; structuredContent?: unknown; _meta?: Record<string, unknown> }>;

const id = z.string().min(1);
const target = z.union([
  z.strictObject({ locationId: id, ruleId: id }),
  z.strictObject({ locationId: id, draftKey: z.uuid() })
]);
const fields = z.record(z.string(), z.unknown());
class LookupFailure extends Error {}
const response = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("devices"), target, devices: previewDevices }),
  z.object({ kind: z.literal("capability"), target, context: z.object({
    deviceId: id, componentId: id, capabilityId: id, capabilityVersion: z.number().int().positive(),
    definition: fields, presentation: fields.nullable()
  }) })
]);

export async function resolveOptions(read: ReadOptions, input: OptionsInput, signal: AbortSignal) {
  signal.throwIfAborted();
  const reply = await read(input, signal);
  signal.throwIfAborted();
  const reason = reply.isError && failureReason(reply);
  if (reason) throw Object.assign(new LookupFailure(failureMessage[reason]), reason === "limited" ? { status: 429 } : {});
  const data = !reply.isError && response.safeParse(reply.structuredContent);
  if (!data || !data.success || !sameTarget(data.data.target, input)) throw Error();
  const result = data.data;
  if (input.kind === "devices" && result.kind === "devices") {
    applyCardIcons(result.devices, reply._meta);
    return result;
  }
  if (input.kind !== "capability" || result.kind !== "capability") throw Error();
  const { context } = result;
  if (context.deviceId !== input.deviceId || context.componentId !== input.componentId ||
      context.capabilityId !== input.capabilityId || input.version !== undefined && context.capabilityVersion !== input.version ||
      !context.definition[input.purpose === "condition" ? "attributes" : "commands"]) throw Error();
  return { kind: result.kind, context: { ...context, deviceStatus: null,
    ...normalizeCapabilityContext(context.definition, null, context.presentation) } };
}

type Listing = { state: "ready"; rows: PreviewDevice[] } | { state: "loading" } | { state: "error"; message?: string };

// This memory belongs to a single mounted result. Opening the card, a branch
// or a JSON panel makes no calls. Each form loads only its selected capability.
export function useEditorData(result: PreviewResult, read: ReadOptions | undefined, details: boolean): CommandData {
  const { locationId, ruleId, draftKey } = result.target;
  const scope = useMemo(() => targetRef(result.target), [locationId, ruleId, draftKey]);
  const load = useMemo(() => createContextPool(async (selected: ContextTarget, _refresh, signal) => {
    if (!read || selected.locationId !== locationId) throw Error("이 환경에서는 기능을 조회할 수 없습니다.");
    try {
      const value = await resolveOptions(read, { ...selected, ...scope, kind: "capability",
        purpose: selected.purpose ?? "command" }, signal);
      if (value.kind !== "capability") throw Error();
      return value.context;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof LookupFailure) throw error;
      throw Error("선택한 기능의 정보를 확인하지 못했습니다.");
    }
  }), [read, locationId, scope]);

  const [listing, setListing] = useState<Listing>();
  const [attempt, retry] = useState(0);
  const ready = listing?.state === "ready";
  useEffect(() => {
    if (!read || !details || ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    setListing({ state: "loading" });
    resolveOptions(read, { kind: "devices", ...scope }, signal).then(value => {
      if (value.kind !== "devices" || !value.devices.length) throw Error();
      if (!signal.aborted) setListing({ state: "ready", rows: value.devices });
    }).catch(error => {
      if (!signal.aborted) setListing({ state: "error", message: error instanceof LookupFailure ? error.message : undefined });
    });
    return () => controller.abort();
  }, [details, read, ready, scope, attempt]);

  const choices = listing?.state === "ready" ? listing.rows : undefined;
  const devices = useMemo(() => {
    const rows = new Map(result.devices.map(d => [d.deviceId, d]));
    if (choices) for (const device of choices) rows.set(device.deviceId, device);
    return [...rows.values()].map(device => ({
      ...device, capabilities: [...new Set(device.components?.flatMap(c => c.capabilities) ?? [])]
    }));
  }, [result.devices, choices]);
  return {
    locationId, devices, load, display: load,
    ...(details && !ready && read ? { deviceList: {
      ...(listing?.state === "error" ? listing : { state: "loading" as const }), retry: () => retry(n => n + 1)
    } } : {})
  };
}
