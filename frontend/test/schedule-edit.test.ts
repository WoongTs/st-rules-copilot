import assert from "node:assert/strict";
import { test } from "node:test";
import { diffRule, editDraft, getRuleValue, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { NIGHT_MODE_EXAMPLE } from "../src/editor/examples.ts";
import { schedulePresentation } from "../src/editor/editor-presentation.ts";
import { durationText } from "../src/editor/duration-display.ts";
import { displayFlow } from "../src/editor/display-flow.ts";
import { reviewChanges, revertReviewChange } from "../src/editor/review-changes.ts";
import { replaceSchedule, scheduleSource, WEEKDAYS } from "../src/editor/schedule-edit.ts";

const schedule = (every: RuleJson): RuleJson => ({ name: "일정", actions: [{ every: { ...every, actions: [] } }] });
const specific = (details: RuleJson) => schedule({ specific: details });
const sourceFor = (rule: RuleJson) => scheduleSource(rule, projectRule(rule).cards[0]);

test("short schedule labels keep nonconsecutive days distinct and leave time inputs alone", () => {
  assert.equal(schedulePresentation("07:00 · 토·목·수·화·금요일").title, "화~토 07:00");
  assert.equal(schedulePresentation("07:00 · 월·수·금요일").title, "월·수·금 07:00");
  assert.equal(schedulePresentation("07:00 · 월요일").title, "월요일 07:00");
  assert.equal(schedulePresentation("화·수·목·금·토요일 · 일몰 · 오프셋 -90분").title, "화~토 일몰 1시간 30분 전");
  assert.equal(durationText(120, "Minute"), "2시간");
  assert.equal(durationText(90, "Minute"), "1시간 30분");
  assert.equal(durationText(59, "Minute"), "59분");
  assert.equal(durationText(60.5, "Minute"), "60.5분");
  assert.equal(durationText(0, "Minute"), "0분");
  assert.equal(durationText(24, "Hour"), "24시간");
  const rule = schedule({ interval: { value: { integer: 90 }, unit: "Minute" } });
  assert.equal(schedulePresentation(projectRule(rule).cards[0].summary).title, "1시간 30분마다");
  assert.deepEqual(sourceFor(rule)?.input, { kind: "interval", amount: "90", unit: "Minute" });
});

test("the flow shows order only where it matters and keeps the stored sequence", () => {
  const command = { command: { devices: ["a", "b"], commands: [{ capability: "switch", command: "on" }],
    sequence: { commands: "Parallel", devices: "Parallel" } } };
  const single = { group: { actions: [command], sequence: { actions: "Parallel" } } };
  const multi = { if: { equals: { left: { integer: 1 }, right: { integer: 1 } }, then: [command], else: [command, command],
    sequence: { then: "Parallel", else: "Parallel" } } };
  const rule = { actions: [single, multi], sequence: { actions: "Parallel" } };
  const original = structuredClone(rule);
  const raw = projectRule(rule);
  const shown = displayFlow(raw, rule);
  assert.equal(shown.sequence, "병렬로 실행");
  assert.equal(shown.cards[0].sequence, undefined);
  assert.equal(shown.cards[0].cards?.[0].sequence, "기기를 병렬로 실행");
  assert.equal(shown.cards[1].thenSequence, undefined);
  assert.equal(shown.cards[1].elseSequence, "병렬로 실행");
  assert.equal(raw.cards[0].sequence, "병렬로 실행");
  assert.deepEqual(rule, original);

  const unknown = { actions: [{ command: { ...command.command, devices: ["a"],
    sequence: { commands: "Future", devices: "Serial" } } }], sequence: { actions: "Future" } };
  const warning = displayFlow(projectRule(unknown), unknown);
  assert.equal(warning.sequence, "실행 순서 원문 확인");
  assert.equal(warning.cards[0].sequence, "동작을 실행 순서 원문 확인");
  assert.equal(warning.issues.length, 2);
});

test("one schedule edit preserves the other schedule, commands, sequence, location, zone and source", () => {
  const original = structuredClone(NIGHT_MODE_EXAMPLE);
  const path = ["actions", 0, "every", "specific"];
  const before = getRuleValue(original, path) as RuleJson;
  before.locationId = "example-home";
  before.timeZoneId = "Asia/Seoul";
  const snapshot = structuredClone(original);
  const source = sourceFor(original)!;
  assert.deepEqual(source.path, path);
  assert.equal(source.input.kind, "clock");
  assert.equal(source.input.time, "19:30");
  assert.equal(replaceSchedule(original, original, path, source.input), original);
  const days = WEEKDAYS.slice(0, 5);
  const draft = replaceSchedule(original, original, path, { ...source.input, time: "21:00", days });
  const expected = structuredClone(snapshot);
  Object.assign(getRuleValue(expected, path) as RuleJson, {
    daysOfWeek: days, offset: { value: { integer: 540 }, unit: "Minute" }
  });
  assert.deepEqual(draft, expected);
  assert.deepEqual(original, snapshot);
  assert.match(projectRule(draft).cards[0].summary!, /21:00 · 월·화·수·목·금요일/);
  assert.equal(schedulePresentation(projectRule(draft).cards[0].summary).title, "평일 21:00");
  const changes = reviewChanges(diffRule(original, draft), original, draft);
  assert.deepEqual(changes.map(change => change.path), [path]);
  const renamed = editDraft(draft, ["name"], "저녁 일정");
  assert.deepEqual(revertReviewChange(original, renamed, changes[0]), { ...snapshot, name: "저녁 일정" });
  assert.throws(() => replaceSchedule(draft, original, path, source.input), /다시 여세요/);
});

test("clock edits keep signed references, seconds, metadata and explicit operand types", () => {
  const rule = specific({ reference: "Noon", daysOfWeek: ["Sun", "Tue"],
    offset: { value: { type: "integer", integer: -1 }, unit: "Hour", metadata: { keep: true } } });
  const { input, path } = sourceFor(rule)!;
  assert.equal(input.kind, "clock");
  assert.equal(input.time, "11:00");
  for (const [time, unit, integer] of [["09:00", "Hour", -3], ["10:55", "Minute", -65], ["12:00:01", "Second", 1]] as const) {
    const draft = replaceSchedule(rule, rule, path, { ...input, time });
    assert.deepEqual(getRuleValue(draft, path), { reference: "Noon", daysOfWeek: ["Sun", "Tue"],
      offset: { value: { type: "integer", integer }, unit, metadata: { keep: true } } });
    assert.deepEqual(sourceFor(draft)?.input, { ...input, time });
  }
});

test("days and times reject bad inputs and retain omitted fields until explicitly edited", () => {
  const rule = specific({ reference: "Midnight" });
  const { input, path } = sourceFor(rule)!;
  assert.equal(input.kind, "clock");
  assert.equal(input.time, "00:00");
  const weekdays = replaceSchedule(rule, rule, path, { ...input, days: ["Mon", "Tue"] });
  assert.deepEqual(getRuleValue(weekdays, path), { reference: "Midnight", daysOfWeek: ["Mon", "Tue"] });
  const evening = replaceSchedule(rule, rule, path, { ...input, time: "23:59" });
  assert.deepEqual(getRuleValue(evening, path), { reference: "Midnight", offset: { unit: "Minute", value: { integer: 1439 } } });
  for (const time of ["", "24:00", "1:30", "00:60", "02:29:60", "12:00.25"]) {
    assert.throws(() => replaceSchedule(rule, rule, path, { ...input, time }), /올바른 시간/);
  }
  assert.throws(() => replaceSchedule(rule, rule, path, { ...input, days: [] }), /요일/);
  assert.throws(() => replaceSchedule(rule, rule, path, { ...input, days: ["Fri", "Fri"] }), /요일/);
});

test("solar offsets switch reference and direction independently without guessing a location", () => {
  const rule = specific({ reference: "Sunset", offset: { value: { integer: -10 }, unit: "Minute" } });
  const { input, path } = sourceFor(rule)!;
  assert.equal(input.kind, "solar");
  assert.equal(input.before, true);
  const next = replaceSchedule(rule, rule, path, { ...input, before: false, amount: "30", reference: "Sunrise" });
  assert.deepEqual(getRuleValue(next, path), { reference: "Sunrise", offset: { value: { integer: 30 }, unit: "Minute" } });
  assert.equal(schedulePresentation(projectRule(rule).cards[0].summary).title, "일몰 10분 전");
  assert.equal(schedulePresentation(projectRule(next).cards[0].summary).title, "일출 30분 후");
  const weekend = replaceSchedule(rule, rule, path, { ...input, days: ["Sun", "Sat"], amount: "0" });
  assert.equal(schedulePresentation(projectRule(weekend).cards[0].summary).title, "주말 일몰");
  assert.throws(() => replaceSchedule(rule, rule, path, { ...input, amount: "-1" }), /간격/);
  assert.throws(() => replaceSchedule(rule, rule, path, { ...input, unit: "Month" }), /단위/);
  const noOffset = specific({ reference: "Sunset" });
  const current = sourceFor(noOffset)!;
  assert.equal(replaceSchedule(noOffset, noOffset, current.path, current.input), noOffset);
});

test("nested interval edits respect decimal vs integer and positive finite values", () => {
  const span = { value: { type: "decimal", decimal: 1.5 }, unit: "Hour" };
  const rule: RuleJson = { name: "반복", actions: [{ if: { equals: { left: { string: "x" }, right: { string: "x" } },
    then: [], else: schedule({ interval: span }).actions } }] };
  const { input, path } = scheduleSource(rule, projectRule(rule).cards[0].else![0])!;
  assert.equal(input.kind, "interval");
  assert.equal(replaceSchedule(rule, rule, path, input), rule);
  const next = replaceSchedule(rule, rule, path, { ...input, amount: "45.25", unit: "Minute" });
  assert.deepEqual(getRuleValue(next, path), { unit: "Minute", value: { type: "decimal", decimal: 45.25 } });
  for (const amount of ["-2", "", "0", "1e-999", "NaN", "Infinity", "0x10", "1e999", "9007199254740992"]) {
    assert.throws(() => replaceSchedule(rule, rule, path, { ...input, amount }), /반복 간격/);
  }
  const whole = schedule({ interval: { value: { integer: 5 }, unit: "Minute" } });
  assert.throws(() => replaceSchedule(whole, whole, sourceFor(whole)!.path, { ...input, amount: "1.5" }), /정수/);
  assert.throws(() => replaceSchedule(rule, rule, path, { ...input, unit: "constructor" }), /단위/);
});

test("opaque dates, dynamic values, ambiguous schedules and forged paths never become editable", () => {
  const interval = { unit: "Minute", value: { integer: 1 } };
  for (const rule of [
    schedule({ interval, specific: { reference: "Noon" } }),
    schedule({ interval: { ...interval, value: { integer: 1, decimal: 1 } } }),
    schedule({ interval: { ...interval, value: { integer: 0 } } }),
    schedule({ interval: { ...interval, value: { string: "dynamic" } } }),
    specific({ reference: "Noon", year: 2030 }),
    specific({ reference: "Sunrise", futureOption: true }),
    specific({ reference: "Midnight", offset: { unit: "Hour", value: { integer: -1 } } }),
    specific({ reference: "Noon", offset: { unit: "Second", value: { decimal: 0.1 } } }),
    specific({ reference: "Noon", daysOfWeek: ["Sun", "Sun"] }),
    specific({ reference: "Noon", daysOfWeek: ["Fri", "Fake"] }),
    specific({ reference: "Now" })
  ]) assert.equal(sourceFor(rule), undefined);
  const rule = { ...schedule({ interval }), metadata: { every: { interval, actions: [] } } };
  const { input } = sourceFor(rule)!;
  assert.throws(() => replaceSchedule(rule, rule, ["metadata", "every", "interval"], input), /편집할 수 없습니다/);
});
