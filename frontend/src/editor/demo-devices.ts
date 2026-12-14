import { normalizeCapabilityContext } from "../../../worker/src/capability-context.ts";
import type { DeviceSummary } from "../types";
import type { ReadContext } from "./command-context";

function component(componentId: string, category: string, capabilities: string[]) {
  return {
    componentId, category, capabilities,
    capabilityVersions: Object.fromEntries(capabilities.map(id => [id, 1])),
  };
}

function device(id: string, label: string, roomName: string, category: string, main: string[],
  extra?: ReturnType<typeof component>): DeviceSummary {
  const components = [component("main", category, main)];
  if (extra) components.push(extra);
  return {
    deviceId: "example-" + id, label, roomName, components,
    capabilities: [...new Set(components.flatMap(part => part.capabilities))],
    ...(main.includes("temperatureMeasurement") && { temperatureUnit: "°C" }),
  };
}

export const demoDevices: DeviceSummary[] = [
  device("indoor", "실내 온도계", "거실", "TempSensor", ["temperatureMeasurement"]),
  device("outdoor", "실외 온도계", "발코니", "TempSensor", ["temperatureMeasurement"]),
  device("fan", "환풍기", "거실", "Fan", ["switch"]),
  device("living-window", "거실 창문", "거실", "ContactSensor", ["contactSensor"]),
  device("bedroom-window", "안방 창문", "안방", "ContactSensor", ["contactSensor"]),
  device("kitchen-window", "주방 창문", "주방", "ContactSensor", ["contactSensor"]),
  device("kitchen-motion", "주방 센서", "주방", "MotionSensor", ["motionSensor"]),
  device("dining-motion", "식탁 센서", "주방", "MotionSensor", ["motionSensor"]),
  device("kitchen-light", "주방 조명", "주방", "Light", ["switch", "switchLevel"]),
  device("living-light", "거실 조명", "거실", "Light", ["switch", "switchLevel"]),
  device("bedroom-light", "안방 조명", "안방", "Light", ["switch", "switchLevel"]),
  device("reading-light", "독서등", "안방", "Light", ["switch", "switchLevel"]),
  device("night-light", "수면등", "안방", "Light", ["switch", "switchLevel"]),
  device("sleep-button", "취침 버튼", "안방", "Button", ["button"]),
  device("bedside-button", "침대 옆 버튼", "안방", "Button", ["button"]),
  device("air-button", "공기청정기 버튼", "거실", "Button", ["button"]),
  device("hood", "주방 후드", "주방", "KitchenHood", ["switch"], component("lamp", "Other", ["switch"])),
  device("ac", "에어컨", "안방", "AirConditioner", [
    "switch", "airConditionerMode", "samsungce.airConditionerLighting",
    "custom.autoCleaningMode", "samsungce.airConditionerAudioFeedback",
  ]),
  device("soundbar", "사운드바", "거실", "SoundBar", ["execute", "audioVolume", "audioMute", "refresh"]),
  device("ice-maker", "냉장고", "주방", "Refrigerator", [], component("icemaker", "Other", ["switch"])),
  device("purifier", "공기청정기", "거실", "AirPurifier", ["switch", "airConditionerFanMode"]),
  device("cooktop", "인덕션", "주방", "Cooktop", ["switch"]),
  device("oven", "오븐", "주방", "Oven", ["ovenOperatingState"]),
];

// Local examples exercise the same scalar editor and normalization as a connected
// device. These choices describe the sample devices only.
type Schema = Record<string, unknown>;
const options = (...values: string[]) => ({ type: "string", enum: values });
const attribute = (value: Schema, unit?: Schema) => ({ schema: { properties: unit ? { value, unit } : { value } } });
const arg = (name: string, schema: Schema, optional = false) => ({ name, schema, optional });
const command = (...args: ReturnType<typeof arg>[]) => ({ arguments: args });
const percent = { type: "integer", minimum: 0, maximum: 100 };
const acModes = options("auto", "cool", "dry", "fanOnly");
const fanModes = options("windFree", "sleep", "low", "high");
const audioLevels = options("mute", "quiet", "normal");
const definitions: Record<string, { name: string; commands: Schema; attributes?: Schema }> = {
  switch: {
    name: "전원", attributes: { switch: attribute(options("on", "off")) },
    commands: { on: command(), off: command() },
  },
  switchLevel: {
    name: "밝기", attributes: { level: attribute(percent) },
    commands: { setLevel: command(arg("level", percent), arg("rate", { type: "integer", minimum: 0 }, true)) },
  },
  temperatureMeasurement: {
    name: "온도", commands: {},
    attributes: { temperature: attribute({ type: "number", minimum: -100, maximum: 150 }, options("C")) },
  },
  contactSensor: { name: "열림 상태", commands: {}, attributes: { contact: attribute(options("open", "closed")) } },
  motionSensor: { name: "움직임", commands: {}, attributes: { motion: attribute(options("active", "inactive")) } },
  button: { name: "버튼", commands: {}, attributes: { button: attribute(options("pushed", "held", "double")) } },
  ovenOperatingState: {
    name: "오븐 상태", commands: {}, attributes: { ovenJobState: attribute(options("preheat", "cooking", "ready")) },
  },
  airConditionerMode: {
    name: "운전 모드", attributes: { airConditionerMode: attribute(acModes) },
    commands: { setAirConditionerMode: command(arg("mode", acModes)) },
  },
  airConditionerFanMode: {
    name: "풍량", attributes: { fanMode: attribute(fanModes) },
    commands: { setFanMode: command(arg("fanMode", fanModes)) },
  },
  "samsungce.airConditionerLighting": {
    name: "표시등", attributes: { lighting: attribute(options("on", "off")) },
    commands: { on: command(), off: command() },
  },
  "custom.autoCleaningMode": {
    name: "자동 청소",
    attributes: { operatingState: attribute(options("ready", "cleaning", "idle")), progress: attribute(percent) },
    commands: {
      start: command(arg("mode", options("autoClean", "quick")), arg("time", { type: "integer", minimum: 0, maximum: 1440 }, true)),
    },
  },
  "samsungce.airConditionerAudioFeedback": {
    name: "안내음", commands: { setVolumeLevel: command(arg("level", audioLevels)) },
  },
  execute: { name: "고급 동작", commands: { execute: command(arg("path", { type: "string" }), arg("payload", { type: "object" })) } },
  refresh: { name: "상태 새로고침", commands: { refresh: command() } },
  audioVolume: {
    name: "음량", attributes: { volume: attribute(percent) },
    commands: { setVolume: command(arg("volume", percent)) },
  },
  audioMute: {
    name: "음소거", attributes: { mute: attribute(options("muted", "unmuted")) },
    commands: { mute: command(), unmute: command() },
  },
};

export const demoContext: ReadContext = async target => {
  const definition = definitions[target.capabilityId];
  if (!Object.hasOwn(definitions, target.capabilityId)) throw new Error("이 항목의 설정을 확인할 수 없습니다.");
  const audio = target.capabilityId === "samsungce.airConditionerAudioFeedback";
  const deviceStatus = audio ? { supportedLevels: { value: audioLevels.enum } } : {};
  const presentation = { automation: { actions: audio ? [{
    label: "안내음 설정", displayType: "list", list: { command: "setVolumeLevel", supportedValues: "supportedLevels.value" },
  }] : [] } };
  return {
    ...target, capabilityVersion: 1, definition, deviceStatus, presentation,
    ...normalizeCapabilityContext(definition, deviceStatus, presentation),
  };
};
