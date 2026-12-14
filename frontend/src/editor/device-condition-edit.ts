import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { FieldInput } from "./ArgumentField";
import { stableJson } from "./apply-contract.ts";
import { decodeOperand, encodeInputs, type CompileSchema } from "./command-fields.ts";
import { comparisonField, deviceOperand, encodeDevice, type ComparisonDevice } from "./comparison-edit.ts";
import { findCondition } from "./condition-path.ts";
import {
  assertNumericRange, getRuleValue, replaceRuleLeaf, type JsonValue, type RuleCondition, type RuleJson, type RulePath,
} from "./draft-model.ts";

export type DeviceConditionInput =
  | { kind: "changes" | "remains"; device: ComparisonDevice }
  | { kind: "between"; device: ComparisonDevice; start: FieldInput; end: FieldInput };
export type DeviceConditionSource = { path: RulePath; input: DeviceConditionInput };

const record = (value: JsonValue | undefined): value is RuleJson =>
  !!value && typeof value === "object" && !Array.isArray(value);

// A changes/remains wrapper around a condition has no device of its own.
// Only the operand form or a numeric between with a single device belongs here.
export function deviceConditionSource(rule: RuleJson, condition: RuleCondition): DeviceConditionSource | undefined {
  const path = condition.path;
  const kind = path.at(-1);
  if (condition.kind !== "comparison" || (kind !== "changes" && kind !== "remains" && kind !== "between")) return;
  const value = getRuleValue(rule, path);
  if (!record(value)) return;
  if (kind === "between") {
    if (Object.keys(value).some(k => !["value", "start", "end", "aggregation", "id", "metadata"].includes(k)) ||
        value.aggregation !== undefined && value.aggregation !== "Any" && value.aggregation !== "All") return;
    const device = deviceOperand(value.value);
    const start = decodeOperand(value.start), end = decodeOperand(value.end);
    if (!device || typeof start !== "number" || typeof end !== "number") return;
    return { path, input: { kind, device, start: { used: true, value: start }, end: { used: true, value: end } } };
  }
  if (Object.keys(value).some(k => !["operand", "id", "metadata", "type"].includes(k) && !(kind === "remains" && k === "duration")) ||
      (value.type !== undefined && value.type !== "operand")) return;
  const device = deviceOperand(value.operand);
  if (device) return { path, input: { kind, device } };
}

export function deviceConditionField(kind: DeviceConditionInput["kind"], device: ComparisonDevice, context: CapabilityContext, compile: CompileSchema) {
  const { field } = comparisonField(device, context, compile);
  if (kind === "between" && field.kind !== "number" && field.kind !== "integer")
    throw new Error("범위를 비교하려면 숫자 항목을 선택하세요.");
  return field;
}

export function replaceDeviceCondition(rule: RuleJson, openedDraft: RuleJson, path: RulePath, input: DeviceConditionInput,
  context: CapabilityContext, compile: CompileSchema): RuleJson {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 조건을 다시 여세요.");
  const condition = findCondition(rule, path);
  const source = condition && deviceConditionSource(rule, condition);
  if (!source || source.input.kind !== input.kind) throw new Error("이 조건은 편집할 수 없습니다.");
  const field = deviceConditionField(input.kind, input.device, context, compile);
  const previous = getRuleValue(rule, path) as RuleJson;
  if (input.kind !== "between") {
    const operand = encodeDevice(input.device, previous.operand);
    if (stableJson(previous.operand) === stableJson(operand)) return rule;
    return replaceRuleLeaf(rule, [...path, "operand"], operand);
  }
  const value = encodeDevice(input.device, previous.value);
  const original = source.input.device;
  const sameAttribute = original.deviceId === input.device.deviceId && original.component === input.device.component &&
    original.capability === input.device.capability && original.attribute === input.device.attribute;
  // Equal numbers re-entered for another device still need its operand type.
  // Preserve only whether the original bounds explicitly named that type.
  const oldBounds = [previous.start, previous.end].map(bound => sameAttribute ? bound
    : record(bound) && bound.type !== undefined ? { type: bound.type } : null);
  const [start, end] = encodeInputs([{ ...field, label: "시작값" }, { ...field, label: "끝값" }],
    [input.start, input.end], oldBounds);
  assertNumericRange(input.start.value, input.end.value);
  const next = { ...previous, value, start, end };
  return stableJson(previous) === stableJson(next) ? rule : replaceRuleLeaf(rule, path, next);
}
