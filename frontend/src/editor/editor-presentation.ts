import { DURATION_UNIT_LABELS, formatPath, getRuleValue, projectRule, type JsonValue, type RuleCard, type RuleDifference, type RuleJson, type RulePath, type RuleProjection } from "./draft-model.ts";
import { decodeOperand } from "./command-input.ts";
import { conditionValueLabel } from "./command-labels.ts";
import type { ArgumentPreview } from "./rule-types";

export function nodeId(path: RulePath): string { return `editor-node-${encodeURIComponent(JSON.stringify(path))}`; }
export function editButtonId(kind: string, key = ""): string { return `editor-edit-${kind}-${encodeURIComponent(key)}`; }
const samePath = (a: RulePath, b: RulePath) => a.length === b.length && a.every((v, i) => v === b[i]);
const text = (v: unknown) => v === undefined ? "없음" : typeof v === "string" ? v : JSON.stringify(v);

/** Only shorten the clock form emitted by our calendar projection. All remaining text stays available. */
export function schedulePresentation(summary?: string) {
  const match = summary?.match(/^(\d{2}:\d{2}(?::\d{2})?)(?: · (매일|[일월화수목금토·]+요일))?(?: · (.*))?$/);
  return match ? { title: [match[1], match[2]].filter(Boolean).join(" · "), detail: match[3] }
    : { title: summary || "일정 원문 확인", detail: undefined };
}

