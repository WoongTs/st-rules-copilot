import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCapabilityContext, type CapabilityContext } from "../../worker/src/capability-context.ts";
import { compileSchema } from "../src/editor/command-input.ts";
import { commandChoices, encodeInputs, fieldFor } from "../src/editor/command-fields.ts";
import { attributeLabel, conditionValueLabel } from "../src/editor/command-labels.ts";
import { joinChoices } from "../src/editor/command-targets.ts";
import { commandSource, diffRule, editDraft, getRuleValue, projectRule, replaceCommand, revertDraftValue, type RuleJson } from "../src/editor/draft-model.ts";
import { describeChange } from "../src/editor/editor-presentation.ts";
import { compileScalar } from "../src/mcp-app/scalar-compiler.ts";

const dataPath = ["actions", 0, "command"];
const path = [...dataPath, "commands", 0];
const command = {
  devices: ["a"], sequence: { devices: "Serial" },
  commands: [{ component: "main", capability: "mode", command: "set", arguments: [{ type: "string", string: "low" }], metadata: { keep: true } }]
};
const future = { futureAction: { keep: true } };
const base: RuleJson = { name: "환기", actions: [{ command }, future] };

function context(deviceId: string, values?: string[], version = 1, modes = ["low", "medium", "high"]): CapabilityContext {
  const definition = { commands: { set: { arguments: [{ name: "mode", schema: { type: "string", enum: modes } }] } } };
  const presentation = { automation: { actions: [
    { displayType: "list", list: { command: "set", supportedValues: "modes.value" } }
  ] } };
  const deviceStatus = values && { modes: { value: values } };
  return { deviceId, componentId: "main", capabilityId: "mode", capabilityVersion: version,
    definition, presentation, deviceStatus: deviceStatus ?? null,
    ...normalizeCapabilityContext(definition, deviceStatus ?? null, presentation) };
}

const a = context("a", ["low", "medium"]);
const b = context("b", ["medium", "high"]);
const settings = {
  deviceIds: ["a", "b"], component: "main", capability: "mode", command: "set",
  args: [{ type: "string", string: "medium" }]
};

test("boolean captions respect the device and never change the JSON type or optionality", () => {
  assert.equal(conditionValueLabel("switch", "switch", false), "꺼짐");
  assert.equal(conditionValueLabel("audioMute", "mute", true), "켜짐");
  assert.equal(conditionValueLabel("custom", "unknown", false), "아니요");
  assert.equal(conditionValueLabel("custom", "enabled", false), "사용 안 함");
  assert.equal(conditionValueLabel("custom", "enabled", "false"), undefined);
  assert.equal(attributeLabel("presenceSensor", "presence"), "재실 여부");
  assert.equal(attributeLabel("illuminanceMeasurement", "illuminance"), "주변 밝기");
  assert.equal(attributeLabel("contactSensor", "contact"), "열림 상태");
  const definition = { commands: { set: {
    arguments: [{ name: "enabled", optional: true, schema: { type: "boolean" } }]
  } } };
  const presentation = { automation: { actions: [{
    displayType: "list", list: { command: "set", alternatives: [{ key: false, value: "알림 끄기" }] }
  }] } };
  const source = { ...a, definition, presentation, deviceStatus: null, ...normalizeCapabilityContext(definition, null, presentation) };
  for (const compile of [compileSchema, compileScalar]) {
    const [{ fields }] = commandChoices(source, compile);
    assert.deepEqual(fields[0].options, [true, false]);
    assert.equal(fields[0].alternatives.get(true), "사용");
    assert.equal(fields[0].alternatives.get(false), "알림 끄기");
    assert.deepEqual(encodeInputs(fields, [{ used: false }]), []);
    assert.deepEqual(encodeInputs(fields, [{ used: true, value: false }]), [{ boolean: false }]);
    assert.throws(() => encodeInputs(fields, [{ used: true, value: "false" }]));
  }
});

test("web and card settings keep device labels and raw values separate", () => {
  const definition = { commands: { setVolumeLevel: {
    arguments: [{ name: "volumeLevel", schema: { type: "string", enum: ["quiet", "normal"] } }]
  } } };
  const presentation = { automation: { actions: [{
    label: "음성 안내", displayType: "list", list: { command: "setVolumeLevel", alternatives: [{ key: "quiet", value: "작게" }] }
  }] } };
  const source = {
    deviceId: "a", componentId: "main", capabilityId: "samsungce.airConditionerAudioFeedback", capabilityVersion: 1,
    definition, presentation, deviceStatus: null, ...normalizeCapabilityContext(definition, null, presentation)
  };
  for (const compile of [compileSchema, compileScalar]) {
    const [choice] = commandChoices(source, compile);
    assert.equal(choice.name, "setVolumeLevel");
    assert.equal(choice.label, "안내음 설정");
    assert.equal(choice.fields[0].name, "volumeLevel");
    assert.equal(choice.fields[0].label, "안내음");
    assert.equal(choice.fields[0].alternatives.get("quiet"), "작게");
    assert.deepEqual(choice.fields[0].options, ["quiet", "normal"]);
    const range = { type: "integer", minimum: 0, maximum: 100 };
    const level = fieldFor("level", false, range, "switchLevel.setLevel", compile);
    assert.equal(level.label, "밝기");
    assert.equal(level.hint, "0~100");
    assert.ok(level.validate(0) && level.validate(100) && !level.validate(101));
    const custom = fieldFor("level", false, { ...range, exclusiveMinimum: true }, "vendor.audio.set", compile);
    assert.equal(custom.label, "설정값");
    assert.equal(custom.identifier, "level");
    assert.match(custom.hint, /0 초과/);
    assert.ok(!custom.validate(0) && custom.validate(100));
  }
});

