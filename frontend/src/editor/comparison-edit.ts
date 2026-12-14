import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { FieldInput } from "./ArgumentField";
import { stableJson } from "./apply-contract.ts";
import { decodeOperand, encodeInputs, fieldFor, type CompileSchema } from "./command-fields.ts";
import { attributeLabel, comparisonLabel, conditionValueLabel, triggerLabel } from "./command-labels.ts";
import { findCondition } from "./condition-path.ts";
import {
  getRuleValue, replaceRuleLeaf,
  type JsonValue, type RuleCondition, type RuleJson, type RulePath,
} from "./draft-model.ts";

export const operators = {
  equals: comparisonLabel("="), lessThan: comparisonLabel("<"), lessThanOrEquals: comparisonLabel("≤"),
  greaterThan: comparisonLabel(">"), greaterThanOrEquals: comparisonLabel("≥"),
};
export const triggers = { Auto: triggerLabel("Auto"), Always: triggerLabel("Always"), Never: triggerLabel("Never") };
export type ComparisonDevice = {
  deviceId: string; component: string; capability: string; attribute: string; trigger: keyof typeof triggers;
};
export type ComparisonInput = {
  operator: keyof typeof operators;
  device: ComparisonDevice;
  other?: ComparisonDevice;
  literal: FieldInput;
};
export type ComparisonSource = {
  path: RulePath;
  side: "left" | "right";
  input: ComparisonInput;
};

// The UI reads the device first, even when the original pair starts with a literal.
// The same conversion maps a UI selection back to the original operand order.
const reverseOperator = {
  equals: "equals", lessThan: "greaterThan", greaterThan: "lessThan",
  lessThanOrEquals: "greaterThanOrEquals", greaterThanOrEquals: "lessThanOrEquals",
} as const;
export function operatorForSide(key: ComparisonInput["operator"], side: ComparisonSource["side"]) {
  return side === "right" ? reverseOperator[key] : key;
}

const record = (value: JsonValue | undefined): value is RuleJson =>
  !!value && typeof value === "object" && !Array.isArray(value);
const named = (value: JsonValue | undefined): value is string => typeof value === "string" && !!value.trim();
const validTrigger = (value: JsonValue): value is ComparisonDevice["trigger"] =>
  typeof value === "string" && Object.hasOwn(triggers, value);

export function deviceOperand(value: JsonValue): ComparisonDevice | undefined {
  if (!record(value) || Object.keys(value).some(k => k !== "device" && k !== "type") ||
      (value.type !== undefined && value.type !== "device") || !record(value.device)) return;
  const { devices, component = "main", capability, attribute, trigger = "Auto" } = value.device;
  if (Object.keys(value.device).some(k => !["devices", "component", "capability", "attribute", "trigger"].includes(k)) ||
      !Array.isArray(devices) || devices.length !== 1 || !named(devices[0]) ||
      !named(component) || !named(capability) || !named(attribute) || !validTrigger(trigger)) return;
  return { deviceId: devices[0], component, capability, attribute, trigger };
}

// Retain operand order: a literal on the left does not reverse its operator.
export function comparisonSource(rule: RuleJson, condition: RuleCondition): ComparisonSource | undefined {
  const { path } = condition;
  const key = path.at(-1);
  if (condition.kind !== "comparison" || typeof key !== "string" || !Object.hasOwn(operators, key)) return;
  const operator = key as ComparisonInput["operator"];
  const parent = getRuleValue(rule, path.slice(0, -1));
  const pair = getRuleValue(rule, path);
  if (!record(parent) || !record(pair) || (parent.type !== undefined && parent.type !== key) ||
      Object.keys(parent).some(k => ![operator, "type", "id", "metadata", "duration", "then", "else", "sequence", "parallel"].includes(k)) ||
      Object.keys(pair).some(k => !["left", "right", "id", "metadata"].includes(k))) return;
  const left = deviceOperand(pair.left), right = deviceOperand(pair.right);
  const device = left ?? right;
  if (!device) return;
  const other = left ? right : undefined;
  const value = decodeOperand(left ? pair.right : pair.left);
  if (!other && value === undefined) return;
  if (other && (device.capability !== other.capability || device.attribute !== other.attribute)) return;
  return { path, side: left ? "left" : "right", input: { operator, device, other, literal: { used: true, value } } };
}

