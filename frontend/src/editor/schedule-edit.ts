import {
  DURATION_UNIT_LABELS, getRuleValue, projectRule, replaceRuleLeaf,
  type JsonValue, type RuleCard, type RuleJson, type RulePath,
} from "./draft-model.ts";
import { decodeOperand } from "./operand.ts";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const CLOCK_UNITS: Readonly<Record<string, number>> = { Hour: 3600, Minute: 60, Second: 1 };
type Day = typeof WEEKDAYS[number];
export type TimePointInput =
  | { kind: "clock"; time: string }
  | { kind: "solar"; reference: "Sunrise" | "Sunset"; before: boolean; amount: string; unit: string };
export type ScheduleInput =
  | (TimePointInput & { days: Day[] })
  | { kind: "interval"; amount: string; unit: string };

export type ScheduleSource = { path: RulePath; input: ScheduleInput; integer: boolean };

function record(value: JsonValue | undefined): value is RuleJson {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function knownFields(value: RuleJson, fields: string[]) {
  return Object.keys(value).every(k => k === "id" || k === "metadata" || fields.includes(k));
}

function readInterval(data: JsonValue, offset: boolean) {
  if (!record(data) || !knownFields(data, ["value", "unit"]) || !record(data.value) ||
      typeof data.unit !== "string" || !Object.hasOwn(offset ? CLOCK_UNITS : DURATION_UNIT_LABELS, data.unit)) return;
  const amount = decodeOperand(data.value);
  if (typeof amount !== "number" || (!offset && amount <= 0)) return;
  return { amount, unit: data.unit, integer: Object.hasOwn(data.value, "integer") };
}

function validDays(days: JsonValue): days is Day[] {
  return Array.isArray(days) && days.length > 0 && days.length <= WEEKDAYS.length &&
    new Set(days).size === days.length && days.every(day => WEEKDAYS.some(key => key === day));
}

function clockText(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return pad(Math.floor(seconds / 3600)) + ":" + pad(Math.floor(seconds / 60) % 60) +
    (seconds % 60 ? ":" + pad(seconds % 60) : "");
}

/** Only editable recurring schedules have a control. Never infer a date, zone, or day rollover. */
export function scheduleSource(rule: RuleJson, card: RuleCard): ScheduleSource | undefined {
  if (card.kind !== "every") return;
  const path = [...card.path, "every"];
  const every = getRuleValue(rule, path);
  if (!record(every) || !Array.isArray(every.actions) || !knownFields(every, ["specific", "interval", "actions", "sequence"]) ||
      (every.specific === undefined) === (every.interval === undefined)) return;
  if (every.interval !== undefined) {
    const span = readInterval(every.interval, false);
    if (!span) return;
    return { path: [...path, "interval"], integer: span.integer,
      input: { kind: "interval", amount: String(span.amount), unit: span.unit } };
  }

  const point = readTimePoint(every.specific);
  if (point) return { path: [...path, "specific"], integer: point.integer, input: { ...point.input, days: point.days } };
}

export function timeDays(specific: RuleJson): Day[] | undefined {
  if (!knownFields(specific, ["reference", "offset", "daysOfWeek", "locationId", "timeZoneId"])) return;
  for (const id of [specific.locationId, specific.timeZoneId]) {
    if (id !== undefined && (typeof id !== "string" || !id.trim())) return;
  }
  const { daysOfWeek } = specific;
  if (daysOfWeek !== undefined && !validDays(daysOfWeek)) return;
  return WEEKDAYS.filter(day => !daysOfWeek || daysOfWeek.includes(day));
}

/** Schedules and time comparisons use the same clock and signed solar offsets.
 * Weekdays can be changed only by the schedule editor. */
export function readTimePoint(specific: JsonValue): { input: TimePointInput; integer: boolean; days: Day[] } | undefined {
  if (!record(specific)) return;
  const days = timeDays(specific);
  if (!days) return;
  const { reference } = specific;
  const span = specific.offset === undefined ? { amount: 0, unit: "Minute", integer: true } : readInterval(specific.offset, true);
  if (!span) return;
  if (reference === "Sunrise" || reference === "Sunset") {
    return { integer: span.integer, days, input: { kind: "solar", reference, before: span.amount < 0,
      amount: String(Math.abs(span.amount)), unit: span.unit } };
  }
  if (reference !== "Noon" && reference !== "Midnight") return;
  const seconds = (reference === "Noon" ? 43200 : 0) + span.amount * CLOCK_UNITS[span.unit];
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds >= 86400) return;
  return { integer: span.integer, days, input: { kind: "clock", time: clockText(seconds) } };
}

