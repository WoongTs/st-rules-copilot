import { DURATION_UNIT_LABELS, formatPath, getRuleValue, projectRule, type JsonValue, type RuleCard, type RuleCondition, type RuleJson, type RulePath, type RuleProjection } from "./draft-model.ts";
import type { ReviewChange } from "./review-changes";
import { decodeOperand } from "./operand.ts";
import { deviceReadingLabel } from "./rule-projection.ts";
import { durationText } from "./duration-display.ts";
import { timeConditionSource, timeConditionText } from "./time-condition-edit.ts";
import { attributeLabel, booleanLabel, commandValueLabel, comparisonLabel, componentLabel, conditionValueLabel, reverseComparison, triggerLabel } from "./command-labels.ts";
import type { ArgumentPreview, ConditionLiteral, RuleDuration } from "./rule-types";

export function nodeId(path: RulePath): string { return `editor-node-${encodeURIComponent(JSON.stringify(path))}`; }
export function editButtonId(kind: string, key = ""): string { return `editor-edit-${kind}-${encodeURIComponent(key)}`; }
const samePath = (a: RulePath, b: RulePath) => a.length === b.length && a.every((v, i) => v === b[i]);
const text = (v: unknown) => v === undefined ? "없음" : typeof v === "string" ? v : JSON.stringify(v);

function dayLabel(days?: string) {
  if (!days || days === "매일") return days;
  const selected = days.replace(/요일$/, "").split("·");
  const week = "월화수목금토일";
  const ordered = week.split("").filter(day => selected.includes(day));
  if (ordered.join("") === "월화수목금") return "평일";
  if (ordered.join("") === "토일") return "주말";
  if (ordered.length === 7) return "매일";
  if (ordered.length >= 3 && week.includes(ordered.join(""))) return ordered[0] + "~" + ordered.at(-1);
  return ordered.join("·") + (ordered.length === 1 ? "요일" : "");
}

/** Only rephrase unambiguous projections. Keep the original calendar in the rule. */
export function schedulePresentation(summary?: string) {
  const interval = summary?.match(/^(\d+)분마다$/);
  if (interval) return { title: durationText(Number(interval[1]), "Minute") + "마다", detail: undefined };
  const clock = summary?.match(/^(\d{2}:\d{2}(?::\d{2})?)(?: · (매일|[일월화수목금토·]+요일))?(?: · (.*))?$/);
  const offset = (base: string, amount: string, unit: string, compact = false) => {
    const value = Number(amount);
    if (value === 0) return base;
    const span = compact && unit === "분" ? durationText(Math.abs(value), "Minute") : Math.abs(value) + unit;
    return `${base} ${span} ${value < 0 ? "전" : "후"}`;
  };
  const describeOffset = (text?: string) => text
    ?.replace(/(일출|일몰|정오|자정|현재) · 오프셋 (-?\d+(?:\.\d+)?)(초|분|시간|일)(?= · |$)/, (_, base, amount, unit) => offset(base, amount, unit))
    .replace("오프셋 ", "기준 시각과의 차이 ");
  if (clock) return { title: [dayLabel(clock[2]), clock[1]].filter(Boolean).join(" "),
    detail: describeOffset(clock[3]) };
  const sun = summary?.match(/^(?:(매일|[일월화수목금토·]+요일) · )?(일출|일몰)(?: · 오프셋 (-?\d+(?:\.\d+)?)(초|분|시간))?(?: · ((?:장소|시간대) .*))?$/);
  if (sun) return { title: [dayLabel(sun[1]), sun[3] ? offset(sun[2], sun[3], sun[4], true) : sun[2]].filter(Boolean).join(" "), detail: sun[5] };
  return { title: describeOffset(summary) || "일정 원문 확인", detail: undefined };
}