export function comparisonField(device: ComparisonDevice, context: CapabilityContext, compile: CompileSchema) {
  if (context.deviceId !== device.deviceId || context.componentId !== device.component ||
      context.capabilityId !== device.capability || !context.definition ||
      !Number.isSafeInteger(context.capabilityVersion) || context.capabilityVersion < 1) {
    throw new Error("기기와 항목을 다시 확인하세요.");
  }
  const schema = context.normalized.attributeValueSchemas.find(s => s.attribute === device.attribute);
  if (!schema) throw new Error("이 기기에서 항목을 확인하지 못했습니다.");
  try {
    const field = fieldFor(attributeLabel(device.capability, device.attribute) ?? "기준값", false, schema.valueSchema, "", compile);
    for (const option of field.options ?? []) {
      const label = conditionValueLabel(device.capability, device.attribute, option);
      if (label) field.alternatives.set(option, label);
    }
    return { field, signature: stableJson([context.capabilityVersion, schema.valueSchema, schema.unitSchema]) };
  } catch {
    throw new Error("이 항목은 간편 편집을 지원하지 않습니다.");
  }
}

export function encodeDevice(input: ComparisonDevice, old: JsonValue): RuleJson {
  if (!validTrigger(input.trigger) || ![input.deviceId, input.component, input.capability, input.attribute].every(named))
    throw new Error("기기와 조건 유형을 확인하세요.");
  const previous = record(old) && record(old.device) ? old.device : undefined;
  const device: RuleJson = { devices: [input.deviceId], capability: input.capability, attribute: input.attribute };
  if (!previous || previous.component !== undefined || input.component !== "main") device.component = input.component;
  if (previous?.trigger !== undefined || input.trigger !== "Auto") device.trigger = input.trigger;
  return record(old) && old.type !== undefined ? { type: "device", device } : { device };
}

export function replaceComparison(rule: RuleJson, openedDraft: RuleJson, path: RulePath, input: ComparisonInput,
  context: CapabilityContext, otherContext: CapabilityContext | undefined, compile: CompileSchema): RuleJson {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 기기 상태를 다시 여세요.");
  const condition = findCondition(rule, path);
  const source = condition && comparisonSource(rule, condition);
  if (!source || !Object.hasOwn(operators, input.operator)) throw new Error("이 비교 조건은 편집할 수 없습니다.");
  const { device, other, operator } = input;
  const { field, signature } = comparisonField(device, context, compile);
  if (operator !== "equals" && field.kind !== "number" && field.kind !== "integer")
    throw new Error("크기를 비교하려면 숫자 항목을 선택하세요.");
  const pair = getRuleValue(rule, path) as RuleJson;
  const opposite = source.side === "left" ? "right" : "left";
  const next = { ...pair, [source.side]: encodeDevice(device, pair[source.side]) };
  if (other) {
    if (!otherContext || other.capability !== device.capability || other.attribute !== device.attribute ||
        (other.deviceId === device.deviceId && other.component === device.component) ||
        comparisonField(other, otherContext, compile).signature !== signature)
      throw new Error("같은 항목을 지원하는 다른 기기나 구성 요소를 선택하세요.");
    next[opposite] = encodeDevice(other, pair[opposite]);
  } else {
    [next[opposite]] = encodeInputs([field], [input.literal], [pair[opposite]]);
  }
  if (operator === source.input.operator && stableJson(pair) === stableJson(next)) return rule;
  // A condition shares its owner with then/else or remains.duration. Only change
  // the operator, a matching discriminator if present, and the two operands.
  const ownerPath = path.slice(0, -1);
  const owner = { ...(getRuleValue(rule, ownerPath) as RuleJson) };
  delete owner[source.input.operator];
  owner[operator] = next;
  if (owner.type !== undefined) owner.type = operator;
  return replaceRuleLeaf(rule, ownerPath, owner);
}
