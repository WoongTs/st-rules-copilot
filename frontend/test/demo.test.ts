import assert from "node:assert/strict";
import { test } from "node:test";
import { demoReader, demoStart } from "../src/editor/demo.ts";
import { demoCatalog } from "../src/editor/demo-catalog.ts";
import { projectRule, type JsonValue } from "../src/editor/draft-model.ts";
import { soundbarNightModeLabel } from "../src/editor/editor-presentation.ts";

const { locationId, ruleId } = demoStart;
const signal = new AbortController().signal;

test("all demo rules have local devices, component definitions and readable cards", async () => {
  const rules = await demoReader.rules(locationId);
  assert.equal(new Set(rules.map(r => r.id)).size, 13);
  assert.equal(demoCatalog.filter(r => r.group === "home").length, 6);
  assert.equal(demoCatalog.filter(r => r.group === "appliances").length, 7);
  const devices = await demoReader.devices(locationId);
  const modes = await demoReader.modes!(locationId, signal);
  async function check(node: JsonValue): Promise<void> {
    if (!node || typeof node !== "object") return;
    if (!Array.isArray(node) && Array.isArray(node.devices)) {
      for (const id of node.devices) {
        assert.equal(typeof id, "string");
        for (const part of Array.isArray(node.commands) ? node.commands : [node]) {
          assert.ok(part && typeof part === "object" && !Array.isArray(part));
          const target = { locationId, deviceId: String(id), componentId: String(part.component), capabilityId: String(part.capability) };
          const { definition } = await demoReader.context(target, false, signal);
          assert.ok(definition);
          const key = String(part.attribute ?? part.command);
          const entries = part.attribute ? definition.attributes : definition.commands;
          assert.ok(entries && typeof entries === "object" && Object.hasOwn(entries, key), JSON.stringify({ target, key }));
        }
      }
    }
    for (const item of Object.values(node)) await check(item);
  }
  for (const listed of rules) {
    const original = await demoReader.detail(locationId, listed.id, signal);
    assert.equal(original.name, listed.name);
    assert.equal(original.group, undefined);
    assert.equal(original.description, undefined);
    const paragraphs = demoCatalog.find(rule => "example-" + rule.id === listed.id)?.description;
    assert.ok(paragraphs && paragraphs.length >= 2 && paragraphs.every(text => text.trim()), listed.name);
    assert.deepEqual(projectRule(original).issues, [], listed.name);
    assert.ok(devices.some(device => device.deviceId === listed.iconTarget?.deviceId));
    await check(original.actions);
  }
  assert.ok(modes.some(mode => mode.id === "야간") && modes.some(mode => mode.id === "외출"));
});

test("edits and unknown IDs cannot access a different location or change a fresh draft", async () => {
  const draft = await demoReader.detail(locationId, ruleId, signal);
  const original = structuredClone(draft);
  assert.ok(Array.isArray(draft.actions));
  draft.actions.length = 0;
  assert.deepEqual(await demoReader.detail(locationId, ruleId, signal), original);
  assert.deepEqual(await demoReader.rules("other"), []);
  assert.deepEqual(await demoReader.devices("other"), []);
  assert.deepEqual(await demoReader.modes!("other", signal), []);
  await assert.rejects(demoReader.detail("other", ruleId, signal));
  await assert.rejects(demoReader.detail(locationId, "unknown", signal));
  await assert.rejects(demoReader.context({ locationId, deviceId: "unknown", componentId: "main", capabilityId: "switch" }, false, signal));
});

test("only unambiguous soundbar execute arguments are replaced with a short label", () => {
  const path = { string: "/sec/networkaudio/advancedaudio" };
  const payload = (operand: unknown, extras = {}) => ({ map: { "x.com.samsung.networkaudio.nightmode": operand, ...extras } });
  const label = (args: unknown[]) => soundbarNightModeLabel("execute.execute", args);
  assert.equal(label([path, payload({ integer: 1 })]), "야간 모드 켜기");
  assert.equal(label([path, payload({ type: "integer", integer: 0 })]), "야간 모드 끄기");
  for (const value of [{ integer: 2 }, { string: "0" }, { integer: 1, extra: true }, { type: "string", integer: 1 }]) {
    assert.equal(label([path, payload(value)]), undefined);
  }
  assert.equal(label([path, payload({ integer: 1 }, { other: { integer: 1 } })]), undefined);
  assert.equal(label([{ string: "/example/audio" }, payload({ integer: 1 })]), undefined);
  assert.equal(soundbarNightModeLabel("other.execute", [path, payload({ integer: 1 })]), undefined);
});
