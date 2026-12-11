import type { RuleReader } from "./api";
import type { RuleJson } from "./draft-model";
import { AC_BRANCH_EXAMPLE, NIGHT_MODE_EXAMPLE, VALUE_CHANGE_EXAMPLE } from "./examples";
import { normalizeCapabilityContext } from "../../../worker/src/capability-context";
import type { DeviceSummary } from "../types";
import { firstRuleIconTarget } from "../../../worker/src/device-appearance";

const home = { locationId: "example-home", name: "예시 장소" };
const studio = { locationId: "example-studio", name: "예시 작업실" };
const iceMaker = {
  deviceId: "example-ice-maker",
  label: "냉장고",
  roomName: "주방",
  capabilities: ["switch"]
};
const entrySensor = {
  deviceId: "example-entry",
  label: "현관 문 센서",
  roomName: "현관",
  capabilities: ["contactSensor"]
};
const hallwayLamp = {
  deviceId: "example-hallway",
  label: "복도 조명",
  roomName: "현관",
  capabilities: ["switch"]
};

function switchCommand(deviceId: string, command: "on" | "off", component = "main"): RuleJson {
  return {
    command: {
      devices: [deviceId],
      commands: [{ component, capability: "switch", command, arguments: [] }]
    }
  };
}

const fixtures: RuleJson[] = [
  {
    id: "example-unified-controls", name: "냉장고와 에어컨 편집 예시", locationId: home.locationId,
    actions: [
      { if: {
        equals: { left: { device: { devices: [iceMaker.deviceId], component: "icemaker", capability: "switch", attribute: "switch" } },
          right: { string: "on" } },
        then: [switchCommand(iceMaker.deviceId, "off", "icemaker"),
          { command: { devices: ["example-ac"], commands: [{ component: "main", capability: "samsungce.airConditionerAudioFeedback",
            command: "setVolumeLevel", arguments: [{ string: "quiet" }] }] } },
          { sleep: { duration: { value: { integer: 24 }, unit: "Hour" } } }],
        else: [
          { command: { devices: ["example-panel"], commands: [{ component: "main", capability: "example.notice",
            command: "setMessage", arguments: [{ string: "환기 시간" }] }] } },
          { command: { devices: ["example-panel"], commands: [{ component: "main", capability: "example.notice",
            command: "configure", arguments: [{ integer: 0 }, { boolean: false }, { string: "" }] }] } }
        ]
      } },
      { every: { specific: { reference: "Midnight", offset: { value: { integer: 480 }, unit: "Minute" } },
        actions: [switchCommand(iceMaker.deviceId, "on", "icemaker")] } },
      switchCommand(hallwayLamp.deviceId, "off")
    ]
  },
  { id: "example-level", name: "밝기가 낮으면 복도 조명 밝기 설정", locationId: home.locationId, actions: [{ if: {
    lessThan: { left: { device: { devices: [hallwayLamp.deviceId], component: "main", capability: "switchLevel", attribute: "level" } },
      right: { integer: 30 } }, then: [{ command: { devices: [hallwayLamp.deviceId], commands: [
        { component: "main", capability: "switchLevel", command: "setLevel", arguments: [{ integer: 50 }] }
      ] } }] } }] },
  {
    id: "example-door-light-branches", name: "현관 문에 따라 복도 조명 켜기·끄기", locationId: home.locationId,
    actions: [{ if: {
      equals: {
        left: { device: { devices: [entrySensor.deviceId], component: "main", capability: "contactSensor", attribute: "contact" } },
        right: { string: "open" },
      },
      then: [switchCommand(hallwayLamp.deviceId, "on")],
      else: [switchCommand(hallwayLamp.deviceId, "off")],
    } }],
  },
  NIGHT_MODE_EXAMPLE, AC_BRANCH_EXAMPLE, VALUE_CHANGE_EXAMPLE,
  {
    id: "example-ice-maker-stop",
    name: "아이스메이커 자동 종료",
    locationId: home.locationId,
    status: "Enabled",
    ownerType: "Location",
    metadata: { exampleOnly: true, additionalField: { preserve: ["keep", 25] } },
    actions: [
      {
        if: {
          equals: {
            left: {
              device: {
                devices: [iceMaker.deviceId],
                component: "main",
                capability: "switch",
                attribute: "switch"
              }
            },
            right: { string: "on" }
          },
          then: [
            { sleep: { duration: { value: { integer: 25 }, unit: "Hour" }, exampleOption: { preserve: true } } },
            switchCommand(iceMaker.deviceId, "off", "icemaker"),
            { exampleExtension: { keepOriginal: true, value: [1, 2, 3] } }
          ],
          else: [switchCommand(hallwayLamp.deviceId, "off")]
        }
      }
    ]
  },
  {
    id: "example-hallway-light",
    name: "현관을 열면 복도 조명 켜기",
    locationId: home.locationId,
    status: "Disabled",
    actions: [
      {
        if: {
          equals: {
            left: {
              device: {
                devices: [entrySensor.deviceId],
                component: "main",
                capability: "contactSensor",
                attribute: "contact"
              }
            },
            right: { string: "open" }
          },
          then: [switchCommand(hallwayLamp.deviceId, "on")]
        }
      }
    ]
  },
  {
    id: "example-hallway-off",
    name: "복도 조명 끄기",
    locationId: home.locationId,
    actions: [switchCommand(hallwayLamp.deviceId, "off")]
  }
];

