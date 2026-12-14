import { DURATION_UNIT_LABELS, type JsonValue, type RuleJson, type RulePath, type RuleCard, type RuleCondition, type RuleDuration, type RuleDifference } from "./rule-types.ts";
import { projectRule } from "./rule-projection.ts";
import { decodeOperand } from "./operand.ts";
import { checkedTargetsMatch, type TargetChoice } from "./command-targets.ts";
export * from "./rule-types.ts";
export { projectRule } from "./rule-projection.ts";
type EditField = "name" | "integer" | "decimal" | "unit" | "executeArguments";

function isObject(value: JsonValue | undefined): value is RuleJson {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function ownValue(object: RuleJson, key: string): JsonValue | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function isUnit(value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(DURATION_UNIT_LABELS, value);
}

function isDurationNumber(value: unknown, integer: boolean): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= Number.MAX_SAFE_INTEGER && (!integer || Number.isSafeInteger(value));
}

export function getRuleValue(rule: RuleJson, path: RulePath): JsonValue | undefined {
  let value: JsonValue | undefined = rule;
  for (const segment of path) {
    if (typeof segment === "number" && Array.isArray(value) && Number.isSafeInteger(segment) && segment >= 0 && Object.hasOwn(value, segment)) {
      value = value[segment];
    } else if (typeof segment === "string" && isObject(value)) {
      value = ownValue(value, segment);
    } else {
      return undefined;
    }
  }
  return value;
}

function samePath(first: RulePath, second: RulePath): boolean {
  return first.length === second.length && second.every((segment, index) => first[index] === segment);
}

function durationField(duration: RuleDuration | undefined, path: RulePath): EditField | undefined {
  if (!duration) return;
  if (samePath(path, duration.valuePath)) return duration.integer ? "integer" : "decimal";
  if (samePath(path, duration.unitPath)) return "unit";
}

function conditionDurationField(conditions: RuleCondition[], path: RulePath): EditField | undefined {
  for (const condition of conditions) {
    const field = durationField(condition.duration, path) ?? conditionDurationField(condition.children ?? [], path);
    if (field) return field;
  }
}

function editableCardField(cards: RuleCard[], path: RulePath): EditField | undefined {
  for (const card of cards) {
    if (card.executeInputs?.some(input => samePath(path, input.path))) return "executeArguments";
    const nestedField = durationField(card.duration, path) ?? conditionDurationField(card.conditions ?? [], path) ??
      editableCardField(card.cards ?? [], path) ??
      editableCardField(card.then ?? [], path) ?? editableCardField(card.else ?? [], path);
    if (nestedField) return nestedField;
  }
  return undefined;
}

function editableField(rule: RuleJson, path: RulePath): EditField | undefined {
  if (!Array.isArray(path) || path.some((segment) => segment === "__proto__" || segment === "prototype" || segment === "constructor")) {
    return undefined;
  }
  const projection = projectRule(rule);
  if (projection.namePath && samePath(path, projection.namePath)) return "name";
  return editableCardField(projection.cards, path);
}

function replaceLeaf(value: JsonValue, path: RulePath, replacement: JsonValue, index = 0): JsonValue {
  if (index === path.length) return replacement;
  const segment = path[index]!;
  if (Array.isArray(value) && typeof segment === "number") {
    return value.map((child, childIndex) => childIndex === segment ? replaceLeaf(child, path, replacement, index + 1) : child);
  }
  if (isObject(value) && typeof segment === "string" && Object.hasOwn(value, segment)) {
    return { ...value, [segment]: replaceLeaf(value[segment]!, path, replacement, index + 1) };
  }
  throw new Error("편집할 필드를 찾을 수 없습니다.");
}

/** Internal immutable replacement. Callers must first verify the projected field and its input. */
export function replaceRuleLeaf(rule: RuleJson, path: RulePath, value: JsonValue): RuleJson {
  return getRuleValue(rule, path) === value ? rule : replaceLeaf(rule, path, value) as RuleJson;
}

export function editDraft(rule: RuleJson, path: RulePath, value: JsonValue): RuleJson {
  const field = editableField(rule, path);
  if (!field) throw new Error("이 필드는 화면에서 편집할 수 없습니다.");
  if (field === "name" && (typeof value !== "string" || !value.trim() || [...value].length > 100)) {
    throw new Error("룰 이름을 1자 이상 100자 이하로 입력하세요.");
  }
  if (field === "unit" && !isUnit(value)) throw new Error("지원하는 시간 단위를 선택하세요.");
  if (field === "executeArguments" && (!Array.isArray(value) || JSON.stringify(value).length > 20000)) {
    throw new Error("execute 설정값을 20,000자 이하의 JSON 배열로 입력하세요.");
  }
  if ((field === "integer" || field === "decimal") && !isDurationNumber(value, field === "integer")) {
    const label = path.at(-4) === "remains" ? "유지 시간" : "대기 시간";
    throw new Error(label + (field === "integer" ? "에 0 이상의 안전한 정수를 입력하세요." : "에 유한한 0 이상의 숫자를 입력하세요."));
  }
  return replaceRuleLeaf(rule, path, value);
}

