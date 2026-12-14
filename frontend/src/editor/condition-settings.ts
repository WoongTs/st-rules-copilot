import { DURATION_UNIT_LABELS, getRuleValue, replaceRuleLeaf,
  type JsonValue, type RuleCondition, type RuleJson, type RulePath } from "./draft-model.ts";
import { findCondition } from "./condition-path.ts";
import { decodeOperand } from "./operand.ts";

const record = (v: JsonValue | undefined): v is RuleJson => !!v && typeof v === "object" && !Array.isArray(v);
const only = (v: RuleJson, keys: string[]) => Object.keys(v).every(k => keys.includes(k));
const comparisonKeys = ["equals", "greaterThan", "greaterThanOrEquals", "lessThan", "lessThanOrEquals", "between"];
const basicKeys = [...comparisonKeys, "and", "or", "not"];
const tracking = (key: unknown) => key === "changes" || key === "remains";

export type TrackingInput = { mode: "plain" | "changes" | "remains"; amount: string; unit: string };
export type TrackingSource = {
  path: RulePath; input: TrackingInput; operand: boolean; canRemove: boolean; integer: boolean;
};

function plainDuration(raw: JsonValue | undefined): raw is RuleJson {
  return record(raw) && only(raw, ["value", "unit"]) && typeof decodeOperand(raw.value) === "number";
}

function understood(condition: RuleCondition): boolean {
  return condition.kind !== "unknown" && (!condition.children || condition.children.every(understood));
}

// The inner expression of a state condition is a BasicCondition. Never offer
// another state wrapper there, or unwrap a bare device value into an if.
export function trackingSource(rule: RuleJson, condition: RuleCondition, baseline = rule): TrackingSource | undefined {
  const { path, duration } = condition;
  const key = path.at(-1);
  if (typeof key !== "string" || tracking(path.at(-2)) || !understood(condition)) return;
  const owner = getRuleValue(rule, path.slice(0, -1));
  const siblings = path.at(-2) === "if" ? ["then", "else", "sequence", "parallel"] : [];
  if (!record(owner) || !only(owner, [key, "id", "metadata", "type", ...siblings])) return;
  const mode = tracking(key) ? key : "plain";
  // Switching an existing hold off and on should offer its original time again.
  const original = !duration && baseline !== rule
    ? getRuleValue(baseline, [...path.slice(0, -1), "remains", "duration"]) : undefined;
  const span = duration ?? (plainDuration(original) && record(original.value) && typeof original.unit === "string" &&
    Object.hasOwn(DURATION_UNIT_LABELS, original.unit)
    ? { value: decodeOperand(original.value), integer: Object.hasOwn(original.value, "integer"), unit: original.unit } : undefined);
  const base: TrackingSource = { path, operand: false, canRemove: true, integer: span?.integer ?? true,
    input: { mode, amount: String(span?.value ?? 5), unit: span?.unit ?? "Minute" } };
  if (mode === "plain") return basicKeys.includes(key) ? base : undefined;
  const body = owner[key];
  if (!record(body) || (body.id !== undefined && (typeof body.id !== "string" || !body.id))) return;
  if (mode === "remains" && (!duration || !plainDuration(body.duration))) return;
  const operand = body.operand !== undefined;
  const inner = operand ? "operand" : condition.children?.[0]?.path.at(-1);
  if (typeof inner !== "string" || (!operand && !basicKeys.includes(inner)) ||
      !only(body, [inner, "id", "type", "metadata", ...(mode === "remains" ? ["duration"] : [])])) return;
  return { ...base, operand, canRemove: !operand && body.metadata === undefined };
}

