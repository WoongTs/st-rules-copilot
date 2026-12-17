import { describe, expect, it } from "vitest";
import {
  buildRuleJsonReferenceCheckResponse, scanRuleJsonReferences,
  type RuleJsonCandidate, type RuleJsonReferenceCheckContext
} from "../src/rule-json-reference-check";
import { RULE_REFERENCE_CATALOG } from "../src/rule-references";
import { referenceCheckResultParts } from "../src/flow-guidance";
import { toolNames } from "../src/ai-instructions";

const context: RuleJsonReferenceCheckContext = {
  locations: [{ locationId: "home", name: "Home" }],
  devices: [
    { deviceId: "lamp", label: "Lamp", capabilities: ["switch"] },
    { deviceId: "sensor", label: "Sensor", capabilities: ["temperatureMeasurement"] }
  ]
};
const sensor = {
  devices: ["sensor"], component: "main", capability: "temperatureMeasurement", attribute: "temperature"
};
const toggle = { devices: ["lamp"], component: "main", capability: "switch", attribute: "switch" };
const rule = (...actions: Record<string, unknown>[]): RuleJsonCandidate => ({ name: "Example", actions });
const command = (...args: unknown[]) => ({
  command: { devices: ["lamp"], commands: [
    { component: "main", capability: "switch", command: "on", arguments: args }
  ] }
});
function check(ruleJson: RuleJsonCandidate, inventory = context) {
  const original = structuredClone(ruleJson);
  const input = { locationId: "home", ruleJson };
  const scan = scanRuleJsonReferences(input);
  const result = buildRuleJsonReferenceCheckResponse(input, scan, inventory);
  expect(ruleJson).toEqual(original);
  return { scan, ...result };
}

describe("map values and supplemental references", () => {
  it("treats map keys as data and still traverses nested operands", () => {
    const map = JSON.parse('{"device":{"string":"data"},"location":{"string":"home"},"command":{"integer":1},"__proto__":{"string":"data"}}');
    const result = check(rule(command({ map }, { array: { operands: [{ map: {
      device: { device: sensor }, command: { map: { device: { string: "safe" } } }
    } }] } })));
    expect(result.referencesOk).toBe(true);
    expect(result.scan.locationReferences).toEqual([]);
    expect(result.scan.deviceReferences).toHaveLength(2);
    expect(result.scan.deviceReferences[1].deviceIdsPath).toContain(".array.operands[0].map.device.device.devices");
  });

  it("finds invalid inner references at their actual paths including escaped map keys", () => {
    const right = { map: { "vendor.x": { map: {
      device: { device: { ...sensor, devices: ["missing"] } }, location: { location: { locationId: "other" } }
    } } } };
    const { errors } = check(rule({ if: { and: [{ changes: { equals: { left: { device: sensor }, right } } }] } }));
    const prefix = '$.ruleJson.actions[0].if.and[0].changes.equals.right.map["vendor.x"].map.';
    expect(errors).toMatchObject([
      { code: "LOCATION_MISMATCH", path: prefix + "location.location.locationId" },
      { code: "UNKNOWN_DEVICE", path: prefix + "device.device.devices[0]" }
    ]);
  });

  it("does not confuse extension fields or ordinary map keys with new references", () => {
    const data = { toggle: { string: "x" }, datetime: { string: "x" } };
    const { scan } = check(rule(command({ map: data }), { extension: {
      toggle, datetime: { locationId: "other" }
    } }));
    expect(scan.toggleReferences).toEqual([]);
    expect(scan.datetimeReferences).toEqual([]);
  });

  it("reports toggle mismatches only against a complete inventory without blocking", () => {
    const action = { toggle: { ...toggle, devices: ["missing", "sensor", "lamp"] } };
    const single = check(rule(action), { ...context, devices: [] });
    expect(single.scan.deviceReferences).toEqual([]);
    expect(single.scan.toggleReferences[0].deviceIdsPath).toBe("$.ruleJson.actions[0].toggle.devices");
    expect(single.advice).toEqual([]);
    const mixed = rule(command(), { every: { actions: [{ if: { then: [action] } }] } });
    expect(check(mixed, { ...context, devicesComplete: false }).advice).toEqual([]);
    const result = check(mixed, { ...context, devicesComplete: true });
    expect(result.referencesOk).toBe(true);
    expect(result.errors).toEqual([]);
    const prefix = "$.ruleJson.actions[1].every.actions[0].if.then[0].toggle";
    expect(result.advice).toEqual([
      { code: "CHECK_TOGGLE_TARGET", path: prefix + ".devices[0]" },
      { code: "CHECK_TOGGLE_TARGET", path: prefix + ".capability" }
    ]);
  });

  it("compares datetime and scheduled locations without changing mandatory limits", () => {
    const datetime = { reference: "Midnight", locationId: "other" };
    const result = check(rule(
      { if: { between: { value: { datetime }, start: { datetime: { ...datetime, locationId: "home" } } } } },
      { every: { specific: datetime, actions: [{ toggle }] } },
      ...Array(200).fill({ location: { locationId: "home" } })
    ));
    expect(result.referencesOk).toBe(true);
    expect(result.advice).toEqual([
      { code: "CHECK_DATETIME_LOCATION", path: "$.ruleJson.actions[0].if.between.value.datetime.locationId" },
      { code: "CHECK_DATETIME_LOCATION", path: "$.ruleJson.actions[1].every.specific.locationId" }
    ]);
  });
});

