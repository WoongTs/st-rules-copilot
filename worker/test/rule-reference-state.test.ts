import { describe, expect, it } from "vitest";
import { getRuleReference, searchRuleReferences } from "../src/rule-references";
import { buildRuleJsonReferenceCheckResponse, scanRuleJsonReferences } from "../src/rule-json-reference-check";

const turnsOn = "switch-changes-to-on";
const staysLow = "switch-level-remains-less-than-or-equals";
const crossesAbove = "switch-level-changes-greater-than";
const recheck = "contact-open-sleep-recheck";

describe("state transitions and elapsed time in reference searches", () => {
  it.each([
    "switch turns off", "스위치가 꺼지는 순간", "changes.operand", "switch state changes",
    "밝기가 50 이상으로 유지되면", "밝기가 50 이상으로 바뀌면", "밝기 50 초과 시 항상",
    "문이 5분간 계속 열려 있으면", "door remains open for five minutes",
    "스위치가 켜진 상태로 25시간 유지되면"
  ])("does not substitute another direction, state or duration for %s", query => {
    expect(searchRuleReferences({ query })).toEqual([]);
  });

  it("labels a switch transition without the requested wait as partial", () => {
    const [hit] = searchRuleReferences({ query: "스위치가 켜지면 5분 후 꺼줘" });
    expect(hit.id).toBe(turnsOn);
    expect(hit.matchReason).toContain("constructs:sleep");
    expect(hit.matchedFields).not.toContain("constructs:sleep");
  });

  it("identifies the missing source when only the wait and recheck structure applies", () => {
    const [hit] = searchRuleReferences({ query: "5분 후에도 켜져 있으면 꺼줘" });
    expect(hit.id).toBe(recheck);
    expect(hit.matchReason).toContain("triggerCapabilities:switch");
    expect(hit.matchedFields).not.toContain("triggerCapabilities:switch");
  });

  it("does not mix dimmer duration examples into no-motion results", () => {
    expect(searchRuleReferences({ query: "motion inactive for 5 minutes" }).map(r => r.id))
      .toEqual(["motion-inactive-remains-switch-off"]);
  });

  it("keeps nested and sibling comparisons distinct", () => {
    const gate = "switch-level-changes-less-than-with-switch-precondition";
    expect(searchRuleReferences({ conditions: ["changes"], operands: ["trigger"] })[0].id).toBe(gate);
    expect(searchRuleReferences({ query: "changes.equals" }).map(r => r.id)).toEqual([turnsOn]);
    expect(searchRuleReferences({ conditions: ["remains", "lessThanOrEquals"] })[0].id).toBe(staysLow);
    expect(searchRuleReferences({ conditions: ["changes", "greaterThan"] })[0].id).toBe(crossesAbove);
    expect(searchRuleReferences({ constructs: ["sleep"], triggerCapabilities: ["contactSensor"] })[0].id).toBe(recheck);
  });
});

describe("state reference payloads", () => {
  const level = { device: {
    devices: ["<switchLevelDeviceId>"], component: "main", capability: "switchLevel", attribute: "level"
  } };
  const target = (command: "on" | "off") => ({ command: {
    devices: ["<targetSwitchDeviceId>"],
    commands: [{ component: "main", capability: "switch", command, arguments: [] }]
  } });

  it("tests entering on, not just any change of value", () => {
    const entry = getRuleReference(turnsOn)!;
    expect(entry.conditions).toEqual(["changes", "equals"]);
    expect(entry.example.actions).toEqual([{ if: {
      changes: {
        id: "<switchOnConditionId>",
        equals: {
          left: { device: {
            devices: ["<sourceSwitchDeviceId>"], component: "main", capability: "switch", attribute: "switch"
          } },
          right: { string: "on" }
        }
      },
      then: [target("on")]
    } }]);
  });

  it("includes the boundary throughout the interval, with no sleep action", () => {
    const entry = getRuleReference(staysLow)!;
    expect(entry.conditions).toEqual(["remains", "lessThanOrEquals"]);
    expect(entry.example.actions).toEqual([{ if: {
      remains: {
        id: "<levelDurationConditionId>",
        lessThanOrEquals: { left: level, right: { integer: 30 } },
        duration: { value: { integer: 45 }, unit: "Second" }
      },
      then: [target("off")]
    } }]);
  });

  it("crosses the strict upper threshold only on entry", () => {
    const entry = getRuleReference(crossesAbove)!;
    expect(entry.conditions).toEqual(["changes", "greaterThan"]);
    expect(entry.example.actions).toEqual([{ if: {
      changes: {
        id: "<levelRiseConditionId>",
        greaterThan: { left: level, right: { integer: 50 } }
      },
      then: [target("on")]
    } }]);
  });

  it("reads the same door again after the wait, without starting another run", () => {
    const entry = getRuleReference(recheck)!;
    const open = (trigger: string) => ({
      left: { device: {
        devices: ["<contactSensorDeviceId>"], component: "main", capability: "contactSensor", attribute: "contact", trigger
      } },
      right: { string: "open" }
    });
    expect(entry.conditions).toEqual(["equals"]);
    expect(entry.constructs).toEqual(["if", "sleep", "command"]);
    expect(entry.example.actions).toEqual([{ if: {
      equals: open("Always"),
      then: [
        { sleep: { duration: { value: { integer: 5 }, unit: "Minute" } } },
        { if: { equals: open("Never"), then: [target("on")] } }
      ]
    } }]);
  });

  it.each([turnsOn, staysLow, crossesAbove, recheck])("resolves synthetic device references for %s", id => {
    const entry = getRuleReference(id)!;
    expect(entry.patternKind).toBe("derived");
    const json = JSON.stringify(entry.example)
      .replace(/<(\w+)DeviceId>/g, "$1")
      .replace(/<\w+ConditionId>/g, "00000000-0000-4000-8000-000000000001");
    expect(json).not.toMatch(/<\w+>/);
    const input = { locationId: "home", ruleJson: JSON.parse(json) };
    const scan = scanRuleJsonReferences(input);
    expect(scan.deviceReferences).toHaveLength(id === recheck ? 3 : 2);
    const devices = [
      ["sourceSwitch", "switch"], ["switchLevel", "switchLevel"],
      ["contactSensor", "contactSensor"], ["targetSwitch", "switch"]
    ].map(([deviceId, capability]) => ({ deviceId, label: deviceId, capabilities: [capability] }));
    expect(buildRuleJsonReferenceCheckResponse(input, scan, {
      devices, locations: [{ locationId: "home", name: "Home" }]
    }).errors).toEqual([]);
  });
});
it("requires uninterrupted opening and samples cooling only at the end", () => {
  expect(searchRuleReferences({ query: "창문이 5분간 계속 열려 있으면 냉방 중인지 확인" })[0].id)
    .toBe("window-remains-open-cooling");
  const {example}=getRuleReference("window-remains-open-cooling")!;
  expect(example.actions).toMatchObject([{if:{
    remains:{equals:{left:{device:{attribute:"contact",trigger:"Always"}},right:{string:"open"}},
      duration:{value:{integer:5},unit:"Minute"}},
    then:[{if:{
      equals:{left:{device:{attribute:"airConditionerMode",trigger:"Never"}},right:{string:"cool"}},
      then:[{command:{devices:["<indicatorDeviceId>"],commands:[{command:"on"}]}}]
    }}]
  }}]);
  expect(JSON.stringify(example)).not.toMatch(/"(sleep|else)":/);
});
