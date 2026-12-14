import assert from "node:assert/strict";
import test from "node:test";
import type { CapabilityContext } from "../../worker/src/capability-context";
import { compileSchema } from "../src/editor/command-input.ts";
import { compileScalar } from "../src/mcp-app/scalar-compiler.ts";
import { deviceConditionSource, replaceDeviceCondition, type DeviceConditionInput } from "../src/editor/device-condition-edit.ts";
import { getRuleValue, projectRule, replaceConditionLiteral, type RuleJson, type RulePath } from "../src/editor/draft-model.ts";

const device = { devices: ["speaker"], capability: "audioVolume", attribute: "volume" };
const operand = { type: "device", device };
const duration = { value: { integer: 5 }, unit: "Minute" };
const bounds = { minimum: 0, maximum: 100, type: "integer" };
function context(deviceId = "speaker", capabilityId = "audioVolume", attribute = "volume",
  valueSchema: unknown = bounds, componentId = "main"): CapabilityContext {
  return {
    deviceId, componentId, capabilityId, capabilityVersion: 1, definition: { attributes: {} },
    deviceStatus: null, presentation: null, warnings: [],
    normalized: { attributeValueSchemas: [{ attribute, valueSchema, unitSchema: null, setter: null, enumCommands: [], sourcePath: "" }],
      commandArgumentSchemas: [], statusValues: [], presentationRefs: [] },
  };
}

function edit(rule: RuleJson, path: RulePath, input: DeviceConditionInput, target = context()) {
  const before = structuredClone(rule);
  const web = replaceDeviceCondition(rule, rule, path, input, target, compileSchema);
  const card = replaceDeviceCondition(rule, rule, path, input, target, compileScalar);
  assert.deepEqual(web, card);
  assert.deepEqual(rule, before);
  return web;
}

test("changes and remains edit the monitored value only, preserving trigger omission, duration and siblings", () => {
  const rule = { actions: [{ if: { or: [
    { changes: { id: "event", operand } },
    { remains: { id: "hold", duration, operand: { device: { ...device, trigger: "Auto", component: "main" } } } },
  ], then: [{ future: { keep: true } }] } }] };
  const [event, hold] = projectRule(rule).cards[0].conditions![0].children!.map(c => deviceConditionSource(rule, c)!);
  assert.equal(event.input.kind, "changes");
  assert.equal(hold.input.kind, "remains");
  assert.equal(edit(rule, event.path, event.input), rule);
  assert.equal(edit(rule, hold.path, hold.input), rule);
  const target = { ...event.input.device, deviceId: "lamp", component: "left", capability: "switch", attribute: "switch" };
  const changed = edit(rule, event.path, { ...event.input, device: target },
    context("lamp", "switch", "switch", { type: "string", enum: ["on", "off"] }, "left"));
  assert.deepEqual(getRuleValue(changed, event.path), { id: "event", operand: {
    type: "device", device: { devices: ["lamp"], component: "left", capability: "switch", attribute: "switch" },
  } });
  const updated = edit(changed, hold.path, { ...hold.input, device: { ...hold.input.device, trigger: "Never" } });
  assert.deepEqual(getRuleValue(updated, hold.path), { id: "hold", duration, operand: { device: { ...device, component: "main", trigger: "Never" } } });
  assert.equal(getRuleValue(updated, [...hold.path, "duration"]), duration);
  assert.equal(getRuleValue(updated, event.path), getRuleValue(changed, event.path));
  assert.equal(getRuleValue(updated, ["actions", 0, "if", "then"]), rule.actions[0].if.then);
});

const between = { value: operand, start: { type: "integer", integer: 0 }, end: { integer: 80 }, metadata: { keep: true } };
const range = { actions: [{ if: { remains: { id: "r", duration, between }, then: [], else: [] } }] };
const condition = projectRule(range).cards[0].conditions![0].children![0];
const source = deviceConditionSource(range, condition)!;