describe("non-blocking structure advice", () => {
  const left = { device: sensor };
  const comparison = { lessThan: { left, right: { device: sensor } } };
  const gate = { equals: { left: { device: { ...toggle, trigger: "Never" } }, right: { string: "on" } } };
  const fan = (condition: object, then: unknown = [command()]) => ({
    if: { and: [gate, condition], then }
  });
  const prefix = "$.ruleJson.actions[0].if.and[1].lessThan";
  it.each([
    [fan({ lessThan: { left } }), "MISSING_OPERAND", prefix + ".right"],
    [fan({ lessThan: { left: { device: { ...sensor, trigger: "Sometimes" } }, right: left } }),
      "INVALID_TRIGGER", prefix + ".left.device.trigger"],
    [fan(comparison, command()), "EXPECTED_ACTION_ARRAY", "$.ruleJson.actions[0].if.then"],
    [fan({ lessThan: { left, right: { integer: "25" } } }), "INVALID_LITERAL_TYPE", prefix + ".right.integer"],
    [fan(comparison, [{ sleep: { duration: { value: { integer: 2 }, unit: "Minutes" } } }]),
      "INVALID_INTERVAL_UNIT", "$.ruleJson.actions[0].if.then[0].sleep.duration.unit"]
  ] as const)("reports one precise advisory for %j", (action, code, path) => {
    const result = check(rule(action));
    expect(result.referencesOk).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.advice).toEqual([{ code, path }]);
  });

  it("preserves ambiguous extensions, signed offsets, dynamic durations and optional branches", () => {
    const source = rule(
      fan(comparison), fan({ lessThann: { left } }), fan({ futureCondition: { integer: "custom" } }),
      { if: { changes: { operand: left } } },
      { if: { remains: { ...comparison, duration: { value: left, unit: "Minute" } } } },
      { group: { parallel: true, actions: [
        command({ string: "opaque JSON: {integer: false}" }, { custom: 7, integer: "opaque" },
          { time: { reference: "Sunset", offset: { value: { integer: -30 }, unit: "Minute" } } }),
        { futureAction: { if: { then: {} }, sleep: { duration: { unit: "anything" } } } }
      ] } }
    );
    expect(check(source)).toMatchObject({ referencesOk: true, advice: [] });
  });

  it("bounds advice independently of required validation and preserves literal map paths", () => {
    const invalid = { map: { "private.key": { boolean: "false" } } };
    const result = check(rule(command(invalid, { decimal: "1.2" }, { string: 123 }, ...Array(25).fill({ integer: 0.5 })),
      { device: { ...sensor, devices: ["missing"] } }));
    expect(result.advice).toHaveLength(20);
    expect(result.advice[0].path).toContain('.arguments[0].map["private.key"].boolean');
    expect(result.errors).toMatchObject([{ code: "UNKNOWN_DEVICE" }]);
    expect(result.referencesOk).toBe(false);
  });

  it("continues checking required references when an optional inspection throws", () => {
    let attempts = 0;
    // Only the advisory reads this synthetic non-enumerable field.
    const duration = Object.defineProperty({}, "unit", { get() { attempts++; throw new Error("optional"); } });
    for (const id of ["lamp", "missing"]) {
      const result = check(rule({ sleep: { duration } }, { device: { ...toggle, devices: [id] } }));
      expect(result.referencesOk).toBe(id === "lamp");
      expect(result.errors.map(e => e.code)).toEqual(id === "lamp" ? [] : ["UNKNOWN_DEVICE"]);
      expect(result.advice).toEqual([]);
    }
    expect(attempts).toBe(2);
  });
});

