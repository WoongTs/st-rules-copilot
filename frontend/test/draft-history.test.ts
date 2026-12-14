import assert from "node:assert/strict";
import { test } from "node:test";
import { diffRule, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { moveDraft, recordDraft, startHistory } from "../src/editor/draft-history.ts";
import { describeChange } from "../src/editor/editor-presentation.ts";
import { reviewChanges, revertReviewChange } from "../src/editor/review-changes.ts";
import { NIGHT_MODE_EXAMPLE } from "../src/editor/examples.ts";

const wait = (n: number, unit: string) => ({ sleep: { duration: { value: { integer: n }, unit } } });
const base = { name: "환기", actions: [wait(5, "Minute")] };
const hour = { name: "환기", actions: [wait(1, "Hour")] };
const review = (before: RuleJson, after: RuleJson) => reviewChanges(diffRule(before, after), before, after);

test("history ignores no-ops, undoes one commit, branches on new edits and stops at the checked baseline", () => {
  const checked = { ...base, name: "대화에서 수정한 이름" };
  const edited = { ...hour, name: checked.name };
  const first = recordDraft(startHistory(checked), edited);
  assert.equal(recordDraft(first, structuredClone(edited)), first);
  assert.equal(recordDraft(first, { actions: checked.actions, name: checked.name }).present, checked);
  const undone = moveDraft(first, "undo");
  assert.equal(undone.present, checked);
  assert.equal(moveDraft(undone, "undo"), undone);
  assert.equal(moveDraft(undone, "redo").present, edited);
  const branch = recordDraft(undone, { ...checked, name: "새 이름" });
  assert.equal(moveDraft(branch, "redo"), branch);
  let history = first;
  for (let i = 0; i < 35; i++) history = recordDraft(history, { ...hour, name: String(i) });
  assert.equal(history.past.length, 30);
  for (let i = 0; i < 35; i++) history = moveDraft(history, "undo");
  assert.equal(history.present.name, "4");
});

test("duration, schedule and command are independent review units and revert atomically", () => {
  const draft = { ...hour, name: "외출" };
  const changes = review(base, draft);
  assert.equal(changes.length, 2);
  const detail = describeChange(changes[1], base, draft, projectRule(draft));
  assert.deepEqual([detail.before, detail.after], ["5분", "1시간"]);
  assert.deepEqual(revertReviewChange(base, draft, changes[1]), { ...base, name: "외출" });

  const original = NIGHT_MODE_EXAMPLE;
  const next = structuredClone(original);
  const actions = next.actions as RuleJson[];
  const schedule = (actions[0].every as RuleJson).specific as RuleJson;
  schedule.daysOfWeek = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  schedule.offset = { value: { integer: 540 }, unit: "Minute" };
  const first = (actions[0].every as RuleJson).actions as RuleJson[];
  const commands = (first[0].command as RuleJson).commands as RuleJson[];
  commands[0].arguments = [{ string: "/example/audio" }, { map: { nightMode: { integer: 0 } } }];
  const rows = review(original, next);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].grouped, "schedule");
  const summary = describeChange(rows[0], original, next, projectRule(next));
  assert.deepEqual([summary.before, summary.after], ["매일 19:30", "평일 21:00"]);
  const restored = revertReviewChange(original, next, rows[0]);
  const remaining = review(original, restored);
  assert.equal(remaining.length, 1);
  assert.deepEqual(remaining[0].path, rows[1].path);
  assert.deepEqual(revertReviewChange(original, restored, remaining[0]), original);
});

test("operator and type change as one, independently of remains duration and then branch", () => {
  const pair = { left: { device: { devices: ["a"], capability: "relativeHumidityMeasurement", attribute: "humidity", trigger: "Always" } },
    right: { integer: 35 } };
  const old = { lessThan: pair, type: "lessThan" };
  const changed = { lessThanOrEquals: pair, type: "lessThanOrEquals" };
  const rule = (comparison: RuleJson, minutes: number, after: number) => ({
    name: "습도", actions: [{ if: {
      remains: { ...comparison, duration: { unit: "Minute", value: { integer: minutes } } },
      then: [wait(after, "Second")], else: [{ futureAction: { hidden: true } }]
    } }]
  });
  const original = rule(old, 5, 20), next = rule(changed, 7, 10);
  const rows = review(original, next);
  assert.equal(rows.length, 3);
  const comparison = rows.find(row => row.comparison)!;
  assert.deepEqual(comparison.before, old);
  assert.deepEqual(comparison.after, changed);
  assert.equal(comparison.comparison!.parts.length, 3);
  assert.deepEqual(revertReviewChange(original, next, comparison), rule(old, 7, 10));
  const detail = describeChange(comparison, original, next, projectRule(next));
  assert.match(detail.before, /35 미만/);
  assert.match(detail.after, /35 이하/);
});

test("review keeps the device-first meaning for a reversed threshold and a changed trigger", () => {
  const sample = (trigger?: string) => ({ actions: [{ if: { lessThan: {
    left: { integer: 30 }, right: { device: { devices: ["a"], capability: "switchLevel", attribute: "level",
      ...(trigger ? { trigger } : {}) } }
  }, then: [] } }] });
  const original = sample(), next = sample("Never");
  const view = (rule: RuleJson) => projectRule(rule, { deviceNames: { a: "복도 조명" } });
  const [row] = reviewChanges(diffRule(original, next), original, next, view(original), view(next));
  const summary = describeChange(row, original, next, view(next), view(original));
  assert.equal(summary.before, "복도 조명 · 밝기 (자동) 30 초과");
  assert.equal(summary.after, "복도 조명 · 밝기 (선행 조건) 30 초과");
  assert.deepEqual(revertReviewChange(original, next, row), original);
});

test("a raw payload containing words like sleep.duration is not mistaken for a projected wait", () => {
  const original = { ...base, metadata: wait(3, "Hour") };
  const rows = review(original, { ...original, metadata: wait(4, "Day") });
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => !row.grouped));
});
