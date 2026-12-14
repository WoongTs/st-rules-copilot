import { describe, expect, it } from "vitest";
import {
  getRuleReference,
  referenceFiltersFromUrl,
  RULE_REFERENCE_CATALOG,
  searchRuleReferences
} from "../src/rule-references";
import { buildRuleJsonReferenceCheckResponse, scanRuleJsonReferences } from "../src/rule-json-reference-check";

const windowId = "motion-active-and-time-window-switch-on";
const modesId = "location-mode-or-switch-command";
const negatedId = "button-with-not-switch-on";
const bothId = "two-motion-sensors-active-switch-on";

describe("logic and time in Rule reference searches", () => {
  it("ranks full filter matches first and explains partial matches", () => {
    const search = (query: string) =>
      searchRuleReferences(referenceFiltersFromUrl(`https://example.com/?${query}`));
    const hits = search("conditions=and,between");
    expect(search("conditions=and&conditions=between")).toEqual(hits);
    expect(hits[0].id).toBe(windowId);
    expect(hits[0].matchedFields).toEqual(["conditions:and", "conditions:between"]);
    expect(hits[1].score).toBeLessThan(hits[0].score);
    expect(hits[1].matchedFields).toEqual(["conditions:and"]);
    expect(hits[1].matchReason).toContain("between");
  });

  it.each(["and", "or", "not", "between"])("matches the exact %s operator in both search modes", key => {
    const byName = searchRuleReferences({ query: key });
    expect(byName).not.toHaveLength(0);
    expect(byName.map(r => r.id)).toEqual(searchRuleReferences({ conditions: [key] }).map(r => r.id));
    for (const hit of byName) expect(hit.conditions).toContain(key);
  });

  it("keeps reference IDs searchable even when they contain operator words", () => {
    for (const { id } of RULE_REFERENCE_CATALOG) {
      expect(searchRuleReferences({ query: id, limit: 1 })[0]?.id).toBe(id);
    }
  });

  it("ignores incidental conjunctions and non-time ranges", () => {
    for (const query of ["type or spelling", "the difference between apples and pears", "between 50 and 60"]) {
      expect(searchRuleReferences({ query })).toEqual([]);
    }
  });

  it("does not interpret an inclusive comparison or absence as a logical operator", () => {
    expect(searchRuleReferences({ query: "humidity at or above 42" })[0].conditions).toContain("greaterThanOrEquals");
    const absent = searchRuleReferences({ query: "presence not present" }).map(r => r.id);
    expect(absent[0]).toBe("presence-departure-lock");
    expect(absent).not.toContain(negatedId);
  });

  it("labels the mode OR as a structural match when asked for sensor alternatives", () => {
    const [hit] = searchRuleReferences({ query: "두 센서 중 하나라도 감지하면" });
    expect(hit.id).toBe(modesId);
    expect(hit.matchedFields).toContain("query:or");
    expect(hit.matchReason).toContain("operands:device");
  });
});

