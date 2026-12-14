import { describe, expect, it } from "vitest";
import {
  ACTION_DEVICE_RESPONSE_CHAR_BUDGET,
  buildActionDevicePage
} from "../src/action-device-pagination";
import { compactDevicesForAi, type CompactDeviceSummary } from "../src/device-output";
import { RULE_REFERENCE_CATALOG, ruleReferenceIndex, getRuleReference } from "../src/rule-references";
import type { FlowToolNames } from "../src/flow-guidance";
import type { DeviceSummary } from "../src/types";

const toolNames: FlowToolNames = {
  listLocations: "listLocations",
  listDevices: "listDevices",
  inspectCapabilityContext: "inspectCapabilityContext",
  searchRuleReferences: "searchRuleReferences",
  getRuleReference: "getRuleReference",
  checkRuleJsonReferences: "checkRuleJsonReferences"
};

describe("AI device output", () => {
  it("omits capability versions while preserving component capabilities", () => {
    const devices: DeviceSummary[] = [
      {
        deviceId: "dev-1",
        label: "거실등",
        roomName: "거실",
        capabilities: ["switch", "switchLevel"],
        components: [
          {
            componentId: "main",
            capabilities: ["switch", "switchLevel"],
            capabilityVersions: { switch: 1, switchLevel: 1 }
          }
        ]
      }
    ];

    expect(compactDevicesForAi(devices)).toEqual([
      {
        deviceId: "dev-1",
        label: "거실등",
        roomName: "거실",
        components: [
          {
            componentId: "main",
            capabilities: ["switch", "switchLevel"]
          }
        ]
      }
    ]);
  });
});

describe("GPT Actions device pagination", () => {
  it("keeps every page within the response budget and returns every device once", () => {
    const devices = Array.from({ length: 450 }, (_, index) =>
      compactDevice(449 - index)
    );
    const expectedIds = [...devices]
      .sort((left, right) => left.deviceId.localeCompare(right.deviceId))
      .map((device) => device.deviceId);
    const returnedIds: string[] = [];
    let cursor = 0;
    let pageCount = 0;

    while (true) {
      const result = buildActionDevicePage({
        devices,
        cursor,
        locationId: "loc-1",
        toolNames
      });
      const page = result.structuredContent;

      expect(JSON.stringify(result).length).toBeLessThanOrEqual(
        ACTION_DEVICE_RESPONSE_CHAR_BUDGET
      );
      expect(page.totalCount).toBe(devices.length);
      returnedIds.push(...page.devices.map((device) => device.deviceId));
      pageCount += 1;

      if (!page.hasMore) {
        expect(page.nextCursor).toBeUndefined();
        expect(page.guidance?.next?.step).toBe("confirm_rule_targets");
        break;
      }

      expect(page.guidance?.instructions?.some(x => x.startsWith("Example: "))).toBe(false);
      expect(page.nextCursor).toBeGreaterThan(cursor);
      expect(page.guidance?.next).toMatchObject({
        step: "list_devices",
        tool: "listDevices",
        arguments: {
          locationId: "loc-1",
          cursor: page.nextCursor
        }
      });
      cursor = page.nextCursor as number;
    }

    expect(pageCount).toBeGreaterThan(1);
    expect(returnedIds).toEqual(expectedIds);
  });

  it("returns an empty final page for an empty list or a cursor past the end", () => {
    for (const input of [
      { devices: [] as CompactDeviceSummary[], cursor: 0 },
      { devices: [compactDevice(0)], cursor: 99 }
    ]) {
      const result = buildActionDevicePage({
        ...input,
        toolNames
      });

      expect(result.structuredContent).toMatchObject({
        devices: [],
        hasMore: false
      });
      expect(result.structuredContent.nextCursor).toBeUndefined();
      expect(JSON.stringify(result)).not.toContain("Example: ");
    }
  });

  it("includes only public IDs and one-line summaries and drops the whole index before splitting inventory", () => {
    const page = (length: number) => buildActionDevicePage({
      devices: [{ ...compactDevice(0), label: "x".repeat(length) }], cursor: 0, toolNames
    });
    const first = page(0);
    const lines = first.structuredContent.guidance?.instructions?.filter(x => x.startsWith("Example: "));
    expect(lines).toEqual(ruleReferenceIndex);
    expect(new Set(RULE_REFERENCE_CATALOG.map(r => r.id)).size).toBe(RULE_REFERENCE_CATALOG.length);
    RULE_REFERENCE_CATALOG.forEach(({id, summary}, i) => {
      expect(lines?.[i]).toBe(`Example: ${id} — ${summary.replace(/\s+/gu, " ").trim()}`);
      expect(getRuleReference(id)?.id).toBe(id);
    });
    const room = ACTION_DEVICE_RESPONSE_CHAR_BUDGET - JSON.stringify(first).length;
    expect(JSON.stringify(page(room)).length).toBe(ACTION_DEVICE_RESPONSE_CHAR_BUDGET);
    const over = page(room + 1);
    expect(JSON.stringify(over)).not.toContain("Example: ");
    expect(over.structuredContent.hasMore).toBe(false);
    expect(over.structuredContent.devices).toHaveLength(1);
    expect(JSON.stringify(over).length).toBeLessThan(ACTION_DEVICE_RESPONSE_CHAR_BUDGET);
  });

  it("fails instead of repeating a cursor when one device exceeds the budget", () => {
    expect(() =>
      buildActionDevicePage({
        devices: [
          {
            ...compactDevice(0),
            label: "x".repeat(ACTION_DEVICE_RESPONSE_CHAR_BUDGET)
          }
        ],
        cursor: 0,
        toolNames
      })
    ).toThrow("single compact device");
  });
});

function compactDevice(index: number): CompactDeviceSummary {
  const capabilities = [
    "airConditionerMode",
    "battery",
    "colorControl",
    "colorTemperature",
    "contactSensor",
    "energyMeter",
    "healthCheck",
    "motionSensor",
    "powerMeter",
    "refresh",
    "relativeHumidityMeasurement",
    "switch",
    "switchLevel",
    "temperatureMeasurement",
    "thermostatMode"
  ];

  return {
    deviceId: `dev-${index.toString().padStart(4, "0")}`,
    label: `테스트 복합 기기 ${index}`,
    roomName: `방 ${Math.floor(index / 10)}`,
    components: [
      { componentId: "main", capabilities },
      { componentId: "sub", capabilities }
    ]
  };
}
