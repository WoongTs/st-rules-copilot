import assert from "node:assert/strict";
import test from "node:test";
import { diffRule, getRuleValue, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { findCondition } from "../src/editor/condition-path.ts";
import { aggregationSource, replaceAggregation, replaceTracking, trackingSource } from "../src/editor/condition-settings.ts";
import { modeSource, referencedModes, replaceMode } from "../src/editor/location-mode.ts";
import { reviewChanges, revertReviewChange } from "../src/editor/review-changes.ts";

const parent = ["actions", 0, "if"];
const equals = { left: { device: { devices: ["a"], capability: "switch", attribute: "switch", trigger: "Never" } },
  right: { string: "on" } };
const changes = { mode: "changes", unit: "Minute", amount: "5" } as const;
const remains = { ...changes, mode: "remains" } as const;
const plain = { ...changes, mode: "plain" } as const;
function sample(condition: RuleJson): RuleJson {
  return { name: "테스트", actions: [{ if: { id: "owner", ...condition, then: [{ location: { mode: "home" } }],
    else: [{ sleep: { duration: { value: { integer: 3 }, unit: "Minute" } } }], sequence: { then: "Serial" } } }] };
}

test("wrap a typed logical group, never the branches or a second direct wrapper", () => {
  const rule = sample({ type: "and", and: [{ equals }, { not: { equals } }] });
  const old = structuredClone(rule);
  const changed = replaceTracking(rule, rule, [...parent, "and"], changes);
  assert.deepEqual(rule, old);
  const owner = getRuleValue(changed, parent) as RuleJson;
  assert.equal(owner.type, "changes");
  assert.equal(owner.id, "owner");
  assert.equal(owner.then, getRuleValue(rule, [...parent, "then"]));
  assert.equal(owner.else, getRuleValue(rule, [...parent, "else"]));
  assert.equal((owner.changes as RuleJson).and, getRuleValue(rule, [...parent, "and"]));
  assert.match(String((owner.changes as RuleJson).id), /^[a-f0-9-]{36}$/);
  assert.throws(() => replaceTracking(changed, changed, [...parent, "changes", "and"], remains));
  assert.deepEqual(replaceTracking(changed, changed, [...parent, "changes"], plain), rule);
  const review = reviewChanges(diffRule(rule, changed), rule, changed);
  assert.equal(review.length, 1);
  assert.deepEqual(revertReviewChange(rule, changed, review[0]), rule);
});

test("preserve tracking identity, omitted fields and typed durations across edits", () => {
  for (const id of [undefined, "tracked"]) {
    const rule = sample({ changes: { equals, ...(id ? { id } : {}) } });
    const held = replaceTracking(rule, rule, [...parent, "changes"], remains);
    assert.deepEqual(getRuleValue(held, [...parent, "remains"]), {
      equals, ...(id ? { id } : {}), duration: { unit: "Minute", value: { integer: 5 } }
    });
    assert.equal(replaceTracking(held, held, [...parent, "remains"], remains), held);
    assert.deepEqual(replaceTracking(held, held, [...parent, "remains"], changes), rule);
    const removed = replaceTracking(rule, rule, [...parent, "changes"], plain);
    assert.deepEqual(replaceTracking(removed, removed, [...parent, "equals"], changes, rule), rule);
  }
  const rule = sample({ remains: { id: "x", operand: equals.left, duration: { value: { type: "decimal", decimal: 1.5 }, unit: "Minute" } } });
  const path = [...parent, "remains"];
  assert.throws(() => replaceTracking(rule, rule, path, plain));
  const next = replaceTracking(rule, rule, path, { ...remains, amount: "2.5" });
  assert.deepEqual(getRuleValue(next, [...path, "duration", "value"]), { type: "decimal", decimal: 2.5 });
  assert.equal(getRuleValue(next, [...path, "operand"]), equals.left);
  const switched = replaceTracking(rule, rule, path, changes);
  const other = [...parent, "changes"];
  const restored = trackingSource(switched, findCondition(switched, other)!, rule)!;
  assert.equal(restored.input.amount, "1.5");
  assert.deepEqual(replaceTracking(switched, switched, other, { ...restored.input, mode: "remains" }, rule), rule);
});

test("a stale, malformed, dynamic or unrecognized condition stays protected", () => {
  const rule = sample({ equals });
  const path = [...parent, "equals"];
  assert.throws(() => replaceTracking(rule, structuredClone(rule), path, remains));
  for (const amount of ["", "-1", "NaN", "0.5", "9007199254740992"]) {
    assert.throws(() => replaceTracking(rule, rule, path, { ...remains, amount }));
  }
  assert.throws(() => replaceTracking(rule, rule, [...parent, "then"], remains));
  const unknown = sample({ and: [{ equals }, { future: {} }] });
  assert.throws(() => replaceTracking(unknown, unknown, [...parent, "and"], changes));
  const extra = sample({ changes: { metadata: { keep: 1 }, equals } });
  assert.throws(() => replaceTracking(extra, extra, [...parent, "changes"], plain));
  const dynamic = sample({ remains: { duration: { unit: "Minute", value: equals.left }, equals } });
  const feature = findCondition(dynamic, [...parent, "remains"])!;
  assert.equal(trackingSource(dynamic, feature), undefined);
});

test("aggregation affects only the comparison and supports restoring omission", () => {
  const pair = { ...equals, left: { device: { ...equals.left.device, devices: ["a","b"], aggregation: "None" } } };
  const rule = sample({ equals: pair });
  const path = [...parent, "equals"];
  assert.equal(aggregationSource(rule, findCondition(rule, path)!), "default");
  const any = replaceAggregation(rule, rule, path, "Any");
  const all = replaceAggregation(any, any, path, "All");
  assert.deepEqual(getRuleValue(all, path), { ...pair, aggregation: "All" });
  assert.deepEqual(replaceAggregation(all, all, path, "default"), rule);
  assert.throws(() => replaceAggregation(all, any, path, "default"));
  assert.throws(() => replaceAggregation(any, any, [...path, "left", "device"], "Any"));
  const other = sample({ equals: { ...pair, aggregation: "Future" } });
  assert.throws(() => replaceAggregation(other, other, path, "Any"));
});

test("mode suggestions and replacements stay with the explicit or current location", () => {
  const eq = { left: { type: "string", string: "night" }, right: { location: { attribute: "Mode", trigger: "Never" } } };
  const rule = sample({ equals: eq });
  (rule.actions as RuleJson[]).push({ location: { locationId: "elsewhere", mode: "a" } });
  const condition = projectRule(rule).cards[0].conditions![0];
  const source = modeSource(rule, condition)!;
  assert.deepEqual(referencedModes(rule, "here", "here"), ["night", "home"]);
  assert.deepEqual(referencedModes(rule, "here", "elsewhere"), ["a"]);
  const next = replaceMode(rule, rule, source.path, "away");
  assert.deepEqual(getRuleValue(next, [...parent, "equals"]), { ...eq, left: { type: "string", string: "away" } });
  assert.throws(() => replaceMode(next, rule, source.path, "away"));
  assert.throws(() => replaceMode(rule, rule, [...parent, "equals", "right", "location", "attribute"], "bad"));
  assert.throws(() => replaceMode(rule, rule, source.path, "  "));
});
