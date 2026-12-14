import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityContext } from "../../worker/src/capability-context";
import {
  comparisonField, comparisonSource, operatorForSide, operators, replaceComparison, triggers, type ComparisonInput,
} from "../src/editor/comparison-edit.ts";
import { compileSchema } from "../src/editor/command-input.ts";
import { compileScalar } from "../src/mcp-app/scalar-compiler.ts";
import { getRuleValue, projectRule, type RuleJson } from "../src/editor/draft-model.ts";

const sensor = { type: "device", device: {
  devices: ["hall"], component: "main", capability: "relativeHumidityMeasurement", attribute: "humidity", trigger: "Always",
} };
const threshold = { type: "integer", integer: 35 };
const pair = { left: sensor, right: threshold, metadata: { label: "keep" } };
const hold = { duration: { value: { integer: 3 }, unit: "Minute" }, type: "lessThan", lessThan: pair };
const base: RuleJson = { name: "습도", actions: [{ if: {
  and: [{ remains: hold }, { equals: { left: sensor, right: threshold } }],
  then: [{ futureAction: { preserve: true } }], else: [{ sleep: { duration: hold.duration } }],
} }] };
const comparison = projectRule(base).cards[0].conditions![0].children![0].children![0];
const source = comparisonSource(base, comparison)!;
const attributeContext = (deviceId: string, capabilityId = "relativeHumidityMeasurement",
  attribute = "humidity", valueSchema: unknown = { type: "number", minimum: 0, maximum: 100 }, unitSchema: unknown = null): CapabilityContext => ({
  deviceId, capabilityId, componentId: "main", capabilityVersion: 1, definition: { attributes: {} },
  presentation: null, deviceStatus: null, warnings: [],
  normalized: { attributeValueSchemas: [{ attribute, valueSchema, unitSchema, setter: null, enumCommands: [], sourcePath: "" }],
    commandArgumentSchemas: [], statusValues: [], presentationRefs: [] },
});
const context = attributeContext("hall");
function edit(input: Partial<ComparisonInput>, primary = context, secondary?: CapabilityContext) {
  const next = { ...source.input, ...input };
  const web = replaceComparison(base, base, source.path, next, primary, secondary, compileSchema);
  const card = replaceComparison(base, base, source.path, next, primary, secondary, compileScalar);
  assert.deepEqual(web, card);
  return web;
}

test("operator and trigger changes retain typed nested operands, duration, branches and unrelated siblings", () => {
  const original = structuredClone(base);
  assert.equal(edit({}), base);
  const updated = edit({ operator: "lessThanOrEquals", device: { ...source.input.device, trigger: "Never" } });
  const expected = structuredClone(base);
  const owner = getRuleValue(expected, source.path.slice(0, -1)) as RuleJson;
  Object.assign(owner, {
    type: "lessThanOrEquals",
    lessThanOrEquals: { ...pair, left: { ...sensor, device: { ...sensor.device, trigger: "Never" } } },
  });
  delete owner.lessThan;
  assert.deepEqual(updated, expected);
  assert.deepEqual(base, original);
  const branch = ["actions", 0, "if", "then"];
  assert.equal(getRuleValue(updated, branch), getRuleValue(base, branch));
});

test("routine labels preserve the three trigger values and both comparison directions", () => {
  assert.deepEqual(triggers, { Auto: "자동", Always: "트리거", Never: "선행 조건" });
  assert.equal(comparisonField(source.input.device, context, compileSchema).field.label, "습도");
  for (const [key, label, reversed] of [
    ["lessThan", "미만", "초과"], ["lessThanOrEquals", "이하", "이상"], ["equals", "같음", "같음"],
    ["greaterThan", "초과", "미만"], ["greaterThanOrEquals", "이상", "이하"],
  ] as const) {
    assert.equal(operators[operatorForSide(key, "left")], label);
    const shown = operatorForSide(key, "right");
    assert.equal(operators[shown], reversed);
    assert.equal(operatorForSide(shown, "right"), key);
  }
});

test("a device on the right keeps operand order and omitted Auto trigger", () => {
  const device = { devices: ["hall"], capability: "relativeHumidityMeasurement", attribute: "humidity" };
  const rule = { actions: [{ if: { greaterThan: { left: threshold, right: { device } }, then: [] } }] };
  const src = comparisonSource(rule, projectRule(rule).cards[0].conditions![0])!;
  assert.equal(src.side, "right");
  assert.equal(operatorForSide(src.input.operator, src.side), "lessThan");
  const updated = replaceComparison(rule, rule, src.path,
    { ...src.input, operator: operatorForSide("lessThanOrEquals", src.side) }, context, undefined, compileSchema);
  assert.deepEqual(getRuleValue(updated, ["actions", 0, "if", "greaterThanOrEquals"]), rule.actions[0].if.greaterThan);
});

