import assert from "node:assert/strict";
import test from "node:test";
import { diffRule, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { replaceAggregation, replaceTracking } from "../src/editor/condition-settings.ts";
import { moveDraft, recordDraft, startHistory } from "../src/editor/draft-history.ts";
import { describeChange } from "../src/editor/editor-presentation.ts";
import { reviewChanges, revertReviewChange } from "../src/editor/review-changes.ts";

const decision = ["actions", 0, "if"];
const duration = (amount: number) => ({ value: { integer: amount }, unit: "Minute" });
const sensor = (id: string, trigger = "Always") => ({ device: {
  devices: [id], component: "main", capability: "switchLevel", attribute: "level", trigger,
} });
const threshold = (value: number) => ({ lessThan: { left: sensor("lamp"), right: { integer: value } } });
const rule = (condition: RuleJson, delay = 10) => ({ name: "복도 조명", actions: [{ if: {
  ...condition, id: "condition", metadata: { keep: true }, sequence: { then: "Serial" },
  then: [{ sleep: { duration: duration(delay) } }], else: [{ futureAction: { untouched: true } }]
} }] });
const view = (r: RuleJson) => projectRule(r, { deviceNames: { lamp: "조명", other: "거실" } });
const review = (before: RuleJson, after: RuleJson) => reviewChanges(diffRule(before, after), before, after, view(before), view(after));

test("wrapping a typed condition group and changing a threshold reviews only that group, even after a branch edit", () => {
  const group = (n: number) => ({ type: "and", and: [threshold(n), { not: threshold(80) }] });
  const original = rule(group(30));
  const inner = rule(group(40), 20);
  const draft = replaceTracking(inner, inner, [...decision, "and"], { mode: "remains", amount: "5", unit: "Minute" });
  const rows = review(original, draft);
  assert.equal(rows.length, 2);
  const row = rows.find(r => r.comparison)!;
  assert.deepEqual(row.before, group(30));
  assert.deepEqual(Object.keys(row.after as RuleJson).sort(), ["remains", "type"]);
  assert.deepEqual(row.comparison!.parts.map(p => p.path.at(-1)).sort(), ["and", "remains", "type"]);
  const summary = describeChange(row, original, draft, view(draft));
  assert.match(summary.title, /판단 방식/);
  assert.match(summary.before, /일반 조건.*모두 충족.*30 미만/);
  assert.match(summary.after, /해당 상태가 유지될 때.*5분.*모두 충족.*40 미만/);
  assert.deepEqual(revertReviewChange(original, draft, row), rule(group(30), 20));
  const history = recordDraft(recordDraft(startHistory(original), inner), draft);
  assert.equal(moveDraft(history, "undo").present, inner);
  assert.equal(moveDraft(moveDraft(history, "undo"), "redo").present, draft);
});

test("removing a wrapper inside OR preserves an edited sibling, its owner and both branches", () => {
  const first = { type: "changes", changes: { id: "entry", ...threshold(30) } };
  const original = rule({ or: [first, threshold(80)] });
  const inner = rule({ or: [first, threshold(60)] }, 15);
  const draft = replaceTracking(inner, inner, [...decision, "or", 0, "changes"], { mode: "plain", amount: "5", unit: "Minute" });
  const rows = review(original, draft);
  assert.equal(rows.length, 3);
  const row = rows.find(r => r.comparison)!;
  const summary = describeChange(row, original, draft, view(draft));
  assert.match(summary.before, /해당 상태로 바뀔 때만/);
  assert.match(summary.after, /일반 조건/);
  assert.deepEqual(row.path, [...decision, "or", 0]);
  assert.deepEqual(revertReviewChange(original, draft, row), inner);
});

test("recreating a monitor with a different tracking id never leaves unowned or overlapping review rows", () => {
  const original = rule({ remains: { id: "old", ...threshold(30), duration: duration(5) } });
  const rebuilt = rule({ remains: { id: "new", ...threshold(35), duration: duration(10) } }, 20);
  const rows = review(original, rebuilt);
  assert.equal(rows.length, 2);
  const row = rows.find(item => item.comparison)!;
  assert.equal(row.comparison!.parts.length, 3);
  assert.deepEqual(revertReviewChange(original, rebuilt, row),
    rule({ remains: { id: "old", ...threshold(30), duration: duration(5) } }, 20));
});

test("an older or forged condition boundary cannot roll back an unrelated edit", () => {
  const original = rule(threshold(30));
  const monitored = (n: number, delay = 10) => rule({ changes: { id: "monitor", ...threshold(n) } }, delay);
  const [row] = review(original, monitored(30));
  assert.throws(() => revertReviewChange(original, monitored(40), row), /다시 확인/);
  assert.throws(() => revertReviewChange(original, monitored(30), { ...row, path: [...decision, "metadata"] }), /다시 확인/);
  assert.deepEqual(revertReviewChange(original, monitored(30, 15), row), rule(threshold(30), 15));
});

test("a monitored device and its trigger revert independently from the hold duration", () => {
  const sample = (operand: RuleJson, amount: number) => rule({ remains: { id: "monitor", operand, duration: duration(amount) } });
  const original = sample(sensor("lamp"), 1);
  const draft = sample(sensor("other", "Never"), 2);
  const rows = review(original, draft);
  assert.equal(rows.length, 2);
  const target = rows.find(row => row.grouped === "operand")!;
  assert.deepEqual(target.before, sensor("lamp"));
  assert.deepEqual(target.after, sensor("other", "Never"));
  const detail = describeChange(target, original, draft, view(draft));
  assert.match(detail.before, /조명.*트리거/);
  assert.match(detail.after, /거실.*선행 조건/);
  assert.doesNotMatch(detail.after, /2분/);
  assert.deepEqual(revertReviewChange(original, draft, target), sample(sensor("lamp"), 2));
  const hold = rows.find(row => row.grouped === "duration")!;
  assert.deepEqual(revertReviewChange(original, draft, hold), sample(sensor("other", "Never"), 1));
});

test("range changes include both endpoints and a changed device in one review row", () => {
  const range = (id: string, a: number, b: number) => rule({ between: { value: sensor(id), start: { integer: a }, end: { integer: b } } });
  const original = range("lamp", 10, 30);
  const next = range("other", 15, 25);
  const rows = review(original, next);
  assert.equal(rows.length, 1);
  const summary = describeChange(rows[0], original, next, view(next));
  assert.match(summary.before, /조명.*10 ~ 30/);
  assert.match(summary.after, /거실.*15 ~ 25/);
  assert.deepEqual(revertReviewChange(original, next, rows[0]), original);
});

test("both time limits change together without resetting another condition", () => {
  const point = (n: number) => ({ time: { reference: "Midnight", offset: { value: { integer: n }, unit: "Hour" } } });
  const range = (a: number, b: number, value: number) => rule({ and: [
    { between: { value: { time: { reference: "Now" } }, start: point(a), end: point(b) } }, threshold(value)
  ] });
  const original = range(18, 21, 30);
  const draft = range(19, 22, 15);
  const rows = review(original, draft);
  assert.equal(rows.length, 2);
  const summary = describeChange(rows[0], original, draft, view(draft));
  assert.match(summary.title, /시간 구간/);
  assert.match(summary.before, /18:00 ~ 21:00/);
  assert.match(summary.after, /19:00 ~ 22:00/);
  assert.deepEqual(revertReviewChange(original, draft, rows[0]), range(18, 21, 15));
});

test("changing comparison aggregation restores omission and does not edit operand aggregation", () => {
  const original = rule({ equals: { left: { array: { operands: [{ integer: 1 }, { integer: 2 }], aggregation: "None" } }, right: { integer: 1 } } });
  const draft = replaceAggregation(original, original, [...decision, "equals"], "Any");
  const [row] = review(original, draft);
  const summary = describeChange(row, original, draft, view(draft));
  assert.match(summary.title, /여러 값 처리 방식/);
  assert.equal(summary.after, "하나 이상 충족");
  assert.deepEqual(revertReviewChange(original, draft, row), original);
});

test("location mode comparisons and actions restore their own values, preserving location IDs", () => {
  const sample = (condition: string, action: string) => ({ actions: [{ if: {
    equals: { left: { string: condition }, right: { location: { locationId: "home", attribute: "Mode" } } },
    then: [{ location: { locationId: "home", mode: action } }]
  } }] });
  const original = sample("day", "night"), draft = sample("night", "away");
  const rows = review(original, draft);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => describeChange(r, original, draft, view(draft)).after), ["night", "away"]);
  assert.deepEqual(revertReviewChange(original, draft, rows[0]), sample("day", "away"));
  assert.deepEqual(revertReviewChange(original, draft, rows[1]), sample("night", "night"));
});
