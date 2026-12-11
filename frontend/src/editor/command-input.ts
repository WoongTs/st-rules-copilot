import Ajv, { type ValidateFunction } from "ajv";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { JsonValue, RuleJson } from "./rule-types";
import { commandLabel } from "./command-labels.ts";

export type Scalar = string | number | boolean;
export type Field = {
  name: string; label: string; kind: "string" | "integer" | "number" | "boolean"; optional: boolean;
  options?: Scalar[]; alternatives: Map<Scalar,string>; validate: ValidateFunction; hint: string;
};
export type CommandChoice = {
  capability: string; version: number; name: string; label: string; group: string; fields: Field[];
  reason?: string; limited: boolean; schemaKey: string;
};

const ajv = new Ajv({ strict: true, logger: false, addUsedSchema: false });
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const scalar = (v: unknown): v is Scalar => typeof v === "boolean" || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
const resolved = (v: unknown): v is string => typeof v === "string" && !!v.trim() && !/\{\{|\bPO_CODE_|^___/.test(v);
const fieldLabels: Record<string, string> = { "switchLevel.setLevel.level": "밝기", "switchLevel.setLevel.rate": "전환 속도",
  "audioVolume.setVolume.volume": "음량", "airConditionerMode.setAirConditionerMode.mode": "운전 모드" };
const schemaKeys = new Set(["type","enum","title","description","default","minimum","maximum","exclusiveMinimum","exclusiveMaximum","multipleOf","minLength","maxLength","pattern"]);

// SmartThings documents the draft-04 scalar vocabulary. Translate only the boolean
// exclusive bounds into AJV's draft-07 spelling; reject every unrecognized constraint.
export function fieldFor(name: string, optional: boolean, source: unknown, code: string): Field {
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
  const validate = ajv.compile(schema);
  ajv.removeSchema(schema);
  const hints: string[] = [];
  for (const [key, suffix] of [["minimum"," 이상"],["maximum"," 이하"],["exclusiveMinimum"," 초과"],["exclusiveMaximum"," 미만"],
    ["minLength","자 이상"],["maxLength","자 이하"],["multipleOf","의 배수"]]) {
    if (typeof schema[key] === "number") hints.push(String(schema[key]) + suffix);
  }
  if (typeof schema.pattern === "string") hints.push("형식 " + schema.pattern);
  return { name, optional, label: fieldLabels[`${code}.${name}`] ?? name, kind, options: Array.isArray(schema.enum) ? schema.enum.filter(v => validate(v)) : undefined,
    alternatives: new Map(), validate, hint: hints.join(" · ") };
}

export function commandChoices(context: CapabilityContext): CommandChoice[] {
  const commands = context.definition?.commands;
  if (!record(commands)) return [];
  return context.normalized.commandArgumentSchemas.filter(cmd => !(context.capabilityId === "execute" && cmd.command === "execute")).map(cmd => {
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
    const code = `${context.capabilityId}.${cmd.command}`;
    const choice: CommandChoice = { capability: context.capabilityId, version: context.capabilityVersion, name: cmd.command,
      label: fallback !== cmd.command ? fallback : refs.map(ref => ref.label).find(resolved) ?? fallback,
      group: resolved(context.definition?.name) ? context.definition.name : context.capabilityId, fields: [],
      limited: cmd.arguments.length > 0 && !context.presentation, schemaKey: JSON.stringify(cmd.arguments) };
    try {
      const raw = commands[cmd.command];
      if (cmd.sensitive) {
        choice.reason = "민감한 값이 필요한 명령입니다. 명령 원문을 확인하세요.";
        return choice;
      }
      if (!record(raw) || !Array.isArray(raw.arguments) || raw.arguments.length !== cmd.arguments.length ||
        raw.arguments.some(a => !record(a) || !a.name || (a.optional !== undefined && typeof a.optional !== "boolean"))) throw Error();
      choice.fields = cmd.arguments.map(a => fieldFor(a.name, a.optional, a.schema, code));
      if (choice.fields.some((field,i) => field.optional && choice.fields.slice(i+1).some(f => !f.optional))) throw Error();
    } catch {
      choice.reason = "복합 인수 또는 지원하지 않는 제약이 있어 원문으로 확인할 수 있습니다.";
      return choice;
    }
    const [field] = choice.fields;
    if (field && choice.fields.length === 1) {
      for (const ref of refs) {
        for (const alt of ref.alternatives) {
          if (scalar(alt.key) && resolved(alt.value)) field.alternatives.set(alt.key, alt.value);
        }
        if (!ref.supportedValues) continue;
        if (typeof ref.supportedValues !== "string") { choice.limited = true; continue; }
        const match = /^([\w-]+)\.value$/.exec(ref.supportedValues);
        const values = context.normalized.statusValues.find(s => match && s.attribute === match[1])?.value;
        if (!Array.isArray(values) || !values.every(scalar)) { choice.limited = true; continue; }
        const options = field.options ?? values;
        field.options = options.filter(v => values.includes(v) && field.validate(v));
        if (!field.options.length) choice.reason = "명령 정의와 기기의 지원 값에 공통 선택지가 없습니다.";
      }
    }
    return choice;
  });
}

export function decodeOperand(raw: unknown): Scalar | undefined {
  if (!record(raw)) return;
  const keys = Object.keys(raw).filter(key => key !== "type");
  if (keys.length !== 1 || (raw.type !== undefined && raw.type !== keys[0])) return;
  const key = keys[0], value = raw[key];
  if (key === "string" && typeof value === "string" || key === "boolean" && typeof value === "boolean") return value;
  if ((key === "integer" || key === "decimal") && typeof value === "number" && Number.isFinite(value) &&
    Math.abs(value) <= Number.MAX_SAFE_INTEGER && (key !== "integer" || Number.isSafeInteger(value))) return value;
}

export type InputValue = { used: boolean; value?: Scalar };
export function encodeInputs(fields: Field[], inputs: InputValue[], previous: JsonValue[] = []): RuleJson[] {
  const operands: RuleJson[] = [];
  let omitted = false;
  for (const [i,field] of fields.entries()) {
    const input = inputs[i];
    if (!input?.used && field.optional) { omitted = true; continue; }
    if (omitted) throw new Error(`${field.label} 앞의 선택 인수를 먼저 입력하세요.`);
    const v = input?.value;
    if (v === undefined || !field.validate(v) || (field.options && !field.options.includes(v)) ||
      (typeof v === "number" && Math.abs(v) > Number.MAX_SAFE_INTEGER)) throw new Error(`${field.label} 값을 확인하세요.`);
    const old = previous[i];
    const key = field.kind === "number" ? "decimal" : field.kind;
    // Preserve the spelling of an unchanged scalar, including integer operands for number schemas.
    if (decodeOperand(old) === v && record(old)) operands.push(old as RuleJson);
    else operands.push({ [key]: v, ...(record(old) && old.type !== undefined ? { type: key } : {}) });
  }
  return operands;
}