test("a replacement target and its selection must agree, including scalar constraints and operator compatibility", () => {
  const device = { ...source.input.device, deviceId: "lamp", component: "light", capability: "switch", attribute: "switch" };
  const light = { ...attributeContext("lamp", "switch", "switch", { type: "string", enum: ["on", "off"] }), componentId: "light" };
  const selection = { device, operator: "equals" as const, literal: { used: true, value: "on" } };
  assert.throws(() => edit(selection), /다시 확인/);
  assert.throws(() => edit({ ...selection, operator: "lessThan" }, light), /숫자/);
  assert.throws(() => edit({ ...selection, literal: source.input.literal }, light), /전원 값/);
  assert.throws(() => edit({ literal: { used: true, value: 101 } }), /습도 값/);
  const result = edit(selection, light);
  assert.deepEqual(getRuleValue(result, [...source.path.slice(0, -1), "equals"]), {
    left: { type: "device", device: { devices: ["lamp"], component: "light", capability: "switch", attribute: "switch", trigger: "Always" } },
    right: { type: "string", string: "on" }, metadata: pair.metadata,
  });
});

test("two compatible sensor attributes can replace a literal and convert back", () => {
  const outdoor = attributeContext("outdoor");
  const other = { ...source.input.device, deviceId: "outdoor", trigger: "Never" as const };
  const result = edit({ other }, context, outdoor);
  assert.deepEqual(getRuleValue(result, [...source.path, "right"]), {
    type: "device", device: { ...sensor.device, devices: ["outdoor"], trigger: "Never" },
  });
  const two = comparisonSource(result, comparison)!;
  assert.deepEqual(two.input.other, other);
  const restored = replaceComparison(result, result, two.path,
    { ...two.input, other: undefined, literal: { used: true, value: 50 } }, context, undefined, compileSchema);
  assert.deepEqual(getRuleValue(restored, [...source.path, "right"]), { type: "decimal", decimal: 50 });
  assert.throws(() => edit({ other }, context), /같은 항목/);
  assert.throws(() => edit({ other: source.input.device }, context, context), /다른 기기/);
  assert.throws(() => edit({ other }, context, { ...outdoor, capabilityVersion: 2 }), /같은 항목/);
  assert.throws(() => edit({ other }, context, attributeContext("outdoor", undefined, undefined, undefined, { enum: ["%"] })), /같은 항목/);
});

test("untranslated attributes and per-device trigger choices survive edits on the other side", () => {
  const makeDevice = (id: string, trigger: string) => ({ device: {
    devices: [id], capability: "custom.mode", attribute: "level", trigger,
  } });
  const left = makeDevice("hall", "Auto"), right = makeDevice("outdoor", "Never");
  const rule = { actions: [{ if: { lessThan: { left, right }, then: [] } }] };
  const src = comparisonSource(rule, projectRule(rule).cards[0].conditions![0])!;
  const primary = attributeContext("hall", "custom.mode", "level");
  const secondary = attributeContext("outdoor", "custom.mode", "level");
  const next = { ...src.input, other: { ...src.input.other!, trigger: "Always" as const } };
  for (const compile of [compileSchema, compileScalar]) {
    assert.equal(comparisonField(src.input.device, primary, compile).field.label, "기준값");
    assert.equal(replaceComparison(rule, rule, src.path, src.input, primary, secondary, compile), rule);
    const changed = replaceComparison(rule, rule, src.path, next, primary, secondary, compile);
    assert.deepEqual(getRuleValue(changed, src.path), { left, right: makeDevice("outdoor", "Always") });
  }
});

test("reject stale drafts, forged paths, malformed and ambiguous operands without touching source", () => {
  assert.throws(() => replaceComparison(structuredClone(base), base, source.path, source.input, context, undefined, compileSchema), /다시 여세요/);
  const fake = { ...base, future: { lessThan: pair } };
  assert.throws(() => replaceComparison(fake, fake, ["future", "lessThan"], source.input, context, undefined, compileSchema), /편집할 수/);
  for (const invalid of [
    { ...pair, aggregation: "All" },
    { ...pair, future: true },
    { left: { device: { ...sensor.device, devices: ["hall", "room"] } }, right: threshold },
    { left: { device: { ...sensor.device, path: "value" } }, right: threshold },
    { left: { device: { ...sensor.device, trigger: "Later" } }, right: threshold },
    { left: sensor, right: { integer: 20, type: "string" } },
    { left: sensor, right: { device: { ...sensor.device, attribute: "other" } } },
  ] as RuleJson[]) {
    const rule = { actions: [{ if: { lessThan: invalid, then: [] } }] };
    assert.equal(comparisonSource(rule, projectRule(rule).cards[0].conditions![0]), undefined);
  }
});
