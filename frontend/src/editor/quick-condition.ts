import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { FieldInput } from "./ArgumentField";
import { decodeOperand, type CompileSchema } from "./command-fields.ts";
import { comparisonSource, operatorForSide, replaceComparison, type ComparisonInput } from "./comparison-edit.ts";
import { deviceConditionSource, replaceDeviceCondition } from "./device-condition-edit.ts";
import { getRuleValue, type ConditionLiteral, type RuleCondition, type RuleJson } from "./draft-model.ts";

// Only user-editable values belong in a pending quick edit. The target device,
// operand order and trigger always come from the condition opened for editing.
export type QuickConditionInput = FieldInput & { operator?: ComparisonInput["operator"]; end?: FieldInput };

export function quickCondition(rule: RuleJson, literal: ConditionLiteral, condition?: RuleCondition) {
  const value = decodeOperand(getRuleValue(rule, literal.path));
  const initial: QuickConditionInput = { used: true, value };
  if (typeof value !== "number" || !condition || condition.path.length + 1 !== literal.path.length ||
      !condition.path.every((key, i) => literal.path[i] === key)) return { initial };

  const bound = literal.path.at(-1);
  const range = bound === "start" && deviceConditionSource(rule, condition)?.input;
  if (range && range.kind === "between") {
    return {
      initial: { ...initial, end: range.end },
      save(draft: RuleJson, input: QuickConditionInput, context: CapabilityContext, compile: CompileSchema) {
        if (!input.end) throw new Error("끝값을 입력하세요.");
        return replaceDeviceCondition(draft, rule, condition.path, { ...range, start: input, end: input.end }, context, compile);
      }
    };
  }
  const pair = comparisonSource(rule, condition);
  if (!pair || pair.input.other || bound !== (pair.side === "left" ? "right" : "left")) return { initial };
  return {
    initial: { ...initial, operator: operatorForSide(pair.input.operator, pair.side) },
    save(draft: RuleJson, input: QuickConditionInput, context: CapabilityContext, compile: CompileSchema) {
      if (!input.operator) throw new Error("비교 방식을 선택하세요.");
      return replaceComparison(draft, rule, pair.path, {
        ...pair.input, literal: input, operator: operatorForSide(input.operator, pair.side)
      }, context, undefined, compile);
    }
  };
}

function changed(value: FieldInput, initial: FieldInput) {
  return value.value !== initial.value || value.text !== undefined && value.text !== String(initial.value ?? "");
}

export function quickConditionDirty(value: QuickConditionInput, initial: QuickConditionInput) {
  return changed(value, initial) || value.operator !== initial.operator ||
    !!(value.end && initial.end && changed(value.end, initial.end));
}