test("a numeric range changes target and bounds together, preserving the enclosing hold and typed operands", () => {
  const { input, path } = source;
  assert.equal(input.kind, "between");
  assert.equal(edit(range, path, input), range);
  const target = { deviceId: "hall", component: "main", capability: "temperatureMeasurement", attribute: "temperature", trigger: "Always" as const };
  const next = edit(range, path, { ...input, device: target, start: { used: true, value: -3.5 }, end: { used: true, value: 12.5 } },
    context("hall", "temperatureMeasurement", "temperature", { type: "number" }));
  assert.deepEqual(getRuleValue(next, path), {
    ...between, value: { type: "device", device: { devices: ["hall"], capability: target.capability, attribute: target.attribute, trigger: "Always" } },
    start: { type: "decimal", decimal: -3.5 }, end: { decimal: 12.5 },
  });
  assert.equal(getRuleValue(next, [...path.slice(0, -1), "duration"]), duration);
  assert.equal(getRuleValue(next, ["actions", 0, "if", "else"]), range.actions[0].if.else);
});

test("equal numbers entered on a replacement target use its numeric type and keep explicit type markers", () => {
  const limits = { ...between, start: { type: "decimal", decimal: 20 }, end: { decimal: 25 } };
  const original = { actions: [{ if: { between: limits, then: [] } }] };
  const { input, path } = deviceConditionSource(original, projectRule(original).cards[0].conditions![0])!;
  const lamp = { ...input.device, deviceId: "lamp", capability: "switchLevel", attribute: "level" };
  const next = edit(original, path, { ...input, device: lamp }, context("lamp", "switchLevel", "level"));
  assert.deepEqual(getRuleValue(next, [...path, "start"]), { type: "integer", integer: 20 });
  assert.deepEqual(getRuleValue(next, [...path, "end"]), { integer: 25 });
});

test("web and card reject invalid limits, target mismatches, stale edits, malformed inputs and non-condition paths", () => {
  const { input, path } = source;
  assert.equal(input.kind, "between");
  for (const compile of [compileSchema, compileScalar]) {
    const apply = (change: Partial<typeof input>, target = context()) =>
      replaceDeviceCondition(range, range, path, { ...input, ...change }, target, compile);
    assert.throws(() => apply({ start: { used: true, value: 81 } }), /시작값.*끝값/);
    assert.throws(() => apply({ end: { used: true, value: 101 } }), /끝값/);
    assert.throws(() => apply({ start: { used: true, value: 1.5 } }), /시작값/);
    assert.throws(() => apply({ end: { used: true } }), /끝값/);
    assert.throws(() => apply({}, context("other")), /다시 확인/);
    assert.throws(() => apply({}, context(undefined, undefined, undefined, { type: "boolean" })), /숫자 항목/);
    assert.throws(() => apply({ device: { ...input.device, trigger: "bad" as "Never" } }), /조건 유형/);
    assert.throws(() => replaceDeviceCondition(structuredClone(range), range, path, input, context(), compile), /다시 여세요/);
    const fake = { ...range, metadata: { between } };
    assert.throws(() => replaceDeviceCondition(fake, fake, ["metadata", "between"], input, context(), compile), /편집할 수/);
  }
  assert.throws(() => replaceConditionLiteral(range, range, [...path, "start"], { integer: 81 }), /시작값.*끝값/);
  assert.throws(() => replaceConditionLiteral(range, range, [...path, "end"], { decimal: -1.5 }), /시작값.*끝값/);
  assert.doesNotThrow(() => replaceConditionLiteral(range, range, [...path, "end"], { integer: 0 }));
});

test("detection targets exclude condition wrappers, ambiguous inputs, paths, multiple devices and clock ranges", () => {
  for (const filter of [
    { changes: { equals: { left: operand, right: { integer: 0 } } } },
    { changes: { operand, equals: { left: operand, right: { integer: 0 } } } },
    { changes: { operand, extra: true } },
    { remains: { operand } },
    { changes: { operand: { device: { ...device, path: "value" } } } },
    { changes: { operand: { device: { ...device, devices: ["one", "two"] } } } },
    { between: { ...between, value: { time: { reference: "Now" } } } },
    { between: { ...between, start: { device } } },
    { between: { ...between, aggregation: "other" } },
  ] as RuleJson[]) {
    const rule = { actions: [{ if: { ...filter, then: [] } }] };
    assert.equal(deviceConditionSource(rule, projectRule(rule).cards[0].conditions![0]), undefined);
  }
});
