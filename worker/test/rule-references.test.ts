import { describe, expect, it } from "vitest";
import { buildRuleJsonReferenceCheckResponse, scanRuleJsonReferences } from "../src/rule-json-reference-check";
import {
  getRuleReference,
  RULE_REFERENCE_CATALOG,
  searchRuleReferences
} from "../src/rule-references";
import { searchQueries } from "./rule-reference-cases";

const ventilation = "indoor-outdoor-temperature-ventilation";
const lt = "humidity-less-than-with-switch-precondition";
const lte = "humidity-less-than-or-equals-with-switch-precondition";
const gt = "humidity-greater-than-with-switch-precondition";
const gte = "humidity-greater-than-or-equals-with-switch-precondition";

describe("Rule reference search", () => {
  it("links independent starts and follow-up events without changing the simple examples", () => {
    const [door, motion, independent, chain] = RULE_REFERENCE_CATALOG;
    expect(independent.id).toBe("contact-motion-independent");
    expect(chain.id).toBe("contact-entry-level-chain");
    for (const start of [door, motion]) {
      expect(start.mappingNotes[0]).toContain(independent.id);
      expect(start.example.actions).toHaveProperty("[0].if.equals");
    }
    expect(door.mappingNotes.join(" ")).toContain(chain.id);
    expect(independent.example.actions).toMatchObject([
      { if: { changes: { id: "door", equals: { right: { string: "open" } } } } },
      { if: { changes: { id: "motion", equals: { right: { string: "active" } } } } }
    ]);
    expect(chain.example.actions).toHaveProperty("[1].if.changes.operand.device.trigger", "Always");
    expect(chain.example.actions).toHaveProperty("[1].if.then[0].command.commands[0].arguments[0].device.trigger", "Never");
    expect(searchRuleReferences({ query: "motion detected while the door is open" })[0].id)
      .toBe("button-press-with-switch-precondition");
  });

  it.each(Object.entries(searchQueries))("ranks %s first across paraphrases", (id, queries) => {
    for (const query of queries) {
      const [first] = searchRuleReferences({ query, limit: 1 });
      expect.soft(first?.id, query).toBe(id);
    }
  });

  it.each(["기기 이상 감지", "아무 관련 없는 문법", "비교", "조건", "오늘 읽을 만한 소설을 추천해 줘", "how to translate a postcard"])(
    "does not recommend unrelated examples for %s", query => {
      expect(searchRuleReferences({ query })).toEqual([]);
    }
  );

  it.each([
    ["습도<=50", lte], ["습도 ≥ 55", gte], ["습도 < 40", lt], ["습도 45% 초과", gt],
    ["humidity greater than or equal to 50", gte], ["humidity less than or equal to 35", lte],
    ["humidity   AT   OR   ABOVE  75", gte], ["humidity at most 45", lte],
    ["습도가 45를 넘지 않으면", lte], ["습도 ５０％ 이상", gte],
    ["습도가 35보다 낮거나 같으면", lte], ["습도가 적어도 35", gte],
    ["습도가 35를 넘으면", gt], ["humidity 35% or less", lte]
  ])("never recommends the opposite boundary for %s", (query, id) => {
    const hits = searchRuleReferences({ query, triggerCapabilities: ["relativeHumidityMeasurement"] });
    expect(hits.map(hit => hit.id)).toEqual([id]);
  });

  it.each([
    ["기준 이하로 유지되면", "remains", "lessThanOrEquals", "switch-level-remains-less-than-or-equals"],
    ["기준 초과로 바뀌면", "changes", "greaterThan", "switch-level-changes-greater-than"],
    ["기준 미만으로 유지되면", "remains", "lessThan", "switch-level-remains-less-than"],
    ["기준 미만으로 바뀌면", "changes", "lessThan", "switch-level-changes-less-than"]
  ])("preserves the threshold and event type for %s", (query, condition, operator, id) => {
    const hits = searchRuleReferences({ query, conditions: [condition] });
    expect(hits[0]?.id).toBe(id);
    for (const hit of hits) {
      expect(hit.conditions).toEqual(expect.arrayContaining([condition, operator]));
    }
  });

  it.each([
    { filters: { constructs: ["every"], operands: ["specific"] }, id: "schedule-switch-off" },
    { filters: { query: "changes with state gate", conditions: ["changes"], operands: ["trigger"] },
      id: "switch-level-changes-less-than-with-switch-precondition" },
    { filters: { query: "humidity threshold", conditions: ["lessThan"], operands: ["trigger"] }, id: lt },
    { filters: { query: "실내외 온도 비교", conditions: ["greaterThanOrEquals", "lessThan"] }, id: ventilation },
    { filters: { query: "외출 또는 야간 모드일 때", conditions: ["or"] }, id: "location-mode-or-switch-command" },
    { filters: { query: "켜져 있지 않으면", conditions: ["not"] }, id: "button-with-not-switch-on" },
    { filters: { query: "두 센서가 모두 감지 상태일 때", conditions: ["and", "equals"] }, id: "two-motion-sensors-active-switch-on" }
  ])("accounts for all explicit filters when ranking $id", ({ filters, id }) => {
    const [first] = searchRuleReferences(filters);
    expect(first.id).toBe(id);
    for (const [field, values] of Object.entries(filters)) {
      if (!Array.isArray(values)) continue;
      for (const value of values) expect(first.matchedFields).toContain(field + ":" + value.toLowerCase());
    }
  });

  it("respects explicit comparison filters and explains partial matches", () => {
    const [hit] = searchRuleReferences({
      query: "습도 초과", conditions: ["lessThanOrEquals"], triggerCapabilities: ["relativeHumidityMeasurement"]
    });
    expect(hit.id).toBe(lte);
    expect(hit.matchReason).toContain("greaterThan");
    expect(hit.matchedFields).not.toContain("query:greaterthan");
  });

  it("resolves each comparison against only its own virtual devices", () => {
    const location = { locationId: "home", name: "Home" };
    const devices = [
      ["indoorSensor", "temperatureMeasurement"], ["outdoorSensor", "temperatureMeasurement"],
      ["fan", "switch"], ["humiditySensor", "relativeHumidityMeasurement"],
      ["targetSwitch", "switch"], ["humidifier", "switch"]
    ].map(([deviceId, capability]) => ({ deviceId, label: deviceId, capabilities: [capability] }));
    for (const id of [ventilation, lt, lte, gt, gte]) {
      const template = JSON.stringify(getRuleReference(id)!.example);
      const input = {
        locationId: location.locationId,
        ruleJson: JSON.parse(template.replace(/<(\w+)DeviceId>/g, "$1"))
      };
      const scan = scanRuleJsonReferences(input);
      expect(scan.deviceReferences).toHaveLength(id === ventilation ? 5 : 3);
      expect(buildRuleJsonReferenceCheckResponse(input, scan, { locations: [location], devices }).errors).toEqual([]);
    }
  });

  it("returns distinct catalog entries with a default page and a capped limit", () => {
    const ids = RULE_REFERENCE_CATALOG.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const page = searchRuleReferences({});
    expect(page.map(item => item.id)).toEqual(ids.slice(0, 6));
    expect(searchRuleReferences({ limit: 100 })).toHaveLength(10);
  });

  it("treats only the gate as a precondition on a threshold crossing", () => {
    const entry = getRuleReference("switch-level-changes-less-than-with-switch-precondition")!;
    expect(entry.example.actions).toMatchObject([{ if: { and: [
      { changes: { lessThan: { left: { device: { capability: "switchLevel", attribute: "level" } } } } },
      { equals: { left: { device: { capability: "switch", trigger: "Never" } } } }
    ] } }]);
    expect(entry.example.actions).not.toHaveProperty("[0].if.and[0].changes.lessThan.left.device.trigger");
  });

  it.each([
    [lt, "lessThan"], [lte, "lessThanOrEquals"], [gt, "greaterThan"], [gte, "greaterThanOrEquals"]
  ])("matches the actual operator and switch gate in %s", (id, operator) => {
    const entry = getRuleReference(id)!;
    expect(entry.conditions).toEqual(["and", operator, "equals"]);
    expect(entry.patternKind).toBe("derived");
    const target = id === lt ? "<humidifierDeviceId>" : "<targetSwitchDeviceId>";
    expect(entry.example.actions).toMatchObject([{ if: {
      and: [
        { [operator]: {
          left: { device: { devices: ["<humiditySensorDeviceId>"], capability: "relativeHumidityMeasurement",
            attribute: "humidity", trigger: "Always" } },
          right: { integer: 35 }
        } },
        { equals: {
          left: { device: { devices: [target], capability: "switch", attribute: "switch", trigger: "Never" } },
          right: { string: "off" }
        } }
      ],
      then: [{ command: { devices: [target], commands: [{ capability: "switch", command: "on" }] } }]
    } }]);
    const hits = searchRuleReferences({ conditions: [operator] });
    expect(hits.map(hit => hit.id)).toContain(id);
    expect(hits.every(hit => hit.conditions.includes(operator))).toBe(true);
  });

  it("compares outside against the same indoor sensor used for the inclusive threshold", () => {
    const entry = getRuleReference(ventilation)!;
    const temperature = (id: string) => ({
      device: { devices: [id], capability: "temperatureMeasurement", component: "main",
        attribute: "temperature", trigger: "Always" }
    });
    const fan = (command: string) => ({
      command: { devices: ["<fanDeviceId>"], commands: [{ capability: "switch", command, component: "main", arguments: [] }] }
    });
    const inside = temperature("<indoorSensorDeviceId>");
    expect(entry.example.actions).toEqual([{ if: {
      and: [
        { greaterThanOrEquals: { left: inside, right: { integer: 26 } } },
        { lessThan: { left: temperature("<outdoorSensorDeviceId>"), right: inside } }
      ],
      then: [fan("on")],
      else: [fan("off")]
    } }]);
    expect(searchRuleReferences({ conditions: ["greaterThanOrEquals", "lessThan"] })[0].id).toBe(ventilation);
  });
});
