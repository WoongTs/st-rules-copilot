import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import type { RuleJson } from "../../../frontend/src/editor/rule-types.ts";
import { isRuleResponseField } from "../editor/apply-contract.ts";
import {
  buildRuleJsonReferenceCheckResponse, scanRuleJsonReferences,
  type RuleAdvice, type RuleJsonReferenceCheckContext
} from "../rule-json-reference-check.ts";
import type { PreviewDevice, PreviewFailure, PreviewIssue, PreviewRequest, PreviewResult } from "./contract.ts";

// Check the same outer shape as the worker. Never replace the submitted value
// with a parsed copy: a name trim or dropped field must be a visible error.
const ruleShape = z.looseObject({
  name: z.string().trim().min(1),
  actions: z.array(z.record(z.string(), z.unknown())).min(1)
});
const { $schema, ...ruleMetadata } = z.toJSONSchema(ruleShape);
export const inputSchema = z.strictObject({
  locationId: z.string().regex(/^[\w-]{1,256}$/),
  ruleId: z.string().regex(/^[\w-]{1,256}$/).optional().describe("기존 룰의 ID. 원본을 열 때는 이 값과 locationId만 보냅니다."),
  newRule: z.literal(true).optional().describe("새 룰 초안을 처음 만들 때 true. 받은 draftKey로 이어서 수정할 때 생략할 수 있습니다."),
  draftKey: z.uuid().optional().describe("같은 새 룰을 다시 편집할 때만 이전 결과의 target.draftKey를 그대로 사용합니다."),
  ruleJson: z.unknown().meta({ ...ruleMetadata, description: "새 룰 또는 변경한 전체 본문. 조회 전용 필드는 제외합니다." }).optional()
});

type Candidate = RuleJson & { name: string; actions: RuleJson[] };

export function validBody(value: unknown): value is Candidate {
  const parsed = ruleShape.safeParse(value);
  return parsed.success && isDeepStrictEqual(parsed.data, value) &&
    !Object.keys(parsed.data).some(isRuleResponseField);
}

export function parsePreview(input: z.infer<typeof inputSchema>): PreviewRequest {
  const { locationId, ruleId, newRule, ruleJson, draftKey } = input;
  if (ruleJson !== undefined && !validBody(ruleJson)) {
    throw new PreviewError("이름의 앞뒤 공백, 동작 배열과 조회 전용 필드를 확인해 주세요.");
  }
  if ((newRule || draftKey) && ruleId === undefined && ruleJson !== undefined) {
    return { locationId, newRule: true, ruleJson, ...(draftKey ? { draftKey } : {}) };
  }
  if (ruleId && !newRule && draftKey === undefined) {
    return { locationId, ruleId, ...(ruleJson !== undefined ? { ruleJson } : {}) };
  }
  throw new PreviewError("기존 룰은 ruleId를, 새 룰은 newRule과 전체 초안을 보내세요. draftKey는 같은 새 초안을 다시 열 때만 사용합니다.");
}

const noticeText: Record<RuleAdvice["code"], string> = {
  CHANGE_DEVICE: "기기 값 변화는 changes.operand.device에 둡니다. 조건 id는 changes.id에 둡니다.",
  CHANGE_COMPARISON: "changes.operand에는 값 하나를 둡니다. 비교라면 changes.equals 또는 changes.greaterThan 아래에 left와 right를 넣으세요.",
  NUMBER_OPERAND: "숫자 피연산자에는 정수면 integer, 소수면 decimal을 사용하세요.",
  CHECK_TOGGLE_TARGET: "토글 대상의 기기와 기능을 확인하세요.",
  CHECK_DATETIME_LOCATION: "일시 조건의 장소가 룰의 장소와 다릅니다.",
  MISSING_OPERAND: "비교할 값이 빠졌습니다.",
  INVALID_TRIGGER: "조건의 시작 방식을 확인하세요.",
  EXPECTED_ACTION_ARRAY: "분기 안의 동작은 배열이어야 합니다.",
  INVALID_LITERAL_TYPE: "값의 자료형을 확인하세요.",
  INVALID_INTERVAL_UNIT: "시간 단위를 확인하세요.",
  MISPLACED_BRANCH: "실행 목록이 조건 밖에 있습니다."
};

function notice({ code, path, suggestedPath }: RuleAdvice): PreviewIssue {
  return { path, message: noticeText[code], ...(suggestedPath ? { suggestedPath } : {}) };
}

