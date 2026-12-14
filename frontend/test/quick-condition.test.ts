import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityContext } from "../../worker/src/capability-context";
import { compileSchema } from "../src/editor/command-input.ts";
import { projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { quickCondition, quickConditionDirty } from "../src/editor/quick-condition.ts";
import { temperatureUnitsFor } from "../src/editor/display-flow.ts";
import { compileScalar } from "../src/mcp-app/scalar-compiler.ts";

const device = { devices: ["lamp"], capability: "switchLevel", attribute: "level", trigger: "Never" };
const context: CapabilityContext = {
  deviceId: "lamp", componentId: "main", capabilityId: device.capability, capabilityVersion: 1,
  definition: { attributes: {} }, presentation: null, deviceStatus: null, warnings: [],
  normalized: { attributeValueSchemas: [{
    attribute: device.attribute, valueSchema: { type: "integer", minimum: 0, maximum: 100 },
    unitSchema: null, setter: null, enumCommands: [], sourcePath: "",
  }], commandArgumentSchemas: [], statusValues: [], presentationRefs: [] },
};
const duration = { unit: "Minute", value: { integer: 5 } };
const pair = { left: { type: "integer", integer: 30 }, right: { device } };
const range = { value: { device }, start: { integer: 20 }, end: { integer: 25 }, aggregation: "Any" };
const rule: RuleJson = { actions: [{ if: { and: [
  { remains: { duration, greaterThan: pair } },
  { between: range },
  { equals: { left: { device: { ...device, devices: ["lamp", "lamp2"] } }, right: { integer: 30 } } },
  { equals: { left: { device: { devices: ["lamp"], capability: "switch", attribute: "switch" } }, right: { string: "on" } } },
], then: [], else: [] } }] };
const [hold, between, multiple, state] = projectRule(rule).cards[0].conditions![0].children!;
const comparison = hold.children![0];

test("quick numeric edit uses the displayed comparison direction and commits the pair together", () => {
  const { initial, save } = quickCondition(rule, comparison.literals![0], comparison);
  assert.equal(initial.operator, "lessThan");
  assert.equal(quickConditionDirty(initial, initial), false);
  const next = { ...initial, operator: "greaterThanOrEquals" as const };
  assert.equal(quickConditionDirty(next, initial), true);
  for (const compile of [compileSchema, compileScalar]) {
    assert.equal(save!(rule, initial, context, compile), rule);
    const result = save!(rule, { ...next, value: 42 }, context, compile);
    const expected = structuredClone(rule);
    const owner = (expected.actions as { if: { and: RuleJson[] } }[])[0].if.and[0];
    owner.remains = { duration, lessThanOrEquals: { ...pair, left: { type: "integer", integer: 42 } } };
    assert.deepEqual(result, expected);
    assert.throws(() => save!(rule, { ...next, value: 101 }, context, compile), /값을 확인/);
    assert.throws(() => save!(result, next, context, compile), /초안이 변경/);
  }
});

test("both range limits can move past the old range on the same edit", () => {
  const { initial, save } = quickCondition(rule, between.literals![0], between);
  assert.equal(initial.end?.value, 25);
  assert.equal(quickConditionDirty({ ...initial, end: { used: true, text: "-" } }, initial), true);
  const input = { ...initial, value: 30, end: { used: true, value: 40 } };
  for (const compile of [compileSchema, compileScalar]) {
    assert.equal(save!(rule, initial, context, compile), rule);
    const result = save!(rule, input, context, compile);
    const expected = structuredClone(rule);
    const owner = (expected.actions as { if: { and: RuleJson[] } }[])[0].if.and[1];
    owner.between = { ...range, start: { integer: 30 }, end: { integer: 40 } };
    assert.deepEqual(result, expected);
    assert.throws(() => save!(rule, { ...input, value: 41 }, context, compile), /시작값.*끝값/);
    assert.throws(() => save!(rule, input, { ...context, deviceId: "other" }, compile), /다시 확인/);
  }
});

test("plain choices, multiple devices, standalone bounds and mismatched targets keep literal-only controls", () => {
  for (const condition of [multiple, state]) {
    assert.equal(quickCondition(rule, condition.literals![0], condition).save, undefined);
  }
  assert.equal(quickCondition(rule, between.literals![1], between).save, undefined);
  assert.equal(quickCondition(rule, between.literals![0], comparison).save, undefined);
  assert.equal(quickCondition(rule, comparison.literals![0]).save, undefined);
});

test("display a unit only for temperature readings with one confirmed unit across devices", () => {
  const literal = { ...multiple.literals![0], capability: "temperatureMeasurement", attribute: "temperature" };
  const units = (a?: string, b?: string) => temperatureUnitsFor([
    { deviceId: "lamp", temperatureUnit: a }, { deviceId: "lamp2", temperatureUnit: b },
  ]);
  assert.equal(units("°C", "°C")(literal), "°C");
  assert.equal(units("°C", "°F")(literal), undefined);
  assert.equal(units("°C")(literal), undefined);
  assert.equal(units("°C", "°C")(multiple.literals![0]), undefined);
});
