import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { JsonValue, RuleJson } from "./rule-types";
import { argumentLabel, commandLabel, commandValueLabel } from "./command-labels.ts";

import { decodeOperand, type Scalar } from "./operand.ts";
export { decodeOperand, type Scalar } from "./operand.ts";

// The host supplies the validator. A sandboxed card can't evaluate generated code.
export type CompileSchema = (schema: Record<string, unknown>) => (value: unknown) => boolean;
export type Field = {
  name: string; label: string; identifier?: string; kind: "string" | "integer" | "number" | "boolean"; optional: boolean;
  options?: Scalar[]; alternatives: Map<Scalar,string>; validate: ReturnType<CompileSchema>; hint: string;
};
export const fieldName = (field: Field) => field.identifier ? `${field.label} · ${field.identifier}` : field.label;
export type CommandChoice = {
  capability: string; version: number; name: string; label: string; group: string; fields: Field[];
  reason?: string; limited: boolean; schemaKey: string;
};

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown): v is Scalar => typeof v === "boolean" || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
const resolved = (v: unknown): v is string => typeof v === "string" && !!v.trim() && !/\{\{|\bPO_CODE_|^___/.test(v);
const localized = (value: unknown): value is string => resolved(value) && /[가-힣]/.test(value);
const schemaKeys = new Set(["type","enum","title","description","default","minimum","maximum","exclusiveMinimum","exclusiveMaximum","multipleOf","minLength","maxLength","pattern"]);

// SmartThings documents the draft-04 scalar vocabulary. Translate only the boolean
// exclusive bounds into AJV's draft-07 spelling; reject every unrecognized constraint.
export function fieldFor(name: string, optional: boolean, source: unknown, code: string, compileSchema: CompileSchema): Field {
  if (!record(source) || Object.keys(source).some(key => !schemaKeys.has(key))) throw Error();
  const schema = { ...source };
  const kind = schema.type;
  if (kind !== "string" && kind !== "number" && kind !== "integer" && kind !== "boolean") throw Error();
  for (const [bound, exclusive] of [["minimum","exclusiveMinimum"], ["maximum","exclusiveMaximum"]]) {
    if (typeof schema[exclusive] === "boolean") {
      if (typeof schema[bound] !== "number") throw Error();
      if (schema[exclusive]) schema[exclusive] = schema[bound]; else delete schema[exclusive];
    }
  }
  if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.every(scalar))) throw Error();
  const validate = compileSchema(schema);
  const hints: string[] = [];
  const inclusiveRange = typeof schema.minimum === "number" && typeof schema.maximum === "number" &&
    schema.exclusiveMinimum === undefined && schema.exclusiveMaximum === undefined;
  if (inclusiveRange) hints.push(`${schema.minimum}~${schema.maximum}`);
  for (const [key, suffix] of [["minimum"," 이상"],["maximum"," 이하"],["exclusiveMinimum"," 초과"],["exclusiveMaximum"," 미만"],
    ["minLength","자 이상"],["maxLength","자 이하"],["multipleOf","의 배수"]]) {
    if (inclusiveRange && (key === "minimum" || key === "maximum")) continue;
    if (typeof schema[key] === "number") hints.push(String(schema[key]) + suffix);
  }
  if (typeof schema.pattern === "string") hints.push("형식 " + schema.pattern);
  // A manufacturer capability can contain dots. Only the final dot separates the command.
  const separator = code.lastIndexOf(".");
  const label = separator < 0 ? name : argumentLabel(code.slice(0, separator), code.slice(separator + 1), name);
  const identifier = separator >= 0 && label === name && !localized(name) ? name : undefined;
  const values = Array.isArray(schema.enum) ? schema.enum : kind === "boolean" ? [true, false] : undefined;
  return { name, optional, label: identifier ? "설정값" : label, identifier,
    kind, options: values?.filter(v => validate(v)),
    alternatives: new Map(), validate, hint: hints.join(" · ") };
}