describe("existing Rule reference boundaries", () => {
  it("preserves each catalog payload without requiring a full grammar match", () => {
    for (const { id, example } of RULE_REFERENCE_CATALOG) {
      const copy = structuredClone(example);
      const scan = scanRuleJsonReferences({ locationId: "<locationId>", ruleJson: example as RuleJsonCandidate });
      expect(scan.errors, id).toEqual([]);
      expect(scan.advice, id).toEqual([]);
      expect(example).toEqual(copy);
    }
  });

  it("keeps existing target checks even inside an unknown extension", () => {
    const device = { ...sensor, devices: ["missing"] };
    const result = check(rule({ vendor: { map: { device } } }));
    expect(result.referencesOk).toBe(false);
    expect(result.errors).toMatchObject([{ code: "UNKNOWN_DEVICE", path: "$.ruleJson.actions[0].vendor.map.device.devices[0]" }]);
  });

  it.each([
    [{ devices: ["unknown"] }, "UNKNOWN_DEVICE"],
    [{ component: "other" }, "DEVICE_COMPONENT_MISSING"],
    [{ capability: "switch" }, "DEVICE_CAPABILITY_MISSING"]
  ] as const)("keeps the blocking reference check for %j", (change, code) => {
    const result = check(rule({ if: { equals: { left: { device: { ...sensor, ...change } }, right: { integer: 0 } } } }));
    expect(result.referencesOk).toBe(false);
    expect(result.errors.map(e => e.code)).toEqual([code]);
  });

  it("preserves command component policy including the action-level fallback", () => {
    const cmd = { devices: ["lamp"], commands: [{ capability: "switch", command: "on" }] };
    const missing = check(rule({ command: cmd }));
    expect(missing.errors.map(e => e.code)).toEqual(["COMMAND_COMPONENT_REQUIRED"]);
    const main = check(rule({ command: { ...cmd, component: "main" } }));
    expect(main.referencesOk).toBe(true);
    expect(check(rule({ command: { ...cmd, component: "main", devices: ["lamp", "sensor"] } })).errors)
      .toMatchObject([{ code: "DEVICE_CAPABILITY_MISSING" }]);
    expect(check(rule({ command: { ...cmd, component: "other" } })).referencesOk).toBe(false);
    expect(check(rule({ command: { ...cmd, commands: [{ ...cmd.commands[0], component: "" }] } })).referencesOk).toBe(false);
  });

  it.each([1999, 2000, 2001])("retains the node limit at %i nodes", count => {
    const result = check(rule({ values: Array(count - 5).fill(1) }));
    expect(result.referencesOk).toBe(count <= 2000);
    if (count > 2000) expect(result.errors[0].code).toBe("REFERENCE_CHECK_LIMIT_EXCEEDED");
  });

  it.each([199, 200, 201])("retains existing limits for %i reference groups", count => {
    const location = { location: { locationId: "home" } };
    const devices = Array.from({ length: count }, () => ({ device: sensor }));
    expect(check(rule(...devices)).referencesOk).toBe(count <= 200);
    expect(check(rule(...Array(count - 1).fill(location), command())).referencesOk).toBe(count <= 200);
    // Location-only references previously did not trigger the device/command limit.
    expect(check(rule(...Array(count).fill(location))).referencesOk).toBe(true);
  });

  it("checks the actual location and does not rely on a new syntax judgment", () => {
    expect(check(rule({ location: { locationId: "elsewhere" } })).errors[0].code).toBe("LOCATION_MISMATCH");
    expect(check(rule({ device: sensor }), { ...context, locations: [] }).errors[0].code).toBe("UNKNOWN_LOCATION");
  });
});
describe("branch ownership and focused reference feedback", () => {
  const comparison = (trigger = "Always") => ({
    equals: {left: {device: {...sensor, trigger}}, right: {integer: 20}}
  });
  const gate = {or: [comparison("Never"), comparison("Never")]};
  const inner = {if: comparison(), then: [command()]};

  it("finds the newly visible child only after an outer repair, without changing the reference verdict", () => {
    const first = check(rule({if: {...comparison(), then: [{if: gate, then: [command()], else: [inner]}]}}));
    const path = "$.ruleJson.actions[0].if.then[0]";
    expect(first.referencesOk).toBe(true);
    expect(first.advice).toEqual(["then", "else"].map(k => ({
      code: "MISPLACED_BRANCH", path: path+"."+k, suggestedPath:path+".if."+k
    })));
    const second = check(rule({if: {...comparison(), then: [{if: {...gate, else: [inner]}}]}}));
    expect(second.advice).toEqual([{code:"MISPLACED_BRANCH",path:path+".if.else[0].then",
      suggestedPath:path+".if.else[0].if.then"}]);
    const fixed = check(rule({if: {...comparison(), then: [{if: {...gate, else: [
      {if: {...inner.if, then: inner.then}}
    ]}}]}}));
    expect(fixed.advice).toEqual([]);
    expect(fixed.referencesOk).toBe(true);
  });

  it("never guesses an owner in extensions, duplicate keys, command data or ambiguous actions", () => {
    const raw={if:{...comparison(),then:[]},then:[command()]};
    const input=rule(raw,{...inner,unknown:{}},{if:{customCondition:{}},then:[]},
      {if:{...comparison(),customCondition:{}},else:[]}, {if:comparison(),else:[]},
      command({map:{if:{string:"hidden"},then:{string:"x"}}}),{execute:inner});
    expect(check(input).advice).toEqual([{code:"MISPLACED_BRANCH",
      path:"$.ruleJson.actions[4].else",suggestedPath:"$.ruleJson.actions[4].if.else"}]);
    const missing=check(rule({...inner,then:[{device:{...sensor,devices:["missing"]}}]}));
    expect(missing.referencesOk).toBe(false);
    expect(missing.errors[0].code).toBe("UNKNOWN_DEVICE");
    expect(missing.advice[0].code).toBe("MISPLACED_BRANCH");
  });

  it("gives normal nested drafts the same concise response as a single condition", () => {
    const input = rule({if:{and:[comparison(),comparison(),comparison("Auto"),comparison("Never"),
      {equals:{left:{device:sensor},right:{string:"private-value"}}}],
      then:[{if:{...comparison(),then:[{execute:{private:"private-id"}}]}}]}} ,
      ...Array.from({length:10},()=>({if:comparison()})));
    const render = (draft: RuleJsonCandidate) => {
      const {referencesOk, advice} = check(draft);
      return referenceCheckResultParts(referencesOk, toolNames, advice);
    };
    const result = render(input);
    expect(result).toEqual(render(rule({ if: comparison() })));
    expect(result.guidance).toMatchObject({instructions: [], next: {step:"show_checked_draft"}});
    expect(result.text.split("\n")).toHaveLength(1);
    expect(JSON.stringify(result)).not.toMatch(/private|sensor|Always|Never|Auto|시작 설정|분기/);
  });

  it("puts compact evidence first on success and preserves error recovery on failure", () => {
    const {advice} = check(rule(...Array(8).fill(inner)));
    const passed = referenceCheckResultParts(true, toolNames, advice);
    const failed = referenceCheckResultParts(false, toolNames, advice);
    const hints = passed.guidance!.instructions!;
    expect(hints).toHaveLength(5);
    expect(hints[0]).toContain("MISPLACED_BRANCH");
    expect(passed.text.split("\n").slice(0, -1)).toEqual(hints);
    expect(passed.text.split("\n").at(-1)).toContain("참조 검사 통과");
    expect(passed.guidance?.next).toMatchObject({step:"show_checked_draft", reason: expect.stringContaining("before display")});
    expect(failed.text.split("\n")[0]).toContain("확인하지 못한 참조");
    expect(failed.guidance?.instructions?.[0]).toContain("errors");
    expect(failed.guidance?.next).toMatchObject({step:"draft_rule_json", tool:toolNames.checkRuleJsonReferences});
  });
});

describe("change and numeric operand hints", () => {
  it("keeps reference checks independent of structural hints", () => {
    const draft = rule(
      { if: { changes: { id: "a", device: sensor }, then: [command()] } },
      { if: { changes: { operand: { left: { device: sensor }, right: { integer: 10 } } }, then: [command()] } },
      { if: { greaterThan: { left: { device: sensor }, right: { number: 28 } }, then: [command()] } }
    );
    const result = check(draft);
    expect(result.referencesOk).toBe(true);
    expect(result.advice).toEqual([
      { code: "CHANGE_DEVICE", path: "$.ruleJson.actions[0].if.changes.device" },
      { code: "CHANGE_COMPARISON", path: "$.ruleJson.actions[1].if.changes.operand" },
      { code: "NUMBER_OPERAND", path: "$.ruleJson.actions[2].if.greaterThan.right.number" }
    ]);
    expect(check(rule(command({ map: { number: { integer: 2 }, changes: { string: "device" } } }))).advice).toEqual([]);
  });
});
