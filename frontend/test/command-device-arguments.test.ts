import assert from "node:assert/strict";
import { test } from "node:test";
import { commandSource, diffRule, editDraft, projectRule, type RuleJson } from "../src/editor/draft-model.ts";
import { deviceNamesFor, displayProjection } from "../src/editor/display-model.ts";
import { actionLabel, argumentPreview } from "../src/editor/editor-presentation.ts";
import { previewProjection } from "../src/mcp-app/preview-projection.ts";

const devices = [
  { deviceId: "lamp", label: "독서등", capabilities: ["switchLevel"] },
  { deviceId: "sensor", label: "거실 온습도 센서", capabilities: ["temperatureMeasurement", "relativeHumidityMeasurement"] },
  { deviceId: "source-a", label: "간접등", roomName: "침실", capabilities: ["switchLevel"] },
  { deviceId: "source-b", label: "간접등", roomName: "거실", capabilities: ["switchLevel"] }
];
const data = { devices, locationId: "home" };
const temperature = { devices: ["sensor"], component: "main", capability: "temperatureMeasurement", attribute: "temperature" };
const level = { devices: ["source-b"], component: "lamp", capability: "switchLevel", attribute: "level" };
const example = (args: RuleJson[]): RuleJson => ({
  name: "밝기 복사", actions: [
    { sleep: { duration: { value: { integer: 1 }, unit: "Minute" } } },
    { command: { devices: ["lamp"], commands: [
      { component: "main", capability: "switchLevel", command: "setLevel", arguments: args }
    ] } }
  ]
});
const web = (rule: RuleJson) => displayProjection(projectRule(rule, { deviceNames: deviceNamesFor(devices) }), rule, data);

test("web and card show the same source, disambiguate duplicate names and keep mixed arguments read-only", () => {
  const rule = example([{ type: "device", device: level }, { integer: 3 }]);
  const original = structuredClone(rule);
  for (const project of [web, previewProjection(devices), previewProjection(devices, data)]) {
    const view = project(rule);
    const command = view.cards[1].commands![0];
    assert.deepEqual(command.displayArguments, [{ value: "간접등 · 거실 · source-b · 조명 · 밝기" }, { value: "3" }]);
    assert.equal(actionLabel(view.cards[1], rule), "독서등 · 밝기 설정 간접등 · 거실 · source-b · 조명 · 밝기 3");
    assert.equal(commandSource(rule, command.path), undefined);
    const updated = editDraft(rule, view.cards[0].duration!.valuePath, 2);
    assert.deepEqual(diffRule(rule, updated).map(d => d.path), [view.cards[0].duration!.valuePath]);
    assert.deepEqual(project(updated).cards[1], view.cards[1]);
  }
  assert.deepEqual(rule, original);
});

test("direct and map readings preserve order, attribute identity and qualifiers without a status lookup", () => {
  const rule = example([
    { string: "미리보기" }, { device: temperature },
    { map: { humidity: { device: { ...temperature, capability: "relativeHumidityMeasurement", attribute: "humidity" } },
      mode: { device: { ...temperature, capability: "vendor.climate", attribute: "mode" } } } },
    { device: { ...temperature, aggregation: "Average", path: "zone", trigger: "Never" } }
  ]);
  const expected = [
    { value: '"미리보기"' }, { value: "거실 온습도 센서 · 온도" },
    { key: "humidity", value: "거실 온습도 센서 · 습도" },
    { key: "mode", value: "거실 온습도 센서 · vendor.climate.mode" },
    { value: "거실 온습도 센서 · 온도 · zone · 여러 값 처리 방식 · 평균 (선행 조건)" }
  ];
  assert.deepEqual(web(rule).cards[1].commands![0].displayArguments, expected);
  assert.deepEqual(previewProjection(devices)(rule).cards[1].commands![0].displayArguments, expected);
});

test("an unresolved source keeps its ID and cannot borrow the target label or inherited names", () => {
  const rule = example([{ device: { ...temperature, devices: ["sensor", "missing", "constructor"] } }]);
  for (const project of [web, previewProjection(devices)]) {
    assert.deepEqual(project(rule).cards[1].commands![0].displayArguments, [
      { value: "거실 온습도 센서, 기기명 미확인 (missing), 기기명 미확인 (constructor) · 온도" }
    ]);
  }
});

test("malformed, ambiguous and unsupported device values retain the raw fallback", () => {
  const args = [
    { device: { ...temperature, devices: [] } }, { device: { ...temperature, attribute: "" } },
    { type: "string", device: temperature }, { device: temperature, integer: 1 },
    { device: { ...temperature, future: true } }, { device: { ...temperature, component: 5 } }
  ];
  assert.deepEqual(argumentPreview(args), args.map((_, i) => ({ value: `설정값 ${i + 1} 확인`, raw: true })));
});