export const demoReader: RuleReader = {
  async context(target) {
    const arg = (name: string,schema: Record<string,unknown>, optional = false) => ({ name,schema,optional });
    const range = { type: "integer", minimum: 0, maximum: 100 };
    const mode = { type: "string", enum: ["mute","quiet","normal"] };
    const definitions: Record<string,{ name: string; commands: Record<string,unknown>; attributes?: Record<string,unknown> }> = {
      switch: { name: "전원", commands: { on: { arguments: [] },off: { arguments: [] } },
        attributes: { switch: { schema: { properties: { value: { type: "string",enum: ["on","off"] } } } } } },
      switchLevel: { name: "밝기", commands: { setLevel: { arguments: [arg("level",range),arg("rate",{type:"integer",minimum:0},true)] } },
        attributes: { level: { schema: { properties: { value: range } } } } },
      contactSensor: { name: "문 열림", commands: {}, attributes: { contact: { schema: { properties: { value: { type:"string",enum:["open","closed"] } } } } } },
      "custom.autoCleaningMode": { name: "자동 청소", commands: { start: { arguments: [arg("mode",{ type:"string",enum:["autoClean","quick"] }),arg("time",{ type:"integer",minimum:0,maximum:1440 },true)] } },
        attributes: { operatingState: { schema: { properties: { value: { type:"string",enum:["ready","cleaning","idle"] } } } } } },
      "samsungce.airConditionerAudioFeedback": { name: "안내음", commands: { setVolumeLevel: { arguments: [arg("level",mode)] } } },
      "example.notice": { name: "안내 표시", commands: {
        setMessage: { arguments: [arg("안내 문구", { type: "string", maxLength: 120 })] },
        configure: { arguments: [arg("밝기", { type: "integer", enum: [0, 1, 2] }), arg("알림", { type: "boolean" }),
          arg("문구", { type: "string" }, true)] }
      } },
      refresh: { name: "상태",commands:{ refresh:{arguments:[]} } },
      audioVolume: { name: "음량",commands:{ setVolume:{arguments:[arg("volume",range)]} } },
      audioMute: { name: "음소거",commands:{ mute:{arguments:[]},unmute:{arguments:[]} } }
    };
    const definition = definitions[target.capabilityId] ?? { name: target.capabilityId,commands:{} };
    const deviceStatus = { supportedLevels:{value:["mute","quiet","normal"]} };
    const presentation = { automation: { actions: target.capabilityId === "samsungce.airConditionerAudioFeedback" ? [{
      label: "Voice feedback", displayType:"list",list:{ command:"setVolumeLevel",supportedValues:"supportedLevels.value",alternatives:[
        {key:"mute",value:"음소거"},{key:"quiet",value:"작게"},{key:"normal",value:"보통"}
      ] }
    }] : [] } };
    return { ...target, capabilityVersion:1,definition,deviceStatus,presentation,...normalizeCapabilityContext(definition,deviceStatus,presentation) };
  },
  async locations() {
    return [home, studio];
  },
  async devices(locationId) {
    const devices: DeviceSummary[] = [iceMaker, entrySensor, { ...hallwayLamp,capabilities:["switch","switchLevel"] },
      { deviceId: "example-panel", label: "안내 패널", capabilities: ["example.notice"] },
      { deviceId: "example-ac", label: "예시 에어컨", capabilities: ["custom.autoCleaningMode", "samsungce.airConditionerAudioFeedback"] },
      { deviceId: "example-latch", label: "예시 래치", capabilities: ["switch"] },
      { deviceId: "example-soundbar", label: "예시 사운드바", capabilities: ["execute", "audioVolume", "audioMute", "refresh"] }];
    return locationId === home.locationId ? devices.map(d => ({ ...d, components: [{ componentId:"main",capabilities:d.capabilities,
      category: ({ "example-ice-maker":"Refrigerator", "example-entry":"ContactSensor", "example-hallway":"Light",
        "example-ac":"AirConditioner", "example-latch":"Switch", "example-soundbar":"NetworkAudio" } as Record<string,string>)[d.deviceId],
      capabilityVersions:Object.fromEntries(d.capabilities.map(c=>[c,1])) },
      ...(d === iceMaker ? [{ componentId: "icemaker", capabilities: ["switch"], capabilityVersions: { switch: 1 }, category: "Other" }] : [])] })) : [];
  },
  async rules(locationId) {
    return fixtures.filter((rule) => rule.locationId === locationId).map((rule) => ({
      id: String(rule.id),
      name: String(rule.name),
      locationId,
      status: typeof rule.status === "string" ? rule.status : undefined,
      iconTarget: firstRuleIconTarget(rule)
    }));
  },
  async detail(locationId, ruleId) {
    const rule = fixtures.find((rule) => rule.locationId === locationId && rule.id === ruleId);
    if (!rule) throw new Error("예시 Rule을 찾을 수 없습니다.");
    return structuredClone(rule);
  }
};
