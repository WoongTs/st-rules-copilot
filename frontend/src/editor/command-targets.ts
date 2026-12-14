import type { CapabilityContext } from "../../../worker/src/capability-context";
import { commandChoices, decodeOperand, type CommandChoice, type CompileSchema } from "./command-fields.ts";
import type { RuleJson } from "./rule-types";

// Only the open form owns these validators. Never put them in a draft or history.
export type TargetChoice = CommandChoice & {
  deviceIds: string[];
  component: string;
  unknownRestriction: boolean;
};

export function joinChoices(contexts: CapabilityContext[], compileSchema: CompileSchema): TargetChoice[] {
  const head = contexts[0];
  if (!head || contexts.some(context => !context.deviceId || context.componentId !== head.componentId ||
    context.capabilityId !== head.capabilityId || !Number.isSafeInteger(context.capabilityVersion) || context.capabilityVersion < 1 ||
    context.warnings.some(w => ["UNKNOWN_LOCATION", "UNKNOWN_DEVICE", "DEVICE_COMPONENT_MISSING", "DEVICE_CAPABILITY_MISSING"].includes(w.code)))) {
    throw new Error("선택한 기기의 기능 정보를 확인할 수 없습니다.");
  }
  const deviceIds = contexts.map(c => c.deviceId);
  const [first, ...others] = contexts.map(context => commandChoices(context, compileSchema));
  return first.map(item => {
    const choice: TargetChoice = { ...item, deviceIds, component: head.componentId,
      unknownRestriction: item.limited && !!head.presentation };
    if (choice.reason) return choice;
    for (const [index, choices] of others.entries()) {
      const other = choices.find(c => c.name === choice.name && c.version === choice.version);
      if (!other || other.reason || choice.schemaKey !== other.schemaKey) {
        return { ...choice, reason: "선택한 모든 기기에서 같은 동작을 지원하는지 확인할 수 없습니다." };
      }
      choice.limited ||= other.limited;
      choice.unknownRestriction ||= other.limited && !!contexts[index + 1].presentation;
      choice.fields.forEach((field, i) => {
        const values = other.fields[i].options;
        if (values) field.options = (field.options ?? values).filter(v => values.includes(v));
        if (field.options && !field.options.length) choice.reason = "대상 기기에 공통으로 지원되는 값이 없습니다.";
      });
    }
    return choice;
  });
}

export function checkedTargetsMatch(choice: TargetChoice | undefined, selection: {
  deviceIds: string[]; component: string; capability: string; command: string; args: RuleJson[];
}) {
  const { deviceIds, component, capability, command, args } = selection;
  if (!choice || choice.reason || choice.unknownRestriction || choice.component !== component ||
    choice.capability !== capability || choice.name !== command || args.length > choice.fields.length ||
    choice.deviceIds.length !== deviceIds.length || new Set(deviceIds).size !== deviceIds.length ||
    deviceIds.some((id, i) => choice.deviceIds[i] !== id)) return false;
  return choice.fields.every((field, i) => {
    if (i >= args.length) return field.optional;
    const value = decodeOperand(args[i]);
    return value !== undefined && field.validate(value) && (!field.options || field.options.includes(value));
  });
}