function newTrackingId() {
  // Some local and embedded previews have getRandomValues but no randomUUID.
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function replaceTracking(rule: RuleJson, opened: RuleJson, path: RulePath, input: TrackingInput, baseline = opened): RuleJson {
  if (rule !== opened) throw new Error("초안이 변경되었습니다. 조건 설정을 다시 여세요.");
  const condition = findCondition(rule, path);
  const source = condition && trackingSource(rule, condition, baseline);
  if (!source || !["plain", "changes", "remains"].includes(input.mode) ||
      (input.mode === "plain" && !source.canRemove)) throw new Error("이 조건의 판단 방식을 변경할 수 없습니다.");
  const from = source.input.mode;
  if (from === input.mode && from !== "remains") return rule;
  const ownerPath = path.slice(0, -1);
  const owner = { ...(getRuleValue(rule, ownerPath) as RuleJson) };
  const oldKey = String(path.at(-1));
  // Re-enabling an existing tracking condition should not churn its id, including when it was omitted.
  const original = from === "plain" && baseline !== opened ? getRuleValue(baseline, [...ownerPath, input.mode]) : undefined;
  const body: RuleJson = from === "plain" ? { [oldKey]: owner[oldKey] } : { ...(owner[oldKey] as RuleJson) };
  if (from === "plain") {
    if (!record(original)) body.id = newTrackingId();
    else if (original.id !== undefined) body.id = original.id;
  }
  delete owner[oldKey];
  let newKey: string = input.mode;
  if (input.mode === "plain") {
    newKey = basicKeys.find(k => Object.hasOwn(body, k))!;
    owner[newKey] = body[newKey];
    if (body.type === newKey) owner.type = newKey;
  } else {
    if (input.mode === "remains") {
      const amount = Number(input.amount);
      if (!/^\d+(\.\d+)?$/.test(input.amount.trim()) || !Number.isFinite(amount) || amount > Number.MAX_SAFE_INTEGER ||
          (source.integer && !Number.isSafeInteger(amount)) || !Object.hasOwn(DURATION_UNIT_LABELS, input.unit)) {
        throw new Error(source.integer ? "유지 시간에 0 이상의 정수를 입력하세요." : "유지 시간에 0 이상의 숫자를 입력하세요.");
      }
      if (from === "remains" && amount === condition?.duration?.value && input.unit === source.input.unit) return rule;
      const old = body.duration ?? getRuleValue(baseline, [...ownerPath, "remains", "duration"]);
      const typed = plainDuration(old) && record(old.value) && old.value.type !== undefined;
      const kind = source.integer ? "integer" : "decimal";
      body.duration = { unit: input.unit, value: { ...(typed ? { type: kind } : {}), [kind]: amount } };
    } else {
      delete body.duration;
    }
    owner[newKey] = body;
  }
  if (owner.type !== undefined) owner.type = newKey;
  const next = replaceRuleLeaf(rule, ownerPath, owner);
  const result = findCondition(next, [...ownerPath, newKey]);
  if (!result || !understood(result)) throw new Error("조건의 중첩 구조를 확인하세요.");
  return next;
}

export type Aggregation = "Any" | "All" | "default";

function multiple(v: JsonValue) {
  return record(v) && ((record(v.device) && Array.isArray(v.device.devices) && v.device.devices.length > 1)
    || (record(v.array) && Array.isArray(v.array.operands) && v.array.operands.length > 1));
}

// Comparison aggregation is independent of device/array operand aggregation.
export function aggregationSource(rule: RuleJson, condition: RuleCondition): Aggregation | undefined {
  const key = String(condition.path.at(-1));
  if (!condition.operator || !comparisonKeys.includes(key)) return;
  const pair = getRuleValue(rule, condition.path);
  const operands = key === "between" ? ["value", "start", "end"] : ["left", "right"];
  if (!record(pair) || !only(pair, [...operands, "id", "metadata", "aggregation"])) return;
  if (pair.aggregation === "Any" || pair.aggregation === "All") return pair.aggregation;
  if (pair.aggregation === undefined && operands.some(k => multiple(pair[k]))) return "default";
}

export function replaceAggregation(rule: RuleJson, opened: RuleJson, path: RulePath, next: Aggregation) {
  if (rule !== opened) throw new Error("초안이 변경되었습니다. 여러 값 처리 방식을 다시 여세요.");
  const condition = findCondition(rule, path);
  const current = condition && aggregationSource(rule, condition);
  if (!current || !["Any", "All", "default"].includes(next)) throw new Error("이 비교의 처리 방식을 변경할 수 없습니다.");
  if (current === next) return rule;
  const pair = { ...(getRuleValue(rule, path) as RuleJson) };
  if (next === "default") delete pair.aggregation;
  else pair.aggregation = next;
  return replaceRuleLeaf(rule, path, pair);
}