export type ReviewDescription = { title: string; summary?: { title: string; before?: string; after?: string }; context?: string; before: string; after: string; nodePath?: RulePath; commandPath?: RulePath; raw?: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function operandType(operand: unknown) {
  if (!isRecord(operand)) return;
  const keys = Object.keys(operand).filter(key => key !== "type");
  if (keys.length === 1 && (operand.type === undefined || operand.type === keys[0])) return keys[0];
}

function argumentValue(operand: unknown, deviceName?: DeviceName, code?: string, index = 0): string | undefined {
  if (!isRecord(operand)) return;
  const kind = operandType(operand);
  if (!kind) return;
  const value = operand[kind];
  if (kind === "device") return readingLabel(value, deviceName);
  if ((kind === "string" && typeof value === "string") || (kind === "boolean" && typeof value === "boolean")
    || (kind === "integer" && Number.isSafeInteger(value)) || (kind === "decimal" && Number.isFinite(value))) {
    if (code) {
      const label = commandValueLabel(code, index, value);
      if (label) return label;
    }
    if (typeof value === "boolean") return booleanLabel(value);
    return value === "" ? "빈 값" : JSON.stringify(value);
  }
}

export function executePayloadPath(code: string, args: unknown): string | undefined {
  if (code !== "execute.execute" || !Array.isArray(args) || args.length !== 2) return;
  const [path, payload] = args;
  if (operandType(path) === "string" && typeof path.string === "string" && path.string.startsWith("/")
    && operandType(payload) === "map" && isRecord(payload.map)) return path.string;
}

/** Only collapse this exact command. Other fields must remain visible in the preview. */
export function soundbarNightModeLabel(code: string, args: unknown) {
  if (!Array.isArray(args) || executePayloadPath(code, args) !== "/sec/networkaudio/advancedaudio") return;
  const map = args[1].map;
  if (Object.keys(map).length !== 1) return;
  const operand = map["x.com.samsung.networkaudio.nightmode"];
  if (!isRecord(operand) || operandType(operand) !== "integer") return;
  if (operand.integer === 1) return "야간 모드 켜기";
  if (operand.integer === 0) return "야간 모드 끄기";
}

/** A single text operand can be edited without exposing the path or a generic payload editor. */
export function executeMessage(args: JsonValue | undefined) {
  if (!Array.isArray(args) || !executePayloadPath("execute.execute", args)) return;
  const [path, payload] = args;
  if (!isRecord(payload) || !isRecord(payload.map)) return;
  const keys = Object.keys(payload.map);
  const key = keys[0];
  if (keys.length !== 1 || (key !== "message" && key !== "text")) return;
  const operand = payload.map[key];
  if (!isRecord(operand) || operandType(operand) !== "string" || typeof operand.string !== "string") return;
  return {
    text: operand.string,
    replace(text: string): JsonValue[] {
      if (text === operand.string) return args;
      return [path, { ...payload, map: { [key]: { ...operand, string: text } } }];
    }
  };
}

type DeviceName = (id: string) => string | undefined;
const readingFields = new Set(["devices", "component", "capability", "attribute", "path", "aggregation", "trigger"]);
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

// Only render a reference. Never turn the source into a scalar or fetch its status.
function readingLabel(source: unknown, deviceName?: DeviceName): string | undefined {
  if (!isRecord(source)) return;
  const { devices, component, capability, attribute, trigger, path, aggregation } = source;
  if (!Array.isArray(devices) || !devices.length || !devices.every(nonempty) ||
    !nonempty(capability) || !nonempty(attribute) || (component !== undefined && !nonempty(component)) ||
    (path !== undefined && !nonempty(path)) || (aggregation !== undefined && !nonempty(aggregation)) ||
    (trigger !== undefined && trigger !== "Always" && trigger !== "Never" && trigger !== "Auto") ||
    Object.keys(source).some(key => !readingFields.has(key))) return;
  const names = devices.map(id => deviceName?.(id) || `기기명 미확인 (${id})`).join(", ");
  const label = deviceReadingLabel(names, source as RuleJson);
  return trigger ? `${label} (${triggerLabel(trigger)})` : label;
}

/** Each argument keeps its array position, even when only the raw operand is understood. */
export function argumentPreview(args: unknown, code?: string, deviceName?: DeviceName): ArgumentPreview[] {
  if (args === undefined) return [];
  if (!Array.isArray(args)) return [{ value: "설정값 확인", raw: true }];
  const previews: ArgumentPreview[] = [];
  args.slice(0, 6).forEach((arg, index) => {
    const label = argumentValue(arg, deviceName, code, index);
    if (label !== undefined) { previews.push({ value: label }); return; }
    if (isRecord(arg) && operandType(arg) === "map" && isRecord(arg.map)) {
      const entries = Object.entries(arg.map);
      if (entries.length) {
        for (const [key, operand] of entries.slice(0, 4)) {
          const value = argumentValue(operand, deviceName);
          previews.push(value === undefined ? { key, value: "원문 확인", raw: true } : { key, value });
        }
        if (entries.length > 4) previews.push({ value: `맵의 나머지 ${entries.length - 4}개 · 원문 확인`, raw: true });
        return;
      }
    }
    previews.push({ value: `설정값 ${index + 1} 확인`, raw: true });
  });
  if (args.length > 6) previews.push({ value: `나머지 설정값 ${args.length - 6}개 확인`, raw: true });
  return previews;
}

export function actionLabel(card: RuleCard, draft: RuleJson): string {
  if (card.kind === "sleep") return `${card.duration ? durationText(card.duration.value, card.duration.unit) : card.summary ?? ""} 대기`.trim();
  if (card.kind === "every") return schedulePresentation(card.summary).title;
  if (card.kind === "command") {
    const names = card.commands?.map(command => {
      const args = command.argumentsPath ? getRuleValue(draft, command.argumentsPath) : undefined;
      const values = (command.displayArguments ?? argumentPreview(args, command.code)).map(arg => arg.key === undefined ? arg.value : `${arg.key} = ${arg.value}`);
      return [command.name, ...values].join(" ");
    }) ?? [];
    return [card.commandDevices, ...names].filter(Boolean).join(" · ");
  }
  if (card.kind === "if") return `조건 ${card.decision} (if)`;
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
  return preview.map(arg => arg.key === undefined ? arg.value : `${arg.key} = ${arg.value}`).join(" · ") || "설정값 없음";
}

function describeTerm(term: NonNullable<RuleCondition["terms"]>[number]) {
  return term.deviceName ? `${term.text} (${triggerLabel(term.trigger)})` : term.text;
}

function comparisonText(condition: RuleCondition, rule: RuleJson) {
  const [left, right, end] = condition.terms!;
  if (end) return [describeTerm(left), describeTerm(right), "~", describeTerm(end), condition.qualifier].filter(Boolean).join(" ");
  const symbol = condition.operator!;
  const literal = condition.literals?.[0];
  if (literal && !condition.qualifier) {
    const reversed = literal.term === 0;
    const value = reversed ? left : right;
    const target = reversed ? right : left;
    const raw = decodeOperand(getRuleValue(rule, literal.path));
    const state = symbol === "=" && typeof raw !== "number";
    const operator = state ? "" : comparisonLabel(reversed ? reverseComparison(symbol) : symbol);
    return [describeTerm(target), conditionValueLabel(literal.capability, literal.attribute, raw) ?? value.text, operator].filter(Boolean).join(" ");
  }
  if (left.deviceName && right.deviceName && !condition.qualifier) return [describeTerm(left), describeTerm(right), comparisonLabel(symbol)].join(" ");
  return [describeTerm(left), symbol, describeTerm(right), condition.qualifier].filter(Boolean).join(" ");
}

/** Describe the condition alone. Its owner can contain unrelated action branches. */
function conditionLabel(condition: RuleCondition, rule: RuleJson): { title: string; value: string } {
  if (condition.children || condition.terms?.length === 1) {
    const duration = condition.duration;
    const value = [
      condition.title,
      duration && durationText(duration.value, duration.unit),
      ...(condition.children?.map(child => conditionLabel(child, rule).value) ?? condition.terms!.map(describeTerm))
    ].filter(Boolean).join(" · ");
    return { title: "판단 방식", value };
  }
  if (!condition.terms) return { title: "조건 상세", value: condition.title };
  const time = timeConditionSource(rule, condition);
  if (time) return { title: condition.path.at(-1) === "between" ? "시간 구간" : "시각 비교", value: timeConditionText(time) };
  const pair = getRuleValue(rule, condition.path);
  if (condition.path.at(-1) === "equals" && isRecord(pair)) {
    for (const [target, literal] of [[pair.left, pair.right], [pair.right, pair.left]]) {
      if (isRecord(target) && isRecord(target.location) && target.location.attribute === "Mode" &&
        isRecord(literal) && typeof literal.string === "string") return { title: "장소 모드", value: condition.modeName ?? literal.string };
    }
  }
  return { title: condition.path.at(-1) === "between" ? "범위 비교" : "기기 상태", value: comparisonText(condition, rule) };
}

function conditionReview(change: ReviewChange, original: RuleJson, draft: RuleJson) {
  const { previous, current, parts } = change.comparison!;
  if (change.grouped === "operand") {
    return { title: "감지 대상", before: describeTerm(previous.terms![0]), after: describeTerm(current.terms![0]) };
  }
  if (parts.length === 1 && samePath(parts[0].path, [...current.path, "aggregation"])) {
    const value = (condition: RuleCondition) => condition.qualifier?.replace(/^여러 값 처리 방식 · /, "") ?? "기본값";
    return { title: "여러 값 처리 방식", before: value(previous), after: value(current) };
  }
  const before = conditionLabel(previous, original), after = conditionLabel(current, draft);
  const tracked = (condition: RuleCondition) => ["changes", "remains"].includes(String(condition.path.at(-1)));
  if (tracked(previous) || tracked(current)) return {
    title: "판단 방식",
    before: (tracked(previous) ? "" : "일반 조건 · ") + before.value,
    after: (tracked(current) ? "" : "일반 조건 · ") + after.value,
  };
  return { title: after.title, before: before.value, after: after.value };
}

export function describeChange(change: ReviewChange, original: RuleJson, draft: RuleJson, projection: RuleProjection, originalProjection?: RuleProjection): ReviewDescription {
  if (samePath(change.path, ["name"])) return { title: "룰 이름", before: text(change.before), after: text(change.after) };
  const literalText = (literal: ConditionLiteral, raw: JsonValue | undefined) => {
    const value = decodeOperand(raw);
    const label = conditionValueLabel(literal.capability, literal.attribute, value) ?? argumentPreview([raw])[0].value;
    return typeof value === "number" && literal.unit ? label + literal.unit : label;
  };
  let result: ReviewDescription | undefined;
  function describeDuration(duration: RuleDuration | undefined, title: string, nodePath: RulePath, context: string[]) {
    if (!duration) return;
    // A grouped review combines a number and a unit into a single edit.
    if (samePath(change.path, duration.unitPath.slice(0, -1))) {
      const before = getRuleValue(original, duration.valuePath);
      const beforeUnit = getRuleValue(original, duration.unitPath);
      if (typeof before === "number" && typeof beforeUnit === "string" && Object.hasOwn(DURATION_UNIT_LABELS, beforeUnit)) {
        const from = durationText(before, beforeUnit);
        const to = durationText(duration.value, duration.unit);
        // A unit-only conversion still needs two distinguishable review values.
        result = { title, context: context.join(" · "), nodePath,
          before: from === to ? before + DURATION_UNIT_LABELS[beforeUnit] : from,
          after: from === to ? duration.value + DURATION_UNIT_LABELS[duration.unit] : to };
      }
      return;
    }
    if (samePath(change.path, duration.valuePath)) {
      const oldUnit = getRuleValue(original, duration.unitPath);
      const newUnit = getRuleValue(draft, duration.unitPath);
      const suffix = oldUnit === newUnit && typeof oldUnit === "string" ? DURATION_UNIT_LABELS[oldUnit] ?? oldUnit : "";
      const withUnit = (value: JsonValue | undefined, unit: JsonValue | undefined) =>
        text(value) + (typeof unit === "string" ? DURATION_UNIT_LABELS[unit] ?? unit : "");
      result = {
        title: title + " · 값", context: context.join(" · "), nodePath,
        summary: { title, before: withUnit(change.before, oldUnit), after: withUnit(change.after, newUnit) },
        before: text(change.before) + suffix, after: text(change.after) + suffix
      };
    }
    if (samePath(change.path, duration.unitPath)) result = {
      title: title + " · 단위", context: context.join(" · "), before: DURATION_UNIT_LABELS[String(change.before)] ?? text(change.before),
      after: DURATION_UNIT_LABELS[String(change.after)] ?? text(change.after), nodePath
    };
  }
  function walk(cards: RuleCard[], parents: string[]) {
    for (const card of cards) {
      const context = [...parents, ...(card.kind === "every" ? [schedulePresentation(card.summary).title] : [])];
      describeDuration(card.duration, "대기 시간", card.path, context);
      const search = (cards: RuleCard[]): RuleCard | undefined => {
        for (const item of cards) {
          if (samePath(item.path,card.path)) return item;
          const nested = search([...(item.cards ?? []), ...(item.then ?? []), ...(item.else ?? [])]);
          if (nested) return nested;
        }
      };
      if (card.kind === "location" && samePath(change.path, [...card.path, "location", "mode"])) {
        result = { title: "장소 모드 변경", context: context.join(" · "), nodePath: card.path,
          before: search(originalProjection?.cards ?? [])?.modeName ?? text(change.before), after: card.modeName ?? text(change.after) };
      }
      if (change.grouped === "schedule" && card.kind === "every" && samePath(change.path.slice(0, -2), card.path)) {
        const before = search((originalProjection ?? projectRule(original)).cards);
        const oldTitle = schedulePresentation(before?.summary).title;
        const newTitle = schedulePresentation(card.summary).title;
        if (before?.kind === "every" && oldTitle !== newTitle) {
          result = { title: card.title,
            context: parents.join(" · "), before: oldTitle, after: newTitle, nodePath: card.path };
        }
      } else if (card.kind === "every" && samePath(change.path, [...card.path, "every", "specific", "offset", "value", "integer"])) {
        const before = search((originalProjection ?? projectRule(original)).cards);
        const oldTime = schedulePresentation(before?.summary).title;
        const newTime = schedulePresentation(card.summary).title;
        if (before?.kind === "every" && oldTime !== newTime) {
          result = { title: card.title, context: parents.join(" · "), before: oldTime, after: newTime, nodePath: card.path };
        }
      }
      const describeConditions = (conditions: NonNullable<RuleCard["conditions"]>) => {
        for (const condition of conditions) {
          if (change.comparison && samePath(change.comparison.current.path, condition.path)) {
            const { title, before, after } = conditionReview(change, original, draft);
            if (before !== after) result = {
              title: `조건 ${card.decision} (if) · ${title}`, context: context.join(" · "), before, after, nodePath: condition.path
            };
          }
          describeDuration(condition.duration, "유지 시간", condition.path, [...context, `조건 ${card.decision} (if)`]);
          const literal = condition.literals?.find(l => samePath(l.path,change.path));
          if (literal) result = { title: `조건 ${card.decision} (if) · ${literal.subject} ${literal.label}`,
            summary: { title: [attributeLabel(literal.capability, literal.attribute), condition.path.at(-1) === "between" ? literal.label : "기준"].filter(Boolean).join(" ") },
            context: context.join(" · "), before: literalText(literal, change.before),
            after: literalText(literal, change.after), nodePath: condition.path };
          describeConditions(condition.children ?? []);
        }
      };
      describeConditions(card.conditions ?? []);
      const command = card.commands?.find(cmd => cmd.code !== "execute.execute" &&
        (samePath(change.path,[...cmd.path,"arguments"]) || samePath(change.path,cmd.path.slice(0,-2))));
      if (command) {
        const before = search((originalProjection ?? projectRule(original)).cards);
        // A structural replacement may put a command where no command existed.
        // Only pair commands at the same path; the raw difference remains available otherwise.
        const previous = before?.commands?.find(c => samePath(command.path,c.path));
        const render = (item: RuleCard, cmd: typeof command, rule: RuleJson) => {
          const args = cmd.argumentsPath && getRuleValue(rule,cmd.argumentsPath);
          return [item.commandDevices,cmd.component && cmd.component !== "main" && cmd.component !== item.commandDevices && componentLabel(cmd.component),cmd.name,...(cmd.displayArguments ?? argumentPreview(args, cmd.code)).map(a => a.value)].filter(Boolean).join(" · ");
        };
        if (before && previous) result = { title: "기기 동작 변경", context: context.join(" · "), before: render(before,previous,original), after: render(card,command,draft),
          commandPath: command.path, nodePath: card.commands!.length === 1 ? card.path : command.path };
      }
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
      walk(card.then ?? [], [...context, `조건 ${card.decision} (if) · 맞으면 (then)`]);
      walk(card.else ?? [], [...context, `조건 ${card.decision} (if) · 아니면 (else)`]);
    }
  }
  walk(projection.cards, []);
  return result ?? { title: "초안 값 변경", context: formatPath(change.path), before: text(change.before), after: text(change.after), raw: true };
}