function amountFor(input: Exclude<ScheduleInput | TimePointInput, { kind: "clock" }>, integer: boolean) {
  const interval = input.kind === "interval";
  if (!Object.hasOwn(interval ? DURATION_UNIT_LABELS : CLOCK_UNITS, input.unit)) {
    throw new Error("지원하는 시간 단위를 선택하세요.");
  }
  const text = input.amount.trim();
  const amount = Number(text);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
      !Number.isFinite(amount) || amount > Number.MAX_SAFE_INTEGER || (integer && !Number.isSafeInteger(amount)) ||
      (interval && amount <= 0)) {
    throw new Error((interval ? "반복 간격에 0보다 큰 " : "간격에 0 이상의 ") + (integer ? "정수" : "숫자") + "를 입력하세요.");
  }
  return !interval && input.before ? -amount : amount;
}

function timeOffset(time: string, specific: RuleJson) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) throw new Error("올바른 시간을 입력하세요.");
  const [hour, minute, second = 0] = time.split(":").map(Number);
  const seconds = (hour - (specific.reference === "Noon" ? 12 : 0)) * 3600 + minute * 60 + second;
  // Keep the original unit when exact, otherwise choose the least finer unit that loses no precision.
  const previous = record(specific.offset) ? String(specific.offset.unit) : "Minute";
  const unit = seconds % CLOCK_UNITS[previous] === 0 ? previous : seconds % 60 === 0 ? "Minute" : "Second";
  return { amount: seconds / CLOCK_UNITS[unit], unit };
}

function withAmount(span: JsonValue | undefined, integer: boolean, amount: number, unit: string): RuleJson {
  const current = record(span) ? span : {};
  const operand = record(current.value) ? current.value : {};
  return { ...current, unit, value: { ...operand, [integer ? "integer" : "decimal"]: amount } };
}

function findSchedule(cards: RuleCard[], path: RulePath): RuleCard | undefined {
  for (const card of cards) {
    if (!card.path.every((key, i) => path[i] === key)) continue;
    if (card.path.length === path.length - 2 && card.kind === "every") return card;
    return findSchedule(card.cards ?? card.then ?? [], path) ?? findSchedule(card.else ?? [], path);
  }
}

export function replaceSchedule(rule: RuleJson, openedDraft: RuleJson, path: RulePath, input: ScheduleInput): RuleJson {
  if (rule !== openedDraft) throw new Error("초안이 변경되었습니다. 시간 설정을 다시 여세요.");
  const card = findSchedule(projectRule(rule).cards, path);
  const source = card && scheduleSource(rule, card);
  const data = getRuleValue(rule, path);
  if (!source || !record(data) || !source.path.every((key, i) => path[i] === key) || source.input.kind !== input.kind) {
    throw new Error("이 일정은 화면에서 편집할 수 없습니다.");
  }

  if (input.kind === "interval") {
    const amount = amountFor(input, source.integer);
    if (source.input.kind === "interval" && amount === Number(source.input.amount) && input.unit === source.input.unit) return rule;
    return replaceRuleLeaf(rule, path, withAmount(data, source.integer, amount, input.unit));
  }

  if (source.input.kind === "interval" || !validDays(input.days)) throw new Error("반복 요일을 하나 이상 선택하세요.");
  const next = updateTimePoint(data, source.input, input, source.integer);
  const days = WEEKDAYS.filter(day => input.days.includes(day));
  if (days.join() !== source.input.days.join()) return replaceRuleLeaf(rule, path, { ...next, daysOfWeek: days });
  return replaceRuleLeaf(rule, path, next);
}

export function updateTimePoint(data: RuleJson, initial: TimePointInput, input: TimePointInput, integer: boolean): RuleJson {
  if (!input || input.kind !== initial.kind) throw new Error("기준 시각의 종류를 바꿀 수 없습니다.");
  if (input.kind === "clock" && initial.kind === "clock" && input.time !== initial.time) {
    if (typeof input.time !== "string") throw new Error("올바른 시간을 입력하세요.");
    const { amount, unit } = timeOffset(input.time, data);
    return { ...data, offset: withAmount(data.offset, integer, amount, unit) };
  }
  if (input.kind === "solar" && initial.kind === "solar") {
    if (input.reference !== "Sunrise" && input.reference !== "Sunset") throw new Error("일출 또는 일몰을 선택하세요.");
    if (typeof input.before !== "boolean" || typeof input.amount !== "string" || typeof input.unit !== "string") {
      throw new Error("일출 또는 일몰과의 간격을 확인하세요.");
    }
    const amount = amountFor(input, integer);
    if (amount !== amountFor(initial, integer) || input.unit !== initial.unit) {
      return { ...data, reference: input.reference, offset: withAmount(data.offset, integer, amount, input.unit) };
    }
    if (input.reference !== initial.reference) return { ...data, reference: input.reference };
  }
  return data;
}