test("device-provided group names never make opposing actions look identical", () => {
  const definition = { commands: { on: { arguments: [] }, off: { arguments: [] } } };
  const presentation = { automation: { actions: ["on", "off"].map(command => ({
    displayType: "button", button: { command }, label: "전원"
  })) } };
  const choices = commandChoices({
    deviceId: "a", componentId: "main", capabilityId: "switch", capabilityVersion: 1,
    definition, presentation, deviceStatus: null, ...normalizeCapabilityContext(definition, null, presentation)
  }, compileScalar);
  assert.deepEqual(choices.map(choice => [choice.name, choice.label]), [["on", "켜기"], ["off", "끄기"]]);
});

test("web and embedded validators allow the intersection and review a new target and its arguments as one change", () => {
  const original = structuredClone(base);
  const outputs = [compileSchema, compileScalar].map(compile => {
    const [checkedChoice] = joinChoices([a, b], compile);
    assert.deepEqual(checkedChoice.fields[0].options, ["medium"]);
    const next = replaceCommand(base, base, path, { ...settings, checkedChoice });
    assert.equal(commandSource(next, path)?.single, false);
    assert.equal(commandSource(next, path)?.singleCommand, true);
    assert.deepEqual(getRuleValue(next, dataPath), {
      ...command, devices: ["a", "b"],
      commands: [{ ...command.commands[0], arguments: settings.args }]
    });
    assert.deepEqual(getRuleValue(next, ["actions", 1]), future);
    const changes = diffRule(base, next);
    assert.deepEqual(changes.map(change => change.path), [dataPath]);
    const names = { deviceNames: { a: "거실", b: "주방" } };
    const review = describeChange(changes[0], base, next, projectRule(next, names), projectRule(base, names));
    assert.match(review.before, /거실.*low/);
    assert.match(review.after, /거실.*주방.*medium/);
    const renamed = editDraft(next, ["name"], "바뀐 이름");
    assert.deepEqual(revertDraftValue(base, renamed, dataPath), { ...base, name: "바뀐 이름" });
    const [left] = joinChoices([b], compile);
    const reduced = replaceCommand(next, next, path, { ...settings, deviceIds: ["b"], checkedChoice: left });
    assert.deepEqual(getRuleValue(reduced, [...dataPath, "devices"]), ["b"]);
    assert.deepEqual(diffRule(next, reduced).map(change => change.path), [dataPath]);
    assert.deepEqual(revertDraftValue(next, reduced, dataPath), next);
    return next;
  });
  assert.deepEqual(outputs[0], outputs[1]);
  assert.deepEqual(base, original);
});

test("target edits reject incomplete, incompatible or stale choices, empty groups and unsupported arguments", () => {
  const [choice] = joinChoices([a, b], compileSchema);
  const apply = (selection: Parameters<typeof replaceCommand>[3]) => replaceCommand(base, base, path, selection);
  assert.throws(() => apply(settings));
  for (const ids of [[], ["a", "a"], ["b", "a"], ["a", "c"], ["a", "b", "c"]]) {
    assert.throws(() => apply({ ...settings, deviceIds: ids, checkedChoice: choice }));
  }
  for (const args of [[], [{ string: "low" }], [{ string: "high" }], [...settings.args, { integer: 5 }]]) {
    assert.throws(() => apply({ ...settings, args, checkedChoice: choice }));
  }
  const inputs = [
    context("b", ["high"]), context("b"), context("b", ["medium"], 2),
    context("b", ["medium"], 1, ["medium"]), { ...b, normalized: { ...b.normalized, commandArgumentSchemas: [] } }
  ];
  for (const input of inputs) {
    const [checkedChoice] = joinChoices([a, input], compileSchema);
    assert.throws(() => apply({ ...settings, checkedChoice }));
  }
  assert.throws(() => joinChoices([a, { ...b, componentId: "other" }], compileSchema));
  assert.throws(() => joinChoices([a, { ...b, capabilityId: "other" }], compileSchema));
  assert.throws(() => apply({ ...settings, command: "other", checkedChoice: choice }));
  assert.throws(() => replaceCommand(base, structuredClone(base), path, { ...settings, checkedChoice: choice }));
  const many: RuleJson = { ...base, actions: [{ command: { ...command, commands: [...command.commands, ...command.commands] } }] };
  assert.equal(commandSource(many, path)?.singleCommand, false);
  assert.throws(() => replaceCommand(many, many, path, { ...settings, checkedChoice: choice }));
});

test("adding a target to an argument-free command preserves omitted component and arguments", () => {
  const original = { actions: [{ command: { devices: ["a"], commands: [{ capability: "switch", command: "off" }] } }] };
  const definition = { commands: { off: { arguments: [] } } };
  const [checkedChoice] = joinChoices(["a", "b"].map(deviceId => ({
    deviceId, componentId: "main", capabilityId: "switch", capabilityVersion: 1, definition,
    presentation: null, deviceStatus: null, ...normalizeCapabilityContext(definition, null, null)
  })), compileScalar);
  const updated = replaceCommand(original, original, path, {
    deviceIds: ["a", "b"], component: "main", capability: "switch", command: "off", args: [], checkedChoice
  });
  assert.deepEqual(getRuleValue(updated, path), getRuleValue(original, path));
  assert.deepEqual(getRuleValue(updated, [...dataPath, "devices"]), ["a", "b"]);
});
