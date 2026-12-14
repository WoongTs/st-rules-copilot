import { getRuleValue, replaceRuleLeaf, type JsonValue, type RuleCondition, type RuleJson, type RulePath } from "./draft-model.ts";
import { durationText } from "./duration-display.ts";
import { comparisonLabel, reverseComparison } from "./command-labels.ts";
import { findCondition } from "./condition-path.ts";
import { readTimePoint, timeDays, updateTimePoint, WEEKDAYS, type TimePointInput } from "./schedule-edit.ts";

type Slot = "start" | "end" | "left" | "right";
export type TimeConditionInput = TimePointInput[];
export type TimeConditionSource = {
  path: RulePath;
  input: TimeConditionInput;
  fields: { key: Slot; label: string; integer: boolean; context: string }[];
  now: string;
  operator: string;
};

function known(value: JsonValue | undefined, keys: string[]): value is RuleJson {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every(key => key === "id" || key === "metadata" || keys.includes(key));
}

function timeOperand(value: JsonValue) {
  if (!known(value, ["time", "type"]) || (value.type !== undefined && value.type !== "time")) return;
  if (value.time && typeof value.time === "object" && !Array.isArray(value.time)) return value.time;
}

function context(time: RuleJson) {
  const days = Array.isArray(time.daysOfWeek) ? time.daysOfWeek : [];
  const weekdays = WEEKDAYS.flatMap((day, i) => days.includes(day) ? ["월화수목금토일"[i]] : []);
  const details = [weekdays.length && (weekdays.length === 7 ? "매일" : weekdays.join("·") + "요일"),
    time.timeZoneId && `시간대 ${time.timeZoneId}`, time.locationId && `장소 ${time.locationId}`].filter(Boolean);
  return details.length ? ` (${details.join(" · ")})` : "";
}

/** Preserve the actual position of Now, even when the UI puts it first. */
export function timeConditionSource(rule: RuleJson, condition: RuleCondition): TimeConditionSource | undefined {
  const { path, operator } = condition;
  if (condition.kind !== "comparison" || !operator) return;
  const range = path.at(-1) === "between";
  const pair = getRuleValue(rule, path);
  if (!known(pair, range ? ["value", "start", "end"] : ["left", "right"])) return;
  const reversed = !range && timeOperand(pair.right)?.reference === "Now";
  const now = timeOperand(pair[range ? "value" : reversed ? "right" : "left"]);
  if (!now || now.reference !== "Now" || now.offset !== undefined || !timeDays(now)) return;
  const keys: Slot[] = range ? ["start", "end"] : [reversed ? "left" : "right"];
  const fields: TimeConditionSource["fields"] = [];
  const input: TimeConditionInput = [];
  for (const key of keys) {
    const time = timeOperand(pair[key]);
    if (!time) return;
    const point = readTimePoint(time);
    if (!point) return;
    const label = key === "start" ? "시작 시각" : key === "end" ? "종료 시각" : "기준 시각";
    fields.push({ key, label, integer: point.integer, context: context(time) });
    input.push(point.input);
  }
  return { path, input, fields, now: "현재 시각" + context(now), operator: reversed ? reverseComparison(operator) : operator };
}

export function timeValuesText(source: TimeConditionSource) {
  const values = source.input.map((point, index) => {
    const extra = source.fields[index].context;
    if (point.kind === "clock") return point.time + extra;
    const base = point.reference === "Sunrise" ? "일출" : "일몰";
    const offset = Number(point.amount) ? ` ${durationText(Number(point.amount), point.unit)} ${point.before ? "전" : "후"}` : "";
    return base + offset + extra;
  });
  return values.length === 2 ? values.join(" ~ ") : values[0] + " " + comparisonLabel(source.operator);
}

export function timeConditionText(source: TimeConditionSource) {
  return `${source.now} ${timeValuesText(source)}`;
}

export function replaceTimeCondition(rule: RuleJson, openedDraft: RuleJson, path: RulePath, input: TimeConditionInput) {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 시간 조건을 다시 여세요.");
  const condition = findCondition(rule, path);
  const source = condition && timeConditionSource(rule, condition);
  if (!source || !Array.isArray(input) || input.length !== source.fields.length) {
    throw new Error("이 시간 조건은 편집할 수 없습니다.");
  }
  let draft = rule;
  for (const [i, field] of source.fields.entries()) {
    const target = [...source.path, field.key, "time"];
    const time = getRuleValue(rule, target) as RuleJson;
    const next = updateTimePoint(time, source.input[i], input[i], field.integer);
    draft = replaceRuleLeaf(draft, target, next);
  }
  return draft;
}
