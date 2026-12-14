import assert from "node:assert/strict";
import test from "node:test";
import {
  diffRule, editDraft, getRuleValue, projectRule, revertDraftValue, type JsonValue, type RuleJson
} from "../src/editor/draft-model.ts";
import { describeChange, executeMessage } from "../src/editor/editor-presentation.ts";

test("condition holds and separate waits use independent, reversible duration paths", () => {
  const sensor = { device: { devices: ["sensor"], capability: "switch", attribute: "switch", trigger: "Always" } };
  const wait = { sleep: { duration: { value: { integer: 10 }, unit: "Second" } } };
  const original: RuleJson = { name: "외출", actions: [{ if: {
    and: [
      { remains: { duration: { value: { type: "decimal", decimal: 1.5 }, unit: "Minute" },
        equals: { left: sensor, right: { string: "on" } } } },
      { remains: { duration: { value: { integer: 2 }, unit: "Hour" }, operand: sensor } }
    ],
    then: [wait, { group: { actions: [structuredClone(wait)] } }]
  } }] };
  const baseline = structuredClone(original);
  const root = projectRule(original).cards[0];
  const [group, comparison] = root.conditions![0].children!;
  assert.equal(group.title, "해당 상태가 유지될 때");
  assert.equal(comparison.title, "값이 유지될 때");
  const hold = group.duration!;
  const secondHold = comparison.duration!;
  const first = root.then![0].duration!;
  const second = root.then![1].cards![0].duration!;
  assert.deepEqual(hold.valuePath, ["actions", 0, "if", "and", 0, "remains", "duration", "value", "decimal"]);
  assert.deepEqual(secondHold.unitPath, ["actions", 0, "if", "and", 1, "remains", "duration", "unit"]);
  let draft = editDraft(original, hold.valuePath, 2.5);
  draft = editDraft(draft, secondHold.unitPath, "Minute");
  draft = editDraft(draft, first.valuePath, 12);
  draft = editDraft(draft, second.valuePath, 23);
  const changes = diffRule(original, draft);
  assert.deepEqual(changes.map(c => c.path), [hold.valuePath, secondHold.unitPath, first.valuePath, second.valuePath]);
  const descriptions = changes.map(c => describeChange(c, original, draft, projectRule(draft)));
  assert.deepEqual(descriptions.map(c => c.title), ["유지 시간 · 값", "유지 시간 · 단위", "대기 시간 · 값", "대기 시간 · 값"]);
  assert.deepEqual(descriptions[0].nodePath, group.path);
  assert.equal(descriptions[0].summary!.after, "2.5분");
  assert.throws(() => editDraft(draft, secondHold.valuePath, 0.5), /유지 시간.*정수/);
  assert.throws(() => editDraft(draft, hold.valuePath, -1), /유지 시간/);
  const reverted = revertDraftValue(original, draft, first.valuePath);
  assert.equal(getRuleValue(reverted, first.valuePath), 10);
  assert.equal(getRuleValue(reverted, second.valuePath), 23);
  assert.deepEqual(original, baseline);
});

test("unknown, ambiguous or dynamic holds do not expose editable fields", () => {
  const duration = { value: { integer: 3 }, unit: "Minute" };
  const operand = { string: "x" };
  const conditions: RuleJson[] = [
    { duration, futureCondition: { operand } },
    { duration, operand, equals: { left: operand, right: operand } },
    { duration, operand, extra: "preserve" },
    { duration: { ...duration, value: { integer: 1, decimal: 2 } }, operand },
    { duration: { ...duration, value: { string: "dynamic" } }, operand },
    { duration: { ...duration, unit: "unknown" }, operand }
  ];
  for (const remains of conditions) {
    const original: RuleJson = { actions: [{ if: { remains, then: [] } }] };
    assert.equal(projectRule(original).cards[0].conditions![0].duration, undefined);
    assert.throws(() => editDraft(original, ["actions", 0, "if", "remains", "duration", "value", "integer"], 7));
  }
});

test("execution messages preserve operand types and cannot replace endpoints or complex payloads", () => {
  const path = { type: "string", string: "/example/notify" };
  for (const key of ["message", "text"]) {
    const args = [path, { type: "map", map: { [key]: { type: "string", string: "환기" } } }];
    const editor = executeMessage(args)!;
    assert.equal(editor.text, "환기");
    assert.equal(editor.replace(editor.text), args);
    const updated = editor.replace('{"new":"data"}');
    assert.deepEqual(updated, [path, { type: "map", map: { [key]: { type: "string", string: '{"new":"data"}' } } }]);
    const original: RuleJson = { actions: [{ command: { devices: ["speaker"], commands: [
      { capability: "execute", command: "execute", arguments: args }
    ] } }] };
    const argsPath = projectRule(original).cards[0].executeInputs![0].path;
    const changed = editDraft(original, argsPath, updated);
    assert.deepEqual(diffRule(original, changed).map(d => d.path), [argsPath]);
    assert.deepEqual(revertDraftValue(original, changed, argsPath), original);
  }
  const unsupported: JsonValue[] = [
    [path], [path, { string: "message" }], [path, { map: { nightMode: { integer: 1 } } }],
    [path, { map: { message: { integer: 1 } } }],
    [path, { map: { message: { string: "x" }, other: { string: "y" } } }],
    [path, { map: { message: { string: "x", extra: true } } }],
    [path, { map: { password: { string: "value" } } }],
    [{ string: "no-path" }, { map: { text: { string: "x" } } }]
  ];
  for (const args of unsupported) assert.equal(executeMessage(args), undefined);
});