export type ReviewDescription = { title: string; context?: string; before: string; after: string; nodePath?: RulePath; commandPath?: RulePath; raw?: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function operandType(operand: unknown) {
  if (!isRecord(operand)) return;
  const keys = Object.keys(operand).filter(key => key !== "type");
  if (keys.length === 1 && (operand.type === undefined || operand.type === keys[0])) return keys[0];
}

function literal(operand: unknown): string | undefined {
  if (!isRecord(operand)) return;
  const kind = operandType(operand);
  if (!kind) return;
  const value = operand[kind];
  if ((kind === "string" && typeof value === "string") || (kind === "boolean" && typeof value === "boolean")
    || (kind === "integer" && Number.isSafeInteger(value)) || (kind === "decimal" && Number.isFinite(value))) {
    return JSON.stringify(value);
  }
}

export function executePayloadPath(code: string, args: unknown): string | undefined {
  if (code !== "execute.execute" || !Array.isArray(args) || args.length !== 2) return;
  const [path, payload] = args;
  if (operandType(path) === "string" && typeof path.string === "string" && path.string.startsWith("/")
    && operandType(payload) === "map" && isRecord(payload.map)) return path.string;
}

/** Each argument keeps its array position, even when only the raw operand is understood. */
export function argumentPreview(args: unknown): ArgumentPreview[] {
  if (args === undefined) return [];
  if (!Array.isArray(args)) return [{ value: "인수 원문 확인", raw: true }];
  const previews: ArgumentPreview[] = [];
  args.slice(0, 6).forEach((arg, index) => {
    const scalar = literal(arg);
    if (scalar !== undefined) { previews.push({ value: scalar }); return; }
    if (isRecord(arg) && operandType(arg) === "map" && isRecord(arg.map)) {
      const entries = Object.entries(arg.map);
      if (entries.length) {
        for (const [key, operand] of entries.slice(0, 4)) {
          const value = literal(operand);
          previews.push(value === undefined ? { key, value: "원문 확인", raw: true } : { key, value });
        }
        if (entries.length > 4) previews.push({ value: `맵의 나머지 ${entries.length - 4}개 · 원문 확인`, raw: true });
        return;
      }
    }
    previews.push({ value: `인수 ${index + 1} 원문 확인`, raw: true });
  });
  if (args.length > 6) previews.push({ value: `나머지 인수 ${args.length - 6}개 · 원문 확인`, raw: true });
  return previews;
}

export function actionLabel(card: RuleCard, draft: RuleJson): string {
  if (card.kind === "sleep") return `${card.summary ?? ""} 대기`.trim();
  if (card.kind === "command") {
    const names = card.commands?.map(command => {
      const args = command.argumentsPath ? getRuleValue(draft, command.argumentsPath) : undefined;
      const values = (command.displayArguments ?? argumentPreview(args)).map(arg => arg.key === undefined ? arg.value : `${arg.key} = ${arg.value}`);
      return [command.name, ...values].join(" ");
    }) ?? [];
    return [card.commandDevices, ...names].filter(Boolean).join(" · ");
  }
  if (card.kind === "if") return `조건 ${card.decision}`;
  return card.summary ?? card.title;
}

function shortJson(value: JsonValue | undefined) {
  const raw = JSON.stringify(value) ?? "없음";
  return raw.length > 180 ? `${raw.slice(0, 180)}… (전체 JSON 보기)` : raw;
}

function reviewArguments(value: JsonValue | undefined, skipPath: boolean): string {
  const operands = skipPath && Array.isArray(value) ? value.slice(1) : value;
  const preview = argumentPreview(operands);
  if (preview.some(arg => arg.raw)) return shortJson(operands);
  return preview.map(arg => arg.key === undefined ? arg.value : `${arg.key} = ${arg.value}`).join(" · ") || "인수 없음";
}

export function describeChange(change: RuleDifference, original: RuleJson, draft: RuleJson, projection: RuleProjection, originalProjection?: RuleProjection): ReviewDescription {
  if (samePath(change.path, ["name"])) return { title: "룰 이름", before: text(change.before), after: text(change.after) };
  let result: ReviewDescription | undefined;
  function walk(cards: RuleCard[], parents: string[]) {
    for (const card of cards) {
      const context = [...parents, ...(card.kind === "every" ? [schedulePresentation(card.summary).title] : [])];
      const duration = card.duration;
      const describeConditions = (conditions: NonNullable<RuleCard["conditions"]>) => {
        for (const condition of conditions) {
          const literal = condition.literals?.find(l => samePath(l.path,change.path));
          if (literal) result = { title: `조건 ${card.decision} · ${literal.subject} ${literal.label}`,
            context: context.join(" · "),before: conditionValueLabel(literal.capability,literal.attribute,decodeOperand(change.before)) ?? argumentPreview([change.before])[0].value,
            after: conditionValueLabel(literal.capability,literal.attribute,decodeOperand(change.after)) ?? argumentPreview([change.after])[0].value, nodePath:condition.path };
          describeConditions(condition.children ?? []);
        }
      };
      describeConditions(card.conditions ?? []);
      const command = card.commands?.find(cmd => cmd.code !== "execute.execute" &&
        (samePath(change.path,[...cmd.path,"arguments"]) || samePath(change.path,cmd.path.slice(0,-2))));
      if (command) {
        const search = (cards: RuleCard[]): RuleCard | undefined => {
          for (const item of cards) {
            if (samePath(item.path,card.path)) return item;
            const nested = search([...(item.cards ?? []), ...(item.then ?? []), ...(item.else ?? [])]);
            if (nested) return nested;
          }
        };
        const before = search((originalProjection ?? projectRule(original)).cards);
        const render = (item: RuleCard, rule: RuleJson) => {
          const cmd = item.commands!.find(c => samePath(command.path,c.path))!;
          const args = cmd.argumentsPath && getRuleValue(rule,cmd.argumentsPath);
          return [item.commandDevices,cmd.component !== "main" && cmd.component !== item.commandDevices && cmd.component,cmd.name,...(cmd.displayArguments ?? argumentPreview(args)).map(a => a.value)].filter(Boolean).join(" · ");
        };
        if (before) result = { title: "기기 동작 변경", context: context.join(" · "), before: render(before,original), after: render(card,draft),
          commandPath: command.path, nodePath: card.commands!.length === 1 ? card.path : command.path };
      }
      if (duration && samePath(change.path, duration.valuePath)) {
        const oldUnit = getRuleValue(original, duration.unitPath);
        const newUnit = getRuleValue(draft, duration.unitPath);
        const suffix = oldUnit === newUnit && typeof oldUnit === "string" ? DURATION_UNIT_LABELS[oldUnit] ?? oldUnit : "";
        result = { title: "대기 시간 · 값", context: context.join(" · "), before: `${text(change.before)}${suffix}`, after: `${text(change.after)}${suffix}`, nodePath: card.path };
      }
      if (duration && samePath(change.path, duration.unitPath)) result = {
        title: "대기 시간 · 단위", context: context.join(" · "), before: DURATION_UNIT_LABELS[String(change.before)] ?? text(change.before),
        after: DURATION_UNIT_LABELS[String(change.after)] ?? text(change.after), nodePath: card.path,
      };
      const execute = card.executeInputs?.find(input => samePath(input.path, change.path));
      if (execute) {
        const previousPath = executePayloadPath("execute.execute", change.before);
        const skipPath = !!previousPath && previousPath === executePayloadPath("execute.execute", change.after);
        const command = card.commands?.find(c => c.argumentsPath && samePath(c.argumentsPath, change.path));
        const before = reviewArguments(change.before, skipPath);
        const after = reviewArguments(change.after, skipPath);
        result = {
          title: `${execute.label} 변경`, context: [...context, card.commandDevices].filter(Boolean).join(" · "),
          before: before === after ? shortJson(change.before) : before,
          after: before === after ? shortJson(change.after) : after,
          nodePath: card.commands && card.commands.length > 1 ? command?.path : card.path, raw: true,
        };
      }
      walk(card.cards ?? [], context);
      walk(card.then ?? [], [...context, `조건 ${card.decision} · 맞으면`]);
      walk(card.else ?? [], [...context, `조건 ${card.decision} · 아니면`]);
    }
  }
  walk(projection.cards, []);
  return result ?? { title: "초안 값 변경", context: formatPath(change.path), before: text(change.before), after: text(change.after), raw: true };
}