export function revertDraftValue(original: RuleJson, draft: RuleJson, path: RulePath): RuleJson {
  if (isConditionLiteral(original,path) && isConditionLiteral(draft,path)) {
    return replaceRuleLeaf(draft,path,getRuleValue(original,path)!);
  }
  const boundary = commandBoundaries(original, draft).find(p => samePath(p, path));
  if (boundary) {
    const value = getRuleValue(original, path);
    if (path.at(-1) === "arguments") {
      const parentPath = path.slice(0, -1);
      const command = { ...(getRuleValue(draft, parentPath) as RuleJson) };
      if (value === undefined) delete command.arguments;
      else command.arguments = value;
      return replaceRuleLeaf(draft, parentPath, command);
    }
    if (value !== undefined) return replaceRuleLeaf(draft, path, value);
  }
  const field = editableField(draft, path);
  if (!field || field !== editableField(original, path)) {
    throw new Error("원본 값으로 되돌릴 수 있는 필드를 찾을 수 없습니다.");
  }
  const value = getRuleValue(original, path);
  if (value === undefined) throw new Error("되돌릴 원본 값이 없습니다.");
  return replaceRuleLeaf(draft, path, value);
}

export function resetDraft(original: RuleJson): RuleJson {
  return structuredClone(original);
}

export interface CommandSource {
  path: RulePath; dataPath: RulePath; deviceIds: string[]; component: string;
  capability: string; name: string; args: JsonValue[]; single: boolean; singleCommand: boolean;
}

function literalPaths(cards: RuleCard[]): RulePath[] {
  const forConditions = (conditions: NonNullable<RuleCard["conditions"]>): RulePath[] => conditions.flatMap(c =>
    [...(c.literals ?? []).map(l => l.path),...forConditions(c.children ?? [])]);
  return cards.flatMap(c => [...forConditions(c.conditions ?? []),...literalPaths([...(c.cards ?? []),...(c.then ?? []),...(c.else ?? [])])]);
}
const isConditionLiteral = (rule: RuleJson,path: RulePath) => literalPaths(projectRule(rule).cards).some(p => samePath(p,path));

// Numeric limits have an order. Time windows, including those crossing
// midnight, and nonliteral endpoints are not numeric limits.
export function assertNumericRange(start: unknown, end: unknown) {
  if (typeof start === "number" && typeof end === "number" && start > end)
    throw new RangeError("시작값은 끝값보다 클 수 없습니다.");
}

export function replaceConditionLiteral(rule: RuleJson, openedDraft: RuleJson, path: RulePath, operand: RuleJson) {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 조건 값 편집을 다시 여세요.");
  const value = decodeOperand(operand);
  if (!isConditionLiteral(rule, path) || value === undefined) throw new Error("이 조건 값은 간편 편집할 수 없습니다.");
  if (path.at(-2) === "between") {
    const bound = path.at(-1);
    const other = decodeOperand(getRuleValue(rule, [...path.slice(0, -1), bound === "start" ? "end" : "start"]));
    if (bound === "start") assertNumericRange(value, other);
    if (bound === "end") assertNumericRange(other, value);
  }
  return replaceRuleLeaf(rule,path,operand);
}

function commandSourceAt(rule: RuleJson, path: RulePath): CommandSource | undefined {
  const dataPath = path.slice(0,-2);
  const data = getRuleValue(rule,dataPath);
  const cmd = getRuleValue(rule,path);
  if (!isObject(data) || !isObject(cmd) || !Array.isArray(data.commands) ||
    Object.keys(data).some(k => !["devices","commands","sequence","id","metadata"].includes(k)) ||
    Object.keys(cmd).some(k => !["component","capability","command","arguments","id","metadata"].includes(k)) ||
    !Array.isArray(data.devices) || !data.devices.length || !data.devices.every(id => typeof id === "string" && id) ||
    typeof cmd.capability !== "string" || typeof cmd.command !== "string" ||
    (cmd.capability === "execute" && cmd.command === "execute") ||
    (cmd.component !== undefined && typeof cmd.component !== "string") ||
    (cmd.arguments !== undefined && (!Array.isArray(cmd.arguments) || cmd.arguments.some(v => decodeOperand(v) === undefined)))) return;
  return { path, dataPath, deviceIds: data.devices as string[], component: typeof cmd.component === "string" ? cmd.component : "main",
    capability: cmd.capability, name: cmd.command, args: (cmd.arguments ?? []) as JsonValue[],
    single: data.devices.length === 1 && data.commands.length === 1, singleCommand: data.commands.length === 1 };
}

function recognizedCommands(cards: RuleCard[]): RulePath[] {
  return cards.flatMap(card => [...(card.commands ?? []).map(c => c.path), ...recognizedCommands(card.cards ?? []),
    ...recognizedCommands(card.then ?? []), ...recognizedCommands(card.else ?? [])]);
}

export function commandSource(rule: RuleJson, path: RulePath): CommandSource | undefined {
  if (recognizedCommands(projectRule(rule).cards).some(p => samePath(p,path))) return commandSourceAt(rule,path);
}

