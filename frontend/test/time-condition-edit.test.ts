import assert from "node:assert/strict";
import { test } from "node:test";
import { getRuleValue, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { replaceTimeCondition, timeConditionSource, timeConditionText } from "../src/editor/time-condition-edit.ts";

const now = { time: { reference: "Now" } };
const clock = (hour: number) => ({
  time: { reference: "Midnight", offset: { value: { integer: hour }, unit: "Hour" } }
});
const ruleWith = (condition: RuleJson): RuleJson => ({
  name: "밤 시간",
  actions: [{ if: { and: [condition, { equals: { left: { integer: 1 }, right: { integer: 2 } } }],
    then: [{ sleep: { duration: { value: { integer: 3 }, unit: "Minute" } } }], else: [] } }]
});
const read = (rule: RuleJson) => timeConditionSource(rule, projectRule(rule).cards[0].conditions![0].children![0]);

test("time window edits both ends without changing typed operands, context or surrounding actions", () => {
  const rule = ruleWith({ between: {
    value: now, metadata: { preserved: 1 },
    start: { type: "time", time: { reference: "Noon", daysOfWeek: ["Fri", "Mon"], timeZoneId: "Asia/Seoul",
      offset: { value: { type: "integer", integer: 6 }, unit: "Hour", metadata: { note: true } } } },
    end: clock(21)
  } });
  const snapshot = structuredClone(rule);
  const source = read(rule)!;
  assert.equal(timeConditionText(source), "현재 시각 18:00 (월·금요일 · 시간대 Asia/Seoul) ~ 21:00");
  assert.equal(replaceTimeCondition(rule, rule, source.path, source.input), rule);
  const next = replaceTimeCondition(rule, rule, source.path, [
    { kind: "clock", time: "10:45:02" }, { kind: "clock", time: "22:30" }
  ]);
  const expected = structuredClone(snapshot);
  for (const [key, unit, value] of [
    ["start", "Second", { type: "integer", integer: -4498 }], ["end", "Minute", { integer: 1350 }]
  ] as const) {
    Object.assign(getRuleValue(expected, [...source.path, key, "time", "offset"]) as RuleJson, { unit, value });
  }
  assert.deepEqual(next, expected);
  assert.deepEqual(rule, snapshot);
  assert.equal(timeConditionText(read(next)!), "현재 시각 10:45:02 (월·금요일 · 시간대 Asia/Seoul) ~ 22:30");
  assert.throws(() => replaceTimeCondition(next, rule, source.path, source.input), /다시 여세요/);
});

test("night-time comparisons keep the chosen side and operator, including omitted offsets", () => {
  const rule = ruleWith({ lessThanOrEquals: { left: clock(22), right: now } });
  const source = read(rule)!;
  assert.equal(timeConditionText(source), "현재 시각 22:00 이상");
  const next = replaceTimeCondition(rule, rule, source.path, [{ kind: "clock", time: "21:00" }]);
  assert.deepEqual(getRuleValue(next, source.path), { left: clock(21), right: now });
  const midnight = { time: { reference: "Midnight" } };
  const overnight = ruleWith({ between: { value: now, start: clock(22), end: midnight } });
  const window = read(overnight)!;
  const changed = replaceTimeCondition(overnight, overnight, window.path, [
    { kind: "clock", time: "23:00" }, window.input[1]
  ]);
  assert.deepEqual(getRuleValue(changed, window.path), { value: now, start: clock(23), end: midnight });
  assert.equal(timeConditionText(read(changed)!), "현재 시각 23:00 ~ 00:00");
});

test("solar comparisons preserve precision and location, independently changing direction and reference", () => {
  const rule = ruleWith({ greaterThan: { left: now, right: { time: {
    reference: "Sunset", locationId: "example-home", offset: { value: { decimal: -2.5 }, unit: "Minute" }
  } } } });
  const source = read(rule)!;
  assert.equal(timeConditionText(source), "현재 시각 일몰 2.5분 전 (장소 example-home) 초과");
  const next = replaceTimeCondition(rule, rule, source.path, [
    { kind: "solar", reference: "Sunrise", before: false, amount: "1.5", unit: "Hour" }
  ]);
  assert.deepEqual(getRuleValue(next, [...source.path, "right", "time"]), {
    reference: "Sunrise", locationId: "example-home", offset: { value: { decimal: 1.5 }, unit: "Hour" }
  });
  const plain = ruleWith({ equals: { left: now, right: { time: { reference: "Sunrise" } } } });
  const { path, input } = read(plain)!;
  assert.equal(replaceTimeCondition(plain, plain, path, input), plain);
  assert.throws(() => replaceTimeCondition(plain, plain, path, [
    { kind: "solar", reference: "Sunrise", before: false, amount: "1.5", unit: "Hour" }
  ]), /정수/);
});

test("reject ambiguous, dynamic and forged time comparisons without modifying the rule", () => {
  const midnight = { reference: "Midnight" };
  for (const pair of [
    { left: clock(12), right: clock(14) },
    { left: { time: { ...now.time, offset: clock(2).time.offset } }, right: clock(14) },
    { left: now, right: { time: { ...midnight, day: 27 } } },
    { left: now, right: { time: { ...midnight, daysOfWeek: ["Mon", "Mon"] } } },
    { left: now, right: { time: { ...midnight, offset: { unit: "Hour", value: { string: "dynamic" } } } } },
    { left: now, right: { time: { ...midnight, offset: { unit: "Second", value: { decimal: 0.1 } } } } },
    { left: now, right: clock(24) }, { left: now, right: clock(-1) },
    { left: now, right: clock(1), unknown: true }
  ]) assert.equal(read(ruleWith({ lessThan: pair as RuleJson })), undefined);
  const between = { value: now, start: clock(18), end: clock(21) };
  const rule = { ...ruleWith({ between }), metadata: { between } };
  const baseline = structuredClone(rule);
  const { path, input } = read(rule)!;
  assert.throws(() => replaceTimeCondition(rule, rule, ["metadata", "between"], input), /편집할 수 없습니다/);
  assert.throws(() => replaceTimeCondition(rule, rule, path, [input[0]]), /편집할 수 없습니다/);
  assert.throws(() => replaceTimeCondition(rule, rule, path, [
    { kind: "clock", time: "20:15" }, { kind: "clock", time: "24:01" }
  ]), /올바른 시간/);
  assert.throws(() => replaceTimeCondition(rule, rule, path, [
    { kind: "solar", reference: "Sunrise", before: true, amount: "15", unit: "Minute" }, input[1]
  ]), /종류/);
  assert.deepEqual(rule, baseline);
});