describe("logic and time reference payloads", () => {
  function equal(id: string, capability: string, attribute: string, value: string, trigger = "Always") {
    return { equals: {
      left: { device: { devices: [id], component: "main", capability, attribute, trigger } },
      right: { string: value }
    } };
  }

  it("checks the current time within one evening when motion is detected", () => {
    const entry = getRuleReference(windowId)!;
    expect(entry.conditions).toEqual(["and", "equals", "between"]);
    expect(entry.operands).not.toContain("specific");
    expect(entry.example.actions).toMatchObject([{ if: { and: [
      equal("<motionSensorDeviceId>", "motionSensor", "motion", "active"),
      { between: {
        value: { time: { reference: "Now" } },
        start: { time: { reference: "Midnight", offset: { value: { integer: 18 }, unit: "Hour" } } },
        end: { time: { reference: "Midnight", offset: { value: { integer: 21 }, unit: "Hour" } } }
      } }
    ] } }]);
  });

  it("compares two mode IDs for the same location", () => {
    const entry = getRuleReference(modesId)!;
    expect(entry.conditions).toEqual(["or", "equals"]);
    const mode = { location: { locationId: "<locationId>", attribute: "Mode" } };
    expect(entry.example.actions).toMatchObject([{ if: { or: [
      { equals: { left: mode, right: { string: "<awayModeId>" } } },
      { equals: { left: mode, right: { string: "<nightModeId>" } } }
    ] } }]);
  });

  it("negates only the switch gate and keeps the button as the sole trigger", () => {
    const entry = getRuleReference(negatedId)!;
    expect(entry.triggerCapabilities).toEqual(["button"]);
    expect(entry.conditions).toEqual(["and", "equals", "not"]);
    expect(entry.example.actions).toMatchObject([{ if: {
      and: [
        equal("<buttonDeviceId>", "button", "button", "pushed"),
        { not: equal("<preconditionSwitchDeviceId>", "switch", "switch", "on", "Never") }
      ],
      then: [{ command: { devices: ["<targetSwitchDeviceId>"] } }]
    } }]);
  });

  it("allows either sensor to start evaluation while requiring both to be active", () => {
    const entry = getRuleReference(bothId)!;
    expect(entry.conditions).toEqual(["and", "equals"]);
    expect(entry.example.actions).toMatchObject([{ if: { and: [
      equal("<firstMotionSensorDeviceId>", "motionSensor", "motion", "active"),
      equal("<secondMotionSensorDeviceId>", "motionSensor", "motion", "active")
    ] } }]);
  });

  it.each([
    [windowId, 2, 0], [modesId, 1, 2], [negatedId, 3, 0], [bothId, 3, 0]
  ] as const)("resolves %s using synthetic references only", (id, deviceCount, locationCount) => {
    const entry = getRuleReference(id)!;
    expect(entry.patternKind).toBe("derived");
    const bindings = {
      locationId: "home", awayModeId: "away", nightModeId: "night",
      motionSensorDeviceId: "motion", firstMotionSensorDeviceId: "one",
      secondMotionSensorDeviceId: "two", buttonDeviceId: "button",
      preconditionSwitchDeviceId: "gate", targetSwitchDeviceId: "target"
    };
    let json = JSON.stringify(entry.example);
    for (const [name, value] of Object.entries(bindings)) json = json.replaceAll(`<${name}>`, value);
    expect(json).not.toMatch(/<\w+>/);
    const input = { locationId: "home", ruleJson: JSON.parse(json) };
    const scan = scanRuleJsonReferences(input);
    expect(scan.deviceReferences).toHaveLength(deviceCount);
    expect(scan.locationReferences).toHaveLength(locationCount);
    const devices = [
      ["motion", "motionSensor"], ["one", "motionSensor"], ["two", "motionSensor"],
      ["button", "button"], ["gate", "switch"], ["target", "switch"]
    ].map(([deviceId, capability]) => ({ deviceId, label: deviceId, capabilities: [capability] }));
    expect(buildRuleJsonReferenceCheckResponse(input, scan, {
      locations: [{ locationId: "home", name: "Home" }], devices
    }).errors).toEqual([]);
    expect(input.ruleJson.actions[0].if.then).toEqual([{ command: {
      devices: ["target"], commands: [
        { component: "main", capability: "switch", command: id === modesId ? "off" : "on", arguments: [] }
      ]
    } }]);
  });
});
describe("derived nested decisions", () => {
  it("uses one light for both the state check and mutually exclusive commands", () => {
    const rule = getRuleReference("button-press-invert-light-state")!;
    expect(rule.example.actions).toMatchObject([{ if: {
      equals: { left: {device: {trigger:"Always", capability:"button"}}, right:{string:"pushed"} },
      then: [{ if: {
        equals: {left:{device:{devices:["<lightDeviceId>"],trigger:"Never"}}, right:{string:"on"}},
        then: [{command:{devices:["<lightDeviceId>"],commands:[{command:"off"}]}}],
        else: [{command:{devices:["<lightDeviceId>"],commands:[{command:"on"}]}}]
      }}]
    }}]);
  });

  it("checks low light only on the daytime branch and leaves the bright case alone", () => {
    const {example}=getRuleReference("door-open-night-else-dark")!;
    expect(example.actions).toMatchObject([{if:{
      equals:{left:{device:{trigger:"Always",capability:"contactSensor"}},right:{string:"open"}},
      then:[{if:{
        or:[{greaterThanOrEquals:{right:{time:{offset:{value:{integer:22}}}}}},
          {lessThan:{right:{time:{offset:{value:{integer:6}}}}}}],
        then:[{command:{devices:["<indirectLightDeviceId>"]}}],
        else:[{if:{
          lessThan:{left:{device:{trigger:"Never",attribute:"illuminance"}},right:{integer:50}},
          then:[{command:{devices:["<entranceLightDeviceId>"]}}]
        }}]
      }}]
    }}]);
    expect(JSON.stringify(example).match(/"else":/g)).toHaveLength(1);
    expect(JSON.stringify(example).match(/"command":"on"/g)).toHaveLength(2);
  });
});