export class PreviewError extends Error {
  readonly reason?: PreviewFailure;
  constructor(message: string, reason?: PreviewFailure) {
    super(message);
    this.reason = reason;
  }
}

export function deviceSummary(device: RuleJsonReferenceCheckContext["devices"][number],
  temperatureUnit?: string, include?: (component: string, capability: string) => boolean): PreviewDevice {
  const { deviceId, label, roomName, components, capabilities } = device;
  const parts = components?.flatMap(({ componentId, capabilities, capabilityVersions }) => {
    const selected = capabilities.filter(id => !include || include(componentId, id));
    if (!selected.length) return [];
    const versions = Object.fromEntries(Object.entries(capabilityVersions ?? {}).filter(([id]) => selected.includes(id)));
    return [{ componentId, capabilities: selected, ...(Object.keys(versions).length ? { capabilityVersions: versions } : {}) }];
  });
  return { deviceId, label, ...(roomName ? { roomName } : {}),
    ...((temperatureUnit === "°C" || temperatureUnit === "°F") && capabilities.includes("temperatureMeasurement")
      ? { temperatureUnit } : {}),
    ...(parts?.length ? { components: parts } : {}) };
}

export function scanDraft(locationId: string, ruleJson: RuleJson, original: RuleJson | null, deviceIds?: string[]) {
  if (!validBody(ruleJson)) {
    throw new PreviewError("이름의 앞뒤 공백, 동작 배열과 조회 전용 필드를 확인해 주세요.");
  }
  const checkedInput = { locationId, ruleJson };
  const scan = scanRuleJsonReferences(checkedInput);
  const originalScan = original !== ruleJson && !deviceIds && validBody(original) &&
    scanRuleJsonReferences({ locationId, ruleJson: original });
  const ids = new Set(deviceIds);
  const refs = [...scan.deviceReferences, ...scan.toggleReferences];
  for (const ref of [...refs, ...(originalScan ? [...originalScan.deviceReferences, ...originalScan.toggleReferences] : [])]) {
    for (const id of ref.deviceIds) ids.add(id.value);
  }
  return { checkedInput, scan, refs, ids };
}

export function previewFromSource(input: PreviewRequest, source: {
  target: PreviewResult["target"]; original: RuleJson | null; deviceIds?: string[];
  inventory: RuleJsonReferenceCheckContext; temperatureUnit?: string;
  scanned?: ReturnType<typeof scanDraft>;
}): PreviewResult {
  const { locationId, ruleId } = input;
  const { target, original, inventory } = source;

  const matches = input.newRule
    ? !!target.draftKey && (!input.draftKey || input.draftKey === target.draftKey) && original === null
    : validBody(original);
  if (!matches || target.locationId !== locationId || target.ruleId !== ruleId) {
    throw new PreviewError("현재 장소에서 원본 룰을 확인할 수 없습니다.");
  }
  const candidate = input.ruleJson ?? original;
  if (!candidate) throw new PreviewError("룰 초안이 필요합니다.");
  const { checkedInput, scan, refs, ids } = source.scanned ?? scanDraft(locationId, candidate, original, source.deviceIds);
  const { ruleJson } = checkedInput;
  const { referencesOk, errors, advice } = buildRuleJsonReferenceCheckResponse(checkedInput, scan, inventory);
  const notices = advice.map(notice);
  for (const key of new Set([...Object.keys(original ?? {}), ...Object.keys(ruleJson)])) {
    if (!["name", "actions", "sequence", "timeZoneId"].includes(key)) {
      notices.push({ path: "$.ruleJson[" + JSON.stringify(key) + "]", message: "지원 여부를 확인할 수 없어 원문을 유지합니다." });
    }
  }

  const devices = inventory.devices
    .filter(device => ids.has(device.deviceId) && (!device.locationId || device.locationId === locationId))
    .map(device => deviceSummary(device, source.temperatureUnit, (component, capability) =>
      referencesOk && !notices.length && refs.some(ref => ref.capability === capability &&
        (ref.component ?? "main") === component && ref.deviceIds.some(id => id.value === device.deviceId))));

  return {
    schemaVersion: 1, target, original, checked: ruleJson, devices,
    check: { referencesOk, errors: errors.map(({ code, path, message }) => ({
      path, message: code === "UNKNOWN_DEVICE" ? "이 장소에 없는 기기입니다." : message
    })), notices }
  };
}
