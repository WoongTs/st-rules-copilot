import type { RuleJson } from "./rule-types.ts";

// Local scenarios use the demo device profiles. Keep browsing metadata out of the rule body.
type DemoRule = {
  id: string;
  group: "home" | "appliances";
  name: string;
  description: string[];
  actions: RuleJson[];
};

type Target = string | string[];
const ids = (target: Target) => [target].flat().map(id => "example-" + id);
const duration = (integer: number, unit: "Second" | "Minute" | "Hour") => ({ value: { integer }, unit });

function device(target: Target, capability: string, attribute: string, trigger: "Always" | "Never" = "Always", component = "main"): RuleJson {
  return { device: { devices: ids(target), component, capability, attribute, trigger } };
}

function command(target: Target, capability: string, name: string, args: RuleJson[] = [], component = "main"): RuleJson {
  return { command: { devices: ids(target), commands: [{ component, capability, command: name, arguments: args }] } };
}

function when(condition: RuleJson, then: RuleJson[], otherwise?: RuleJson[]): RuleJson {
  return { if: { ...condition, then, ...(otherwise && { else: otherwise }) } };
}

const equals = (left: RuleJson, value: string | number): RuleJson => ({
  equals: { left, right: typeof value === "number" ? { integer: value } : { string: value } },
});
const entered = (id: string, condition: RuleJson) => ({ changes: { id, ...condition } });
const held = (id: string, condition: RuleJson, span: RuleJson) => ({ remains: { id, ...condition, duration: span } });
const power = (id: string, state: "on" | "off", component = "main") =>
  equals(device(id, "switch", "switch", "Always", component), state);
const setPower = (target: Target, state: "on" | "off", component = "main") => command(target, "switch", state, [], component);
const setLevel = (id: string, integer: number) => command(id, "switchLevel", "setLevel", [{ integer }]);
const pressed = (id: string) => equals(device(id, "button", "button"), "pushed");
const mode = (value: string) => equals({ location: { attribute: "Mode", trigger: "Never" } }, value);
const temperature = (id: string) => device(id, "temperatureMeasurement", "temperature");
const rooms = ["living", "bedroom", "kitchen"];
const bedsideLights = ["bedroom-light", "reading-light", "night-light"];
const motion = (state: "active" | "inactive") =>
  ["kitchen-motion", "dining-motion"].map(id => equals(device(id, "motionSensor", "motion"), state));
const kitchenLevel = (value: number) => equals(device("kitchen-light", "switchLevel", "level", "Never"), value);
const oven = (state: string) => equals(device("oven", "ovenOperatingState", "ovenJobState"), state);
const fanMode = (value: string) => equals(device("purifier", "airConditionerFanMode", "fanMode", "Never"), value);
const setFanMode = (value: string) => command("purifier", "airConditionerFanMode", "setFanMode", [{ string: value }]);

function whileAway(minutesAfterSunset: number, actions: RuleJson[]) {
  return { every: {
    specific: { reference: "Sunset", offset: duration(minutesAfterSunset, "Minute") },
    actions: [when(mode("외출"), actions)],
  } };
}

function nightMode(integer: 0 | 1) {
  return command("soundbar", "execute", "execute", [
    { string: "/sec/networkaudio/advancedaudio" },
    { map: { "x.com.samsung.networkaudio.nightmode": { integer } } },
  ]);
}