export function commandChoices(context: CapabilityContext, compileSchema: CompileSchema): CommandChoice[] {
  const commands = context.definition?.commands;
  if (!record(commands)) return [];
  const choices = context.normalized.commandArgumentSchemas.filter(cmd => !(context.capabilityId === "execute" && cmd.command === "execute")).map(cmd => {
    // A normalized reference may contain properties from different nested objects.
    // Only a command and supportedValues belonging to the same action control can constrain its argument.
    const actions = record(context.presentation?.automation) ? context.presentation.automation.actions : undefined;
    const refs = (Array.isArray(actions) ? actions : []).flatMap(action => {
      if (!record(action) || typeof action.displayType !== "string") return [];
      const control = action[action.displayType];
      if (!record(control)) return [];
      const binding = control.command;
      if ((record(binding) ? binding.name : binding) !== cmd.command) return [];
      const input = record(binding) ? binding : control;
      return [{ label: action.label, supportedValues: input.supportedValues,
        alternatives: Array.isArray(input.alternatives) ? input.alternatives.filter(record) : [] }];
    });
    const fallback = commandLabel(context.capabilityId, cmd.command);
    const labels = refs.map(ref => ref.label);
    const code = `${context.capabilityId}.${cmd.command}`;
    const choice: CommandChoice = { capability: context.capabilityId, version: context.capabilityVersion, name: cmd.command,
      label: code === "samsungce.airConditionerAudioFeedback.setVolumeLevel" ? fallback :
        labels.find(localized) ?? (fallback !== cmd.command ? fallback : labels.find(resolved) ?? fallback),
      group: resolved(context.definition?.name) ? context.definition.name : context.capabilityId, fields: [],
      limited: cmd.arguments.length > 0 && !context.presentation, schemaKey: JSON.stringify(cmd.arguments) };
    try {
      const raw = commands[cmd.command];
      if (cmd.sensitive) {
        choice.reason = "민감한 값이 필요한 동작입니다. 원문을 확인하세요.";
        return choice;
      }
      if (!record(raw) || !Array.isArray(raw.arguments) || raw.arguments.length !== cmd.arguments.length ||
        raw.arguments.some(a => !record(a) || !a.name || (a.optional !== undefined && typeof a.optional !== "boolean"))) throw Error();
      choice.fields = cmd.arguments.map(a => fieldFor(a.name, a.optional, a.schema, code, compileSchema));
      if (choice.fields.some((field,i) => field.optional && choice.fields.slice(i+1).some(f => !f.optional))) throw Error();
    } catch {
      choice.reason = "지원하지 않는 설정 형식입니다. 원문을 확인하세요.";
      return choice;
    }
    const [field] = choice.fields;
    choice.fields.forEach((argument, index) => {
      for (const value of argument.options ?? []) {
        const label = commandValueLabel(code, index, value, argument.name);
        if (label) argument.alternatives.set(value, label);
      }
    });
    if (field && choice.fields.length === 1) {
      for (const ref of refs) {
        for (const alt of ref.alternatives) {
          if (scalar(alt.key) && resolved(alt.value) && (!field.alternatives.has(alt.key) || localized(alt.value))) {
            field.alternatives.set(alt.key, alt.value);
          }
        }
        if (!ref.supportedValues) continue;
        if (typeof ref.supportedValues !== "string") { choice.limited = true; continue; }
        const match = /^([\w-]+)\.value$/.exec(ref.supportedValues);
        const values = context.normalized.statusValues.find(s => match && s.attribute === match[1])?.value;
        if (!Array.isArray(values) || !values.every(scalar)) { choice.limited = true; continue; }
        const options = field.options ?? values;
        field.options = options.filter(v => values.includes(v) && field.validate(v));
        if (!field.options.length) choice.reason = "이 기기에서 선택할 수 있는 값이 없습니다.";
      }
    }
    return choice;
  });
  // Some device presentations reuse the same heading for opposite actions.
  const uniqueLabels = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of choices) {
    if (uniqueLabels.has(label)) duplicates.add(label);
    uniqueLabels.add(label);
  }
  for (const choice of choices) {
    if (!duplicates.has(choice.label)) continue;
    const fallback = commandLabel(choice.capability, choice.name);
    choice.label = fallback === choice.name || uniqueLabels.has(fallback) ? `${choice.label} (${choice.name})` : fallback;
  }
  return choices;
}

export type InputValue = { used: boolean; value?: Scalar };
export function encodeInputs(fields: Field[], inputs: InputValue[], previous: JsonValue[] = []): RuleJson[] {
  const operands: RuleJson[] = [];
  let omitted = false;
  for (const [i,field] of fields.entries()) {
    const input = inputs[i];
    if (!input?.used && field.optional) { omitted = true; continue; }
    if (omitted) throw new Error(`${fieldName(field)} 앞의 설정값을 먼저 입력하세요.`);
    const v = input?.value;
    if (v === undefined || !field.validate(v) || (field.options && !field.options.includes(v)) ||
      (typeof v === "number" && Math.abs(v) > Number.MAX_SAFE_INTEGER)) throw new Error(`${fieldName(field)} 값을 확인하세요.`);
    const old = previous[i];
    const key = field.kind === "number" ? "decimal" : field.kind;
    // Preserve the spelling of an unchanged scalar, including integer operands for number schemas.
    if (decodeOperand(old) === v && record(old)) operands.push(old as RuleJson);
    else operands.push({ [key]: v, ...(record(old) && old.type !== undefined ? { type: key } : {}) });
  }
  return operands;
}