export function commandSources(rule: RuleJson, cards: RuleCard[]) {
  const sources = new Map<string,CommandSource>();
  for (const path of recognizedCommands(cards)) {
    const source = commandSourceAt(rule,path);
    if (source) sources.set(formatPath(path),source);
  }
  return sources;
}

export function replaceCommand(rule: RuleJson, openedDraft: RuleJson, path: RulePath, selection: {
  deviceIds: string[]; component: string; capability: string; command: string; args: RuleJson[];
  checkedChoice?: TargetChoice;
}): RuleJson {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 편집을 다시 여세요.");
  const source = commandSource(rule, path);
  if (!source || !selection.component || !selection.capability || !selection.command ||
    !selection.deviceIds.length || selection.deviceIds.some(id => !id) ||
    (selection.capability === "execute" && selection.command === "execute") ||
    selection.args.some(v => decodeOperand(v) === undefined)) throw new Error("이 동작은 간편 편집할 수 없습니다.");
  const sameTarget = JSON.stringify(selection.deviceIds) === JSON.stringify(source.deviceIds);
  const sameCommand = source.component === selection.component && source.capability === selection.capability && source.name === selection.command;
  if ((!sameCommand || !sameTarget) && !source.singleCommand) throw new Error("여러 동작이 묶여 있어 설정값만 바꿀 수 있습니다.");
  if (source.deviceIds.length > 1 || selection.deviceIds.length > 1) {
    if (!sameCommand) throw new Error("여러 기기를 함께 제어할 때는 동작을 바꿀 수 없습니다.");
    if (!sameTarget && !checkedTargetsMatch(selection.checkedChoice, selection)) {
      throw new Error("선택한 기기의 동작과 설정값을 다시 확인하세요.");
    }
  }
  if (sameCommand && sameTarget && JSON.stringify(selection.args) === JSON.stringify(source.args)) return rule;
  const data = getRuleValue(rule,source.dataPath) as RuleJson;
  const commands = (data.commands as RuleJson[]).slice();
  const index = path.at(-1) as number;
  const cmd = { ...commands[index] };
  if (cmd.component !== undefined || source.component !== selection.component) cmd.component = selection.component;
  cmd.capability = selection.capability;
  cmd.command = selection.command;
  if (cmd.arguments !== undefined || selection.args.length) cmd.arguments = selection.args;
  commands[index] = cmd;
  return replaceRuleLeaf(rule,source.dataPath,{ ...data, devices: [...selection.deviceIds], commands });
}

function commandBoundaries(original: RuleJson, draft: RuleJson): RulePath[] {
  const paths: RulePath[] = [];
  for (const path of recognizedCommands(projectRule(original).cards)) {
    const old = commandSourceAt(original,path), next = commandSourceAt(draft,path);
    if (!old || !next) continue;
    const switched = old.singleCommand && next.singleCommand && (old.component !== next.component ||
      getRuleValue(original, [...path, "component"]) !== getRuleValue(draft, [...path, "component"]) ||
      old.name !== next.name || old.capability !== next.capability || JSON.stringify(old.deviceIds) !== JSON.stringify(next.deviceIds));
    paths.push(switched ? old.dataPath : [...path,"arguments"]);
  }
  return paths;
}

export function diffRule(original: RuleJson, draft: RuleJson): RuleDifference[] {
  const differences: RuleDifference[] = [];
  function compare(before: JsonValue | undefined, after: JsonValue | undefined, path: RulePath): void {
    if (before === after) return;
    if (Array.isArray(before) && Array.isArray(after)) {
      for (let index = 0; index < Math.max(before.length, after.length); index++) {
        compare(before[index], after[index], [...path, index]);
      }
      return;
    }
    if (isObject(before) && isObject(after)) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        compare(ownValue(before, key), ownValue(after, key), [...path, key]);
      }
      return;
    }
    differences.push({ path, before, after });
  }
  compare(original, draft, []);
  // Keep an explicitly edited arguments array as one review/revert boundary,
  // including added/removed elements or changed payload structure.
  const boundaries = [...commandBoundaries(original, draft),...literalPaths(projectRule(original).cards)];
  function collect(cards: RuleCard[]) {
    for (const card of cards) {
      boundaries.push(...(card.executeInputs ?? []).map(input => input.path));
      collect(card.cards ?? []); collect(card.then ?? []); collect(card.else ?? []);
    }
  }
  collect(projectRule(original).cards);
  const grouped: RuleDifference[] = [];
  for (const change of differences) {
    const path = boundaries.find(p => p.length <= change.path.length && p.every((v, i) => v === change.path[i]));
    if (!path) grouped.push(change);
    else if (!grouped.some(c => samePath(c.path, path))) grouped.push({ path, before: getRuleValue(original, path), after: getRuleValue(draft, path) });
  }
  return grouped;
}

export function formatPath(path: RulePath): string {
  return "$" + path.map((segment) => {
    if (typeof segment === "number") return `[${segment}]`;
    return /^[A-Za-z_$][\w$]*$/.test(segment) ? `.${segment}` : `[${JSON.stringify(segment)}]`;
  }).join("");
}