export const demoCatalog: DemoRule[] = [
  {
    id: "vent", group: "home", name: "밖이 더 시원할 때만 환기",
    description: [
      "집 안에 남은 열기를 시원한 바깥 공기로 식히고 싶을 때 유용합니다. 실내가 26도 이상이고 바깥이 더 시원한 상태가 3분간 이어지면 환풍기를 켭니다.",
      "실내가 24도 이하이거나 실외 온도가 실내 온도 이상인 상태가 3분간 이어지면 환풍기를 끕니다.",
      "켜고 끄는 온도에 차이를 두어 환풍기가 자주 켜졌다 꺼지는 일을 줄입니다.",
    ],
    actions: [
      // Separate start and stop thresholds leave the current state alone in between.
      when(held("cooler-outside", { and: [
        { greaterThanOrEquals: { left: temperature("indoor"), right: { decimal: 26 } } },
        { lessThan: { left: temperature("outdoor"), right: temperature("indoor") } },
      ] }, duration(3, "Minute")), [setPower("fan", "on")]),
      when(held("stop-ventilation", { or: [
        { lessThanOrEquals: { left: temperature("indoor"), right: { decimal: 24 } } },
        { greaterThanOrEquals: { left: temperature("outdoor"), right: temperature("indoor") } },
      ] }, duration(3, "Minute")), [setPower("fan", "off")]),
    ],
  },
  {
    id: "cooling", group: "home", name: "창문이 열려 있으면 에어컨 끄기",
    description: [
      "잠깐 환기하려고 창문을 열었다가 닫는 걸 잊어도 에어컨이 계속 돌아가지 않도록 합니다.",
      "안방 에어컨이 켜져 있고 거실·안방·주방 창문 중 하나라도 열린 상태가 5분간 이어지면 에어컨을 끕니다.",
      "5분 안에 창문을 모두 닫으면 냉방은 계속됩니다. 이미 꺼진 에어컨은 창문을 닫아도 다시 켜지지 않습니다.",
    ],
    actions: [when(held("cooling-with-open-window", { and: [
      power("ac", "on"),
      { or: rooms.map(room => equals(device(room + "-window", "contactSensor", "contact"), "open")) },
    ] }, duration(5, "Minute")), [setPower("ac", "off")])],
  },
  {
    id: "kitchen", group: "home", name: "수동 밝기를 유지하는 주방 조명",
    description: [
      "주방이나 식탁에서 움직임이 감지되면 꺼져 있던 주방 불을 켭니다. 장소 모드가 ‘야간’이면 밝기를 10%로, 그 외에는 70%로 맞춥니다.",
      "두 곳 모두 5분간 움직임이 없으면 밝기가 10%나 70%일 때만 끕니다. 직접 10%나 70%로 맞춘 경우에도 꺼집니다.",
      "식탁에서 가만히 책을 읽을 때는 밝기를 40%로 바꿔 두면 불이 꺼지지 않습니다.",
    ],
    actions: [
      when(entered("first-motion", { or: motion("active") }), [
        when(equals(device("kitchen-light", "switch", "switch", "Never"), "off"), [
          when(mode("야간"), [setLevel("kitchen-light", 10)], [setLevel("kitchen-light", 70)]),
        ]),
      ]),
      // Brightness is the only signal available here. Manual use of a preset is indistinguishable.
      when(held("no-motion", { and: motion("inactive") }, duration(5, "Minute")), [
        when({ or: [kitchenLevel(10), kitchenLevel(70)] }, [setPower("kitchen-light", "off")]),
      ]),
    ],
  },
  {
    id: "windows", group: "home", name: "취침 전 열린 창문 표시",
    description: [
      "자기 전에 창문을 다 닫았는지 궁금할 때 안방의 취침 버튼을 누르면 거실·안방·주방 창문을 한꺼번에 확인합니다.",
      "창문이 열린 곳은 불을 켜고 닫힌 곳은 불을 꺼서, 불이 켜진 곳만 돌아보면 됩니다.",
      "창문을 닫은 뒤에는 버튼을 다시 누르면 그곳의 불도 꺼집니다.",
    ],
    actions: [when({ ...pressed("sleep-button"), sequence: { then: "Parallel" } }, rooms.map(room =>
      when(equals(device(room + "-window", "contactSensor", "contact", "Never"), "open"),
        [setPower(room + "-light", "on")], [setPower(room + "-light", "off")])
    ))],
  },
  {
    id: "bedside", group: "home", name: "침대 버튼으로 소등과 수면등 전환",
    description: [
      "안방 조명과 독서등, 수면등 중 하나라도 켜져 있다면 잠들기 전 침대 옆 버튼을 한 번 눌러 모두 끌 수 있습니다.",
      "모두 꺼져 있을 때 누르면 수면등만 10% 밝기로 켭니다. 한밤중에 잠깐 일어날 때 방 전체를 밝힐 필요가 없습니다.",
    ],
    actions: [when(pressed("bedside-button"), [
      when({ equals: {
        left: device(bedsideLights, "switch", "switch", "Never"), right: { string: "on" }, aggregation: "Any",
      } }, [setPower(bedsideLights, "off")], [setLevel("night-light", 10)]),
    ])],
  },
  {
    id: "travel", group: "home", name: "여행 중 거실·침실 조명 전환",
    description: [
      "여행 중 집이 내내 어둡지 않도록 저녁에 거실에서 안방으로 옮겨 가는 모습을 조명으로 흉내 냅니다.",
      "일몰 10분 뒤 거실 불을 켜고, 일몰 1시간 30분 뒤에는 거실 불을 끄고 안방 불을 켭니다. 일몰 2시간 30분 뒤에는 안방 불도 끕니다.",
      "귀가 후 조명이 저절로 바뀌지 않도록 매번 장소 모드가 ‘외출’일 때만 실행합니다.",
    ],
    actions: [
      whileAway(10, [setPower("living-light", "on")]),
      whileAway(90, [setPower("living-light", "off"), setPower("bedroom-light", "on")]),
      whileAway(150, [setPower("bedroom-light", "off")]),
    ],
  },
  {
    id: "hood", group: "appliances", name: "주방 후드와 조명 연동",
    description: [
      "요리를 시작할 때 주방 후드를 켜면 후드에 달린 조명도 함께 켭니다. 조리대에 불을 켜려고 버튼을 따로 누를 필요가 없습니다.",
      "후드를 끈 뒤에도 냄비를 옮길 수 있도록 10초간 더 비춰 줍니다. 그사이 후드를 다시 켜면 조명은 꺼지지 않습니다.",
    ],
    actions: [
      when(entered("hood-started", power("hood", "on")), [setPower("hood", "on", "lamp")]),
      when(held("hood-stopped", power("hood", "off"), duration(10, "Second")), [setPower("hood", "off", "lamp")]),
    ],
  },
  {
    id: "display", group: "appliances", name: "밤에는 에어컨 표시등 끄기",
    description: [
      "밤에 에어컨 온도를 바꾼 뒤 표시등이 눈에 거슬릴 때 유용합니다. 해가 진 뒤부터 다음 날 해가 뜨기 전까지 안방 에어컨 표시등이 켜지면 5초 뒤에 끕니다.",
      "설정을 눈으로 확인할 시간을 두고 표시등만 끕니다. 에어컨의 전원이나 운전 모드는 그대로 유지합니다.",
    ],
    actions: [when({ and: [
      { between: {
        value: { time: { reference: "Now" } },
        start: { time: { reference: "Sunset" } }, end: { time: { reference: "Sunrise" } },
      } },
      equals(device("ac", "samsungce.airConditionerLighting", "lighting"), "on"),
    ] }, [
      { sleep: { duration: duration(5, "Second") } },
      command("ac", "samsungce.airConditionerLighting", "off"),
    ])],
  },
  {
    id: "night", group: "appliances", name: "사운드바 야간 모드 자동 전환",
    description: [
      "밤에 TV를 볼 때는 사운드바의 야간 모드를 쓰고, 아침에는 평소처럼 소리를 듣고 싶을 때 유용합니다.",
      "매일 저녁 7시 30분에 야간 모드를 켜고 아침 8시에 해제합니다. 밤에 직접 해제하면 다음 날 저녁 7시 30분에 다시 켭니다.",
    ],
    actions: [
      { every: {
        specific: { daysOfWeek: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
          reference: "Noon", offset: duration(450, "Minute") },
        actions: [nightMode(1)],
      } },
      { every: {
        specific: { daysOfWeek: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
          reference: "Midnight", offset: duration(480, "Minute") },
        actions: [nightMode(0)],
      } },
    ],
  },
  {
    id: "ice", group: "appliances", name: "아이스메이커 자동 종료",
    description: [
      "손님맞이로 얼음을 넉넉히 만들려고 아이스메이커를 켜 뒀다가 끄는 걸 깜빡할 때가 있습니다.",
      "24시간 연속으로 켜져 있으면 냉장고 전원은 그대로 두고 아이스메이커만 끕니다. 도중에 껐다가 다시 켜면 그때부터 24시간을 새로 셉니다.",
    ],
    actions: [when(held("ice-making", power("ice-maker", "on", "icemaker"), duration(24, "Hour")),
      [setPower("ice-maker", "off", "icemaker")])],
  },
  {
    id: "dry", group: "appliances", name: "에어컨 자동 청소 후 조용한 송풍",
    description: [
      "에어컨 자동 청소가 끝날 무렵에 송풍으로 내부를 더 말립니다. 청소 중 진행률이 95%를 넘으면 모드 전환 소리가 나지 않도록 안내음을 끄고 송풍으로 바꿉니다.",
      "1시간 뒤 안내음 크기를 ‘보통’으로 맞추고, 그때도 송풍 중이면 에어컨을 끕니다. 그사이 더워서 냉방으로 바꿨다면 냉방은 계속됩니다.",
    ],
    actions: [when(entered("finishing-dry", { and: [
      equals(device("ac", "custom.autoCleaningMode", "operatingState"), "cleaning"),
      { greaterThan: { left: device("ac", "custom.autoCleaningMode", "progress"), right: { integer: 95 } } },
    ] }), [
      command("ac", "samsungce.airConditionerAudioFeedback", "setVolumeLevel", [{ string: "mute" }]),
      command("ac", "airConditionerMode", "setAirConditionerMode", [{ string: "fanOnly" }]),
      { sleep: { duration: duration(1, "Hour") } },
      command("ac", "samsungce.airConditionerAudioFeedback", "setVolumeLevel", [{ string: "normal" }]),
      when(equals(device("ac", "airConditionerMode", "airConditionerMode", "Never"), "fanOnly"),
        [setPower("ac", "off")]),
    ])],
  },
  {
    id: "purifier", group: "appliances", name: "버튼으로 공기청정기 풍량 전환",
    description: [
      "공기청정기 풍량을 바꿀 때마다 앱을 열 필요 없이 버튼 하나로 네 가지 풍량을 고를 수 있습니다.",
      "한 번 누를 때마다 무풍 → 취침 → 약풍 → 강풍 순으로 바뀌고, 강풍 다음에는 다시 무풍으로 돌아갑니다.",
      "누를 때마다 현재 풍량을 확인하므로 앱에서 약풍으로 바꿔 뒀다면 다음에 버튼을 누를 때 강풍이 됩니다.",
    ],
    actions: [when(pressed("air-button"), [
      when(fanMode("windFree"), [setFanMode("sleep")], [
        when(fanMode("sleep"), [setFanMode("low")], [
          when(fanMode("low"), [setFanMode("high")], [setFanMode("windFree")]),
        ]),
      ]),
    ])],
  },
  {
    id: "cooking", group: "appliances", name: "오븐·인덕션에 맞춰 후드 작동",
    description: [
      "인덕션을 켜거나 오븐이 예열이나 조리를 시작하면 주방 후드와 후드 조명을 함께 켭니다.",
      "인덕션이 꺼져 있고 오븐도 대기 중인 상태가 5분간 이어지면 후드와 조명을 끕니다.",
      "두 기기를 함께 쓰다 하나를 먼저 꺼도 환기는 계속됩니다. 요리를 모두 마친 뒤에도 냄새가 빠지도록 5분간 더 환기합니다.",
    ],
    actions: [
      when(entered("cooking-started", { or: [power("cooktop", "on"), oven("preheat"), oven("cooking")] }),
        [setPower("hood", "on"), setPower("hood", "on", "lamp")]),
      when(held("kitchen-idle", { and: [power("cooktop", "off"), oven("ready")] }, duration(5, "Minute")),
        [setPower("hood", "off"), setPower("hood", "off", "lamp")]),
    ],
  },
];
