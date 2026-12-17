export interface RuleReference {
  id: string;
  title: string;
  summary: string;
  sourceName: string;
  sourceUrl: string;
  sourceExamplePath: string;
  patternKind: "official" | "derived";
  tags: string[];
  aliases: string[];
  constructs: string[];
  triggerCapabilities: string[];
  actionCapabilities: string[];
  conditions: string[];
  operands: string[];
  commands: string[];
  requiredContext: string[];
  mappingNotes: string[];
  example: Record<string, unknown>;
}

export interface RuleReferenceSearchFilters {
  query?: string;
  constructs?: string[];
  triggerCapabilities?: string[];
  actionCapabilities?: string[];
  conditions?: string[];
  operands?: string[];
  commands?: string[];
  tags?: string[];
  limit?: number;
}

export interface RuleReferenceSearchResult
  extends Omit<RuleReference, "example" | "mappingNotes"> {
  score: number;
  matchedFields: string[];
  matchReason: string;
}

const SMARTTHINGS_RULES_GUIDE =
  "https://developer.smartthings.com/docs/automations/rules";
const PROJECT_TEMPLATE_SOURCE =
  "Project-authored template (SmartThings Rules grammar)";

const DEFAULT_LIMIT = 6;
const MAX_LIMIT = 10;
const QUERY_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "between",
  "by",
  "for",
  "from",
  "if",
  "in",
  "is",
  "it",
  "my",
  "not",
  "of",
  "or",
  "our",
  "the",
  "then",
  "to",
  "when",
  "with"
]);

const QUERY_PHRASE_EXPANSIONS: readonly [string, readonly string[]][] = [
  ["turn on", ["on", "switch", "light"]],
  ["turn off", ["off", "switch", "light"]],
  ["turn the light red", ["color", "red", "setcolor", "hue", "saturation"]],
  ["make the light red", ["color", "red", "setcolor", "hue", "saturation"]],
  ["door opens", ["contact", "contactsensor", "open"]],
  ["window opens", ["contact", "contactsensor", "open"]],
  ["motion detected", ["motion", "motionsensor", "active"]],
  ["no motion", ["motion", "motionsensor", "inactive", "remains"]],
  ["after no motion", ["motion", "inactive", "remains", "timeout"]],
  ["at sunset", ["sunset", "time"]],
  ["sun sets", ["sunset", "time"]],
  ["scheduled time", ["schedule", "time", "daily"]],
  ["specific time", ["specific", "schedule", "time"]],
  ["at a specific time", ["specific", "schedule", "time"]],
  ["at a set time", ["specific", "schedule", "time"]],
  ["every day at", ["specific", "schedule", "time", "daily"]],
  ["for 5 minutes", ["sleep", "timer", "auto-off"]],
  ["after delay", ["sleep", "timer", "auto-off"]],
  ["wait then turn off", ["sleep", "timer", "auto-off"]],
  ["turn off after", ["sleep", "timer", "auto-off"]],
  ["stays for", ["remains", "duration"]],
  ["remains for", ["remains", "duration"]],
  ["location mode", ["location-mode", "mode"]],
  ["when i leave", ["presence", "departure", "lock"]],
  ["everyone leaves", ["presence", "departure"]],
  ["garage door", ["garage", "doorcontrol", "open"]],
  ["해 지기", ["sunset"]],
  ["켜져 있고", ["precondition"]],
  ["only if", ["precondition", "trigger", "state-gate"]],
  ["only when", ["precondition", "trigger", "state-gate"]],
  ["while switch is on", ["precondition", "trigger", "switch", "on"]],
  ["선행조건", ["precondition", "trigger"]],
  ["선행 조건", ["선행조건", "precondition", "trigger"]],
  ["모션 센서", ["motionsensor", "active"]],
  ["조건부 트리거", ["precondition", "trigger"]],
  ["분 뒤", ["sleep", "timer", "auto-off"]],
  ["분 후", ["sleep", "timer", "auto-off"]],
  ["시간 뒤", ["sleep", "timer", "auto-off"]],
  ["시간 후", ["sleep", "timer", "auto-off"]],
  ["켰다가", ["sleep", "timer", "auto-off"]],
  ["기다렸다", ["sleep", "timer", "auto-off"]],
  ["동안 유지", ["remains", "duration"]],
  ["동안 없으면", ["remains", "duration"]],
  ["계속 없으면", ["remains", "duration"]],
  ["변할 때", ["changes", "변화할 때"]],
  ["바뀔 때", ["changes", "변화할 때"]],
  ["상태가 바뀌면", ["changes", "변화할 때"]],
  ["변경될 때", ["changes", "변화할 때"]],
  ["특정 시간", ["specific", "schedule", "time"]],
  ["정해진 시간", ["specific", "schedule", "time"]],
  ["매일 같은 시간", ["specific", "schedule", "time", "daily"]]
];

const QUERY_TERM_EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  active: ["motion"],
  away: ["presence", "departure", "location-mode"],
  brightness: ["level", "switchlevel", "dimmer"],
  button: ["button", "trigger"],
  changes: ["change", "changed", "changing"],
  color: ["colorcontrol", "setcolor", "hue", "saturation"],
  colour: ["color", "colorcontrol"],
  contact: ["contactsensor", "door", "window"],
  daily: ["schedule", "time"],
  delay: ["sleep", "timer"],
  detected: ["active", "motion"],
  dimmer: ["level", "switchlevel"],
  door: ["contact", "contactsensor"],
  garage: ["doorcontrol", "open"],
  hue: ["color", "colorcontrol"],
  humidity: ["relativehumiditymeasurement", "threshold"],
  inactive: ["motion", "remains"],
  leave: ["presence", "departure"],
  leaves: ["presence", "departure"],
  level: ["switchlevel", "dimmer"],
  lights: ["light", "switch"],
  mode: ["location-mode"],
  motion: ["motionsensor"],
  occupancy: ["motion", "motionsensor"],
  precondition: ["trigger", "state-gate", "conditional-trigger"],
  red: ["color", "colorcontrol", "setcolor"],
  saturation: ["color", "colorcontrol"],
  schedule: ["time", "daily"],
  scheduled: ["schedule", "specific", "time"],
  specific: ["schedule", "time"],
  timer: ["sleep", "auto-off"],
  trigger: ["precondition"],
  window: ["contact", "contactsensor"],
  감지하면: ["motion", "active"],
  꺼줘: ["off"],
  꺼짐: ["off", "auto-off"],
  기다렸다: ["sleep", "timer", "auto-off"],
  도어락: ["lock"],
  모션: ["motion"],
  동안: ["duration"],
  바뀌면: ["changes"],
  바뀔: ["changes", "변화할"],
  밝기: ["level", "switchlevel"],
  변할: ["changes", "변화할"],
  변화할: ["changes"],
  습도: ["humidity", "relativehumiditymeasurement", "threshold"],
  색: ["color"],
  색상: ["color"],
  선행조건: ["precondition", "trigger"],
  열리면: ["open", "contact"],
  외출: ["presence", "departure", "away"],
  움직임: ["motion"],
  유지되면: ["remains"],
  유지: ["remains"],
  지속되면: ["remains"],
  일몰: ["sunset"],
  자동: ["timer", "auto-off"],
  켰다가: ["sleep", "timer", "auto-off"],
  정시: ["specific", "schedule", "time"],
  정해진: ["specific", "schedule", "time"],
  조건부: ["precondition", "trigger"],
  특정: ["specific", "schedule", "time"],
  특정시간: ["specific", "schedule", "time"],
  시간: ["specific", "schedule", "time"],
  시각: ["specific", "schedule", "time"],
  뒤: ["sleep", "timer", "auto-off"],
  후: ["sleep", "timer", "auto-off"],
  켜기: ["on"],
  켜줘: ["on"],
  컬러: ["color"]
};

const comparisonTypes = {
  lessThan: { slug: "less-than", label: "미만", english: "below", symbol: "<" },
  lessThanOrEquals: { slug: "less-than-or-equals", label: "이하", english: "at or below", symbol: "≤" },
  greaterThan: { slug: "greater-than", label: "초과", english: "greater than", symbol: ">" },
  greaterThanOrEquals: { slug: "greater-than-or-equals", label: "이상", english: "at or above", symbol: "≥" }
} as const;

type Comparison = keyof typeof comparisonTypes;

function switchAction(deviceId: string, command: "on" | "off") {
  return {
    command: {
      devices: [deviceId],
      commands: [{ component: "main", capability: "switch", command, arguments: [] }]
    }
  };
}

function humidityReference(operator: Comparison): RuleReference {
  const { slug, label, english, symbol } = comparisonTypes[operator];
  // Preserve the original humidifier example and its placeholder contract.
  const original = operator === "lessThan";
  const target = original ? "<humidifierDeviceId>" : "<targetSwitchDeviceId>";
  const threshold = 35;
  const includesBoundary = operator.endsWith("OrEquals");
  return {
    id: `humidity-${slug}-with-switch-precondition`,
    title: `Humidity ${english} threshold with switch off precondition`,
    summary: `습도가 기준 ${label}이고 대상 스위치가 꺼져 있을 때만 켭니다. 습도 ${symbol} ${threshold}%.`,
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: `Rules guide / Conditions / ${operator} + Operands / trigger`,
    patternKind: "derived",
    tags: [
      "humidity", "relativeHumidityMeasurement", "threshold", "comparison",
      "precondition", "state-gate", ...(original ? ["humidifier"] : [])
    ],
    aliases: [
      "습도", `습도가 기준 ${label}이면`, `${label}이면 항상`, `humidity ${english} threshold`,
      ...(original ? [
        "가습기", "습도가 낮으면", "습도가 35 미만이면", "humidity less than threshold",
        "turn on humidifier when humidity is low", "only if humidifier is off"
      ] : [])
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["relativeHumidityMeasurement"],
    actionCapabilities: ["switch"],
    conditions: ["and", operator, "equals"],
    operands: ["device", "integer", "string", "trigger"],
    commands: ["on"],
    requiredContext: [
      "humidity sensor deviceId", "humidity threshold",
      original ? "humidifier switch deviceId" : "target switch deviceId"
    ],
    mappingNotes: [
      `${operator}로 현재 습도가 기준 ${label}인지 보는 plain comparison 대표 예시다. 정확히 ${threshold}%일 때는 ${includesBoundary ? "참" : "거짓"}이다.`,
      "이하/이상/미만/초과 중 요청과 경계 포함 여부가 일치하는 연산자를 선택하고, 기준값과 켤 기기를 사용자 요청에 맞춘다.",
      '습도 측정값은 trigger="Always", 중복 켜기를 막는 스위치 꺼짐 조건은 trigger="Never"로 둔다.',
      "조건에 진입하는 순간만 필요하면 changes, 일정 시간 유지되어야 하면 remains를 검토한다."
    ],
    example: {
      name: original ? "Turn on humidifier when humidity is below threshold"
        : `Turn on switch when humidity is ${english} threshold`,
      actions: [{
        if: {
          and: [
            {
              [operator]: {
                left: { device: {
                  devices: ["<humiditySensorDeviceId>"], component: "main",
                  capability: "relativeHumidityMeasurement", attribute: "humidity", trigger: "Always"
                } },
                right: { integer: threshold }
              }
            },
            {
              equals: {
                left: { device: {
                  devices: [target], component: "main",
                  capability: "switch", attribute: "switch", trigger: "Never"
                } },
                right: { string: "off" }
              }
            }
          ],
          then: [switchAction(target, "on")]
        }
      }]
    }
  };
}

function ventilationReference(): RuleReference {
  const temperature = (id: string) => ({
    device: {
      devices: [id], component: "main", capability: "temperatureMeasurement",
      attribute: "temperature", trigger: "Always"
    }
  });
  const indoor = "<indoorSensorDeviceId>";
  const outdoor = "<outdoorSensorDeviceId>";
  const fan = "<fanDeviceId>";
  return {
    id: "indoor-outdoor-temperature-ventilation",
    title: "Ventilate when it is warm indoors and cooler outside",
    summary: "실내 온도가 26도 이상이고 실외가 실내보다 시원하면 환기팬을 켜고, 그 외에는 끕니다.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / and, greaterThanOrEquals, lessThan + Operands / device",
    patternKind: "derived",
    tags: ["temperature", "indoor", "outdoor", "ventilation", "fan", "device-comparison", "threshold"],
    aliases: [
      "실내외 온도 비교", "기기 간 온도 비교", "두 온도 센서", "밖이 더 시원하면", "환기", "환기팬", "환풍기",
      "indoor and outdoor temperature", "cooler outside", "compare two temperature sensors", "ventilation fan"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["temperatureMeasurement"],
    actionCapabilities: ["switch"],
    conditions: ["and", "greaterThanOrEquals", "lessThan"],
    operands: ["device", "integer", "trigger"],
    commands: ["on", "off"],
    requiredContext: [
      "indoor sensor deviceId", "outdoor sensor deviceId", "common temperature unit",
      "indoor threshold", "fan switch deviceId", "desired else action"
    ],
    mappingNotes: [
      "실내 ≥ 26 및 실외 < 실내를 검사한다. 실내가 정확히 26도면 첫 조건은 참이고, 실내외가 같으면 둘째 조건은 거짓이다.",
      "두 센서와 기준값의 온도 단위가 같은지 확인한다. 26은 예시다. 실내 센서 ID는 두 곳에서 동일하게 사용한다.",
      '두 센서 모두 시작점인 예시다. 한쪽만 시작점이면 다른 센서가 등장하는 모든 위치에서 trigger="Never"를 검토한다.',
      "else에서 팬을 끄는 동작은 예시의 선택이다. 요청이 켜기만 포함하면 끄기를 임의로 추가하지 않는다."
    ],
    example: {
      name: "Ventilate when it is cooler outside",
      actions: [{
        if: {
          and: [
            { greaterThanOrEquals: { left: temperature(indoor), right: { integer: 26 } } },
            { lessThan: { left: temperature(outdoor), right: temperature(indoor) } }
          ],
          then: [switchAction(fan, "on")],
          else: [switchAction(fan, "off")]
        }
      }]
    }
  };
}

function switchRule(name: string, condition: Record<string, unknown>, command: "on" | "off" = "on") {
  return {
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    patternKind: "derived" as const,
    constructs: ["if", "command"],
    actionCapabilities: ["switch"],
    commands: [command],
    example: {
      name,
      actions: [{ if: { ...condition, then: [switchAction("<targetSwitchDeviceId>", command)] } }]
    }
  };
}

function deviceEquals(
  id: string, capability: string, attribute: string, value: string, trigger?: "Always" | "Never"
) {
  return {
    equals: {
      left: { device: { devices: [id], component: "main", capability, attribute, ...(trigger && { trigger }) } },
      right: { string: value }
    }
  };
}

function logicReferences(): RuleReference[] {
  const motion = (id: string) => deviceEquals(id, "motionSensor", "motion", "active", "Always");
  const atHour = (hour: number) => ({
    time: { reference: "Midnight", offset: { value: { integer: hour }, unit: "Hour" } }
  });
  const modeEquals = (id: string) => ({
    equals: {
      left: { location: { locationId: "<locationId>", attribute: "Mode" } },
      right: { string: id }
    }
  });

  return [
    {
      id: "motion-active-and-time-window-switch-on",
      title: "Motion during a time window",
      summary: "오후 6시부터 9시 사이에 움직임이 감지되면 조명을 켭니다.",
      sourceExamplePath: "Rules guide / Conditions / and, equals, between + Operands / trigger",
      tags: ["motion", "time-window", "multi-condition", "light"],
      aliases: [
        "모션 감지 시간대", "특정 시간 동안 움직임 감지", "시간 범위", "시간 구간",
        "motion during a time window", "motion between two times", "time range"
      ],
      triggerCapabilities: ["motionSensor"],
      conditions: ["and", "equals", "between"],
      operands: ["device", "string", "time", "integer", "trigger"],
      requiredContext: ["motion sensor deviceId", "start time", "end time", "time zone", "target switch deviceId"],
      mappingNotes: [
        "모션 센서가 시작점이다. and 안에서 감지 상태와 현재 시각(time.reference=Now)이 between 범위에 있는지 함께 확인한다.",
        "시작·종료는 같은 날 자정부터 18시간과 21시간 뒤의 예시다. 룰의 시간대와 요청한 시각에 맞추고 자정을 넘는 범위는 별도로 검토한다.",
        "지정 시각 자체가 실행 계기라면 every.specific을 검토한다. 범위를 벗어날 때 조명을 자동으로 끄는 동작은 없다."
      ],
      ...switchRule("Light the hallway on motion during the evening", {
        and: [
          motion("<motionSensorDeviceId>"),
          { between: { value: { time: { reference: "Now" } }, start: atHour(18), end: atHour(21) } }
        ]
      })
    },
    {
      id: "location-mode-or-switch-command",
      title: "Match either of two location modes",
      summary: "장소 모드가 외출 또는 야간 중 하나이면 스위치를 끕니다.",
      sourceExamplePath: "Rules guide / Conditions / or, equals + Operands / location",
      tags: ["location-mode", "any-of", "multi-condition"],
      aliases: [
        "외출 또는 야간", "두 모드 중 하나", "하나만 맞아도", "둘 중 하나",
        "either location mode", "any of these modes", "away or night"
      ],
      triggerCapabilities: [],
      conditions: ["or", "equals"],
      operands: ["location", "string"],
      requiredContext: ["locationId", "two mode IDs from the same location", "target switch deviceId"],
      mappingNotes: [
        "or 아래 두 equals에서 같은 장소의 현재 Mode를 서로 다른 모드 ID와 비교한다.",
        "외출·야간은 예시 표시명이다. 해당 장소의 실제 모드 ID를 확인해서 각각 넣고, 모드 변경과 사람의 재실·이탈 감지를 구분한다.",
        "끄기는 예시다. 조건이 맞을 때의 명령은 요청에 맞춘다."
      ],
      ...switchRule("Turn off a switch in away or night mode", {
        or: [modeEquals("<awayModeId>"), modeEquals("<nightModeId>")]
      }, "off")
    },
    {
      id: "button-with-not-switch-on",
      title: "Button press unless another switch is on",
      summary: "버튼을 누를 때 확인용 스위치가 켜져 있지 않으면 대상 조명을 켭니다.",
      sourceExamplePath: "Rules guide / Conditions / and, not, equals + Operands / trigger",
      tags: ["button", "negation", "precondition", "state-gate"],
      aliases: [
        "켜져 있지 않으면", "켜진 상태가 아니면", "부정 조건", "조건이 거짓이면",
        "switch is not on", "negated condition", "unless the switch is on"
      ],
      triggerCapabilities: ["button"],
      conditions: ["and", "equals", "not"],
      operands: ["device", "string", "trigger"],
      requiredContext: ["button deviceId", "button event value", "precondition switch deviceId", "target switch deviceId"],
      mappingNotes: [
        "버튼의 pushed 이벤트만 trigger=Always로 둔다. 눌림 값과 컴포넌트는 버튼의 실제 기능 정의에서 확인한다.",
        "not은 확인용 스위치의 equals(on)만 감싼다. 이 선행조건은 trigger=Never이므로 스위치가 꺼지는 순간을 실행 계기로 쓰지 않는다.",
        "확인용 기기와 제어할 기기를 구분한다. 조건이 거짓일 때의 추가 동작은 없다."
      ],
      ...switchRule("Turn on the target on button press unless a switch is on", {
        and: [
          deviceEquals("<buttonDeviceId>", "button", "button", "pushed", "Always"),
          { not: deviceEquals("<preconditionSwitchDeviceId>", "switch", "switch", "on", "Never") }
        ]
      })
    },
    {
      id: "two-motion-sensors-active-switch-on",
      title: "Two motion sensors are both active",
      summary: "두 모션 센서가 모두 감지 상태이면 조명을 켭니다. 어느 쪽이 바뀌어도 조건을 다시 확인합니다.",
      sourceExamplePath: "Rules guide / Conditions / and, equals + Operands / trigger",
      tags: ["motion", "all-of", "multi-sensor", "multi-condition", "light"],
      aliases: [
        "두 센서 모두", "둘 다 만족", "동시에 만족", "양쪽 모두 감지",
        "both sensors active", "both conditions true", "all conditions met"
      ],
      triggerCapabilities: ["motionSensor"],
      conditions: ["and", "equals"],
      operands: ["device", "string", "trigger"],
      requiredContext: ["first motion sensor deviceId", "second motion sensor deviceId", "target switch deviceId"],
      mappingNotes: [
        "서로 다른 센서 ID를 넣는다. 두 equals의 현재 상태가 모두 active인지 and로 확인한다. 두 이벤트가 정확히 같은 시각에 발생할 필요는 없다.",
        "각 센서가 실행을 시작할 수 있도록 둘 다 trigger=Always로 둔다. 한쪽만 시작하고 다른 쪽은 상태만 확인하면 선행조건인 쪽을 trigger=Never로 지정한다."
      ],
      ...switchRule("Turn on a light when both areas have motion", {
        and: [motion("<firstMotionSensorDeviceId>"), motion("<secondMotionSensorDeviceId>")]
      })
    }
  ];
}

function branchReferences(): RuleReference[] {
  const common = {
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    patternKind: "derived" as const,
    constructs: ["if", "command"],
    actionCapabilities: ["switch"]
  };
  const light = "<lightDeviceId>";
  const midnight = (hour: number) => ({
    time: { reference: "Midnight", offset: { value: { integer: hour }, unit: "Hour" } }
  });
  const now = { time: { reference: "Now" } };
  return [
    {
      ...common,
      id: "button-press-invert-light-state",
      title: "Invert one light on a button press",
      summary: "버튼을 누를 때 같은 조명이 켜져 있으면 끄고 꺼져 있으면 켭니다.",
      sourceExamplePath: "Rules guide / trigger + nested if, then and else",
      tags: ["invert", "same-light"], aliases: ["같은 조명 반전", "버튼으로 토글"],
      triggerCapabilities: ["button"], conditions: ["equals"], operands: ["device", "string", "trigger"],
      commands: ["off", "on"], requiredContext: ["button deviceId", "light deviceId"],
      mappingNotes: [
        "버튼 누름만 시작 계기다. 같은 조명을 읽고 제어하므로 상태 확인에는 Never를 유지한다.",
        "조명 ID 세 곳을 함께 바꾼다. 별도 스위치의 선행조건과 구분한다."
      ],
      example: {
        name: "Button inverts the same light",
        actions: [{ if: {
          ...deviceEquals("<buttonDeviceId>", "button", "button", "pushed", "Always"),
          then: [{ if: {
            ...deviceEquals(light, "switch", "switch", "on", "Never"),
            then: [switchAction(light, "off")], else: [switchAction(light, "on")]
          } }]
        } }]
      }
    },
    {
      ...common,
      id: "door-open-night-else-dark",
      title: "Door opens at night or in low light by day",
      summary: "현관문이 열리면 밤에는 간접등을 켜고, 그 외 시간에는 어두울 때만 현관등을 켭니다.",
      sourceExamplePath: "Rules guide / nested if, else + or and time comparisons",
      tags: ["nested-else", "night-priority"], aliases: ["밤 우선 조명", "낮에는 어두울 때만"],
      triggerCapabilities: ["contactSensor"], conditions: ["equals", "or", "greaterThanOrEquals", "lessThan"],
      operands: ["device", "string", "trigger", "time", "integer"], commands: ["on"],
      requiredContext: ["contact deviceId", "night hours and time zone", "illuminance deviceId and lux threshold",
        "indirect light deviceId", "entrance light deviceId"],
      mappingNotes: [
        "문 열림만 시작한다. 밤은 장소 시간으로 22시 이상 또는 6시 미만이다. 시간대와 경계를 확인한다.",
        "밤에는 조도와 무관하게 첫 번째 조명만 켠다. 낮에만 두 번째 조건을 평가하고 50 lux 이상이면 아무 명령도 보내지 않는다."
      ],
      example: {
        name: "Night light has priority over low light",
        actions: [{ if: {
          ...deviceEquals("<doorDeviceId>", "contactSensor", "contact", "open", "Always"),
          then: [{ if: {
            or: [
              { greaterThanOrEquals: { left: now, right: midnight(22) } },
              { lessThan: { left: now, right: midnight(6) } }
            ],
            then: [switchAction("<indirectLightDeviceId>", "on")],
            else: [{ if: {
              lessThan: {
                left: { device: { devices: ["<luxDeviceId>"], component: "main",
                  capability: "illuminanceMeasurement", attribute: "illuminance", trigger: "Never" } },
                right: { integer: 50 }
              },
              then: [switchAction("<entranceLightDeviceId>", "on")]
            } }]
          } }]
        } }]
      }
    },
    {
      ...common,
      id: "window-remains-open-cooling",
      title: "Check cooling after continuous window opening",
      summary: "창문이 5분 연속 열려 있으면 그때 에어컨이 냉방 모드인 경우에만 표시등을 켭니다.",
      sourceExamplePath: "Rules guide / remains + nested state precondition",
      tags: ["continuous-open", "cooling-gate"], aliases: ["창문 연속 열림", "냉방 모드 확인"],
      triggerCapabilities: ["contactSensor"], conditions: ["remains", "equals"],
      operands: ["device", "string", "trigger", "integer"], commands: ["on"],
      requiredContext: ["window deviceId", "duration", "air conditioner deviceId and mode", "indicator deviceId"],
      mappingNotes: [
        "5분 도중 한 번이라도 닫히면 새로 열린 시점부터 센다. sleep 뒤 한 번만 재확인하는 방식과 구분한다.",
        "마지막에만 냉방 모드를 확인한다. 기기에서 airConditionerMode와 cool 값이 지원되는지 확인한다. 냉방 모드 변경만으로 시작하지 않는다."
      ],
      example: {
        name: "Window remains open while cooling mode is selected at the check",
        actions: [{ if: {
          remains: {
            id: "window-continuous-open",
            ...deviceEquals("<windowDeviceId>", "contactSensor", "contact", "open", "Always"),
            duration: { value: { integer: 5 }, unit: "Minute" }
          },
          then: [{ if: {
            ...deviceEquals("<acDeviceId>", "airConditionerMode", "airConditionerMode", "cool", "Never"),
            then: [switchAction("<indicatorDeviceId>", "on")]
          } }]
        } }]
      }
    }
  ];
}

function stateReferences(): RuleReference[] {
  const levelThreshold = (threshold: number) => ({
    left: { device: {
      devices: ["<switchLevelDeviceId>"], component: "main", capability: "switchLevel", attribute: "level"
    } },
    right: { integer: threshold }
  });
  const doorOpen = (trigger: "Always" | "Never") =>
    deviceEquals("<contactSensorDeviceId>", "contactSensor", "contact", "open", trigger);
  const target = "target switch deviceId";

  return [
    {
      id: "switch-changes-to-on",
      title: "Switch changes to on",
      summary: "시작 스위치가 켜지는 순간에만 다른 스위치를 켭니다.",
      sourceExamplePath: "Rules guide / Conditions / changes + equals",
      tags: ["switch", "changes", "edge-trigger", "switch-on-transition"],
      aliases: [
        "꺼졌다가 켜질 때", "켜짐으로 전환", "켜지는 순간", "on으로 바뀔 때",
        "switch turns on", "switch goes from off to on", "changes.equals"
      ],
      triggerCapabilities: ["switch"],
      conditions: ["changes", "equals"],
      operands: ["device", "string"],
      requiredContext: ["source switch deviceId", "changes condition id", target],
      mappingNotes: [
        "changes.equals는 switch가 on이라는 조건이 거짓에서 참이 되는 순간을 본다. 이미 켜져 있는지 확인하려면 equals만 사용한다.",
        "켜짐과 꺼짐을 모두 감지하는 changes.operand와 구분한다. 켜짐이 계속되는 동안 반복 실행하는 예시가 아니다.",
        "시작 스위치와 제어 대상은 서로 다른 기기다. changes.id는 기기 ID와 별개인 조건 식별자로 채운다."
      ],
      ...switchRule("Turn on an indicator when the source switch turns on", {
        changes: {
          id: "<switchOnConditionId>",
          ...deviceEquals("<sourceSwitchDeviceId>", "switch", "switch", "on")
        }
      })
    },
    {
      id: "switch-level-remains-less-than-or-equals",
      title: "Switch level stays at or below threshold",
      summary: "밝기가 45초 동안 계속 30% 이하이면 대상 스위치를 끕니다. 30%도 포함합니다.",
      sourceExamplePath: "Rules API / RemainsCondition, BasicCondition.lessThanOrEquals, Interval",
      tags: ["switchLevel", "level", "dimmer", "threshold", "duration"],
      aliases: [
        "밝기 이하 유지", "기준 이하로 지속", "기준을 넘지 않은 상태가 계속될 때",
        "brightness remains at or below", "level stays at most", "remains.lessThanOrEquals"
      ],
      triggerCapabilities: ["switchLevel"],
      conditions: ["remains", "lessThanOrEquals"],
      operands: ["device", "integer"],
      requiredContext: ["switchLevel deviceId", "threshold", "duration and unit", "remains condition id", target],
      mappingNotes: [
        "remains.lessThanOrEquals는 밝기가 30%인 시간도 포함한다. 30% 미만만 원하면 lessThan을 쓴다.",
        "45초 동안 비교 조건이 계속 참이어야 한다. 중간에 기준을 넘으면 유지가 끊긴다. sleep 후 한 번만 재확인하는 흐름과 구분한다.",
        "밝기 기준값과 duration의 수치·단위를 요청에 맞춘다. remains.id는 이 유지 조건의 식별자로 채운다."
      ],
      ...switchRule("Switch off after 45 seconds at or below 30 percent", {
        remains: {
          id: "<levelDurationConditionId>",
          lessThanOrEquals: levelThreshold(30),
          duration: { value: { integer: 45 }, unit: "Second" }
        }
      }, "off"),
      sourceUrl: "https://swagger.api.smartthings.com/public/st-api.yml"
    },
    {
      id: "switch-level-changes-greater-than",
      title: "Switch level crosses above threshold",
      summary: "밝기가 50% 이하에서 50% 초과로 바뀌는 순간에만 대상 스위치를 켭니다.",
      sourceExamplePath: "Rules guide / Conditions / greaterThan + changes",
      tags: ["switchLevel", "level", "dimmer", "threshold", "changes", "edge-trigger"],
      aliases: [
        "기준 위로 올라갈 때", "기준 초과로 진입", "임계값을 넘는 순간",
        "level rises above", "crosses above threshold", "changes.greaterThan"
      ],
      triggerCapabilities: ["switchLevel"],
      conditions: ["changes", "greaterThan"],
      operands: ["device", "integer"],
      requiredContext: ["switchLevel deviceId", "threshold", "changes condition id", target],
      mappingNotes: [
        "changes.greaterThan은 50에서 51로 변할 때 참이다. 49에서 50은 기준과 같아 아직 거짓이고, 51에서 52는 이미 초과 중이므로 새 진입이 아니다.",
        "기준 초과 상태에서 매번 평가하려면 greaterThan만 사용한다. 경계값까지 포함하는 이상 조건과 구분한다.",
        "기준값과 대상 명령을 요청에 맞추고 changes.id는 이 진입 조건의 식별자로 채운다."
      ],
      ...switchRule("Turn on an indicator when the level crosses above 50 percent", {
        changes: { id: "<levelRiseConditionId>", greaterThan: levelThreshold(50) }
      })
    },
    {
      id: "contact-open-sleep-recheck",
      title: "Wait after a door opens and recheck its state",
      summary: "문이 열리면 5분 기다린 뒤 같은 문이 그때 열려 있을 경우에만 표시등을 켭니다.",
      sourceName: PROJECT_TEMPLATE_SOURCE,
      sourceUrl: SMARTTHINGS_RULES_GUIDE,
      sourceExamplePath: "Rules guide / Actions / if, sleep + Operands / trigger",
      patternKind: "derived",
      tags: ["contact", "door", "window", "sleep", "recheck", "nested-if"],
      aliases: [
        "기다렸다가 다시 확인", "대기 후 재확인", "문 열림 재검사", "잠시 후에도 열려 있으면",
        "door still open after delay", "check again after waiting", "sleep then recheck"
      ],
      constructs: ["if", "sleep", "command"],
      triggerCapabilities: ["contactSensor"],
      actionCapabilities: ["switch"],
      conditions: ["equals"],
      operands: ["device", "string", "integer", "trigger"],
      commands: ["on"],
      requiredContext: ["contactSensor deviceId", "duration and unit", target],
      mappingNotes: [
        "바깥 if의 열림 감지로 시작한다. sleep의 5분은 요청에 맞춘다. 안쪽 if는 같은 센서를 trigger=Never로 다시 읽으며 새 실행을 시작하지 않는다.",
        "중간에 닫혔다 다시 열려도 확인 시점에 열려 있으면 조건은 참이다. 5분간 계속 열려 있어야 한다면 remains를 검토한다.",
        "다시 열렸을 때 이전 대기를 취소하거나 중복 실행을 막는 처리는 없다. 확인 시점에 닫혀 있으면 명령을 보내지 않는다."
      ],
      example: {
        name: "Check the same door again after five minutes",
        actions: [{ if: {
          ...doorOpen("Always"),
          then: [
            { sleep: { duration: { value: { integer: 5 }, unit: "Minute" } } },
            { if: { ...doorOpen("Never"), then: [switchAction("<targetSwitchDeviceId>", "on")] } }
          ]
        } }]
      }
    }
  ];
}

const independent = "contact-motion-independent";
const chain = "contact-entry-level-chain";
const multiStartSource = {
  sourceName: PROJECT_TEMPLATE_SOURCE, sourceUrl: SMARTTHINGS_RULES_GUIDE,
  sourceExamplePath: "Rules / Conditions / changes, device operands and commands",
  patternKind: "derived" as const, constructs: ["if", "command"]
};

function ref(id: string, capability: string, attribute: string, trigger: "Always" | "Never" = "Always") {
  return { device: { devices: [id], component: "main", capability, attribute, trigger } };
}

function send(target: string, capability: string, command: string, args?: unknown[]) {
  return { command: { devices: [target], commands: [
    { component: "main", capability, command, ...(args && { arguments: args }) }
  ] } };
}

function onEntry(id: string, device: string, capability: string, attribute: string, value: string, action: ReturnType<typeof send>) {
  return { if: {
    changes: { id, ...deviceEquals(device, capability, attribute, value, "Always") }, then: [action]
  } };
}

export const RULE_REFERENCE_CATALOG: readonly RuleReference[] = [
  {
    id: "contact-opens-switch-on",
    title: "Contact opens -> switch on",
    summary: "단일 시작 · 문/창 contactSensor가 open이면 switch 장치를 켜는 기본 if + equals + command 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / equals + Actions / command",
    patternKind: "derived",
    tags: ["contact", "door", "window", "light", "basic-trigger"],
    aliases: [
      "문 열림",
      "문이 열리면",
      "창문 열림",
      "도어 센서",
      "조명 켜기",
      "불 켜기",
      "door opens",
      "window opens",
      "contact opens",
      "when door opens turn on light",
      "turn on lights when a door opens",
      "문이 열릴 때", "문 열릴 때마다"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["contactSensor"],
    actionCapabilities: ["switch"],
    conditions: ["equals"],
    operands: ["device", "string"],
    commands: ["on"],
    requiredContext: ["contactSensor deviceId", "switch deviceId"],
    mappingNotes: [
      "한 룰에서 문 열림과 움직임에 각각 반응하면 " + independent + " 예시의 changes.equals 두 개를 사용합니다.",
      "문 열림 뒤 명령의 결과가 바뀔 때 후속 동작을 하려면 " + chain + " 예시를 확인합니다.",
      "contactSensor 상태 비교는 device operand의 capability=contactSensor, attribute=contact를 사용한다.",
      "open 상태 비교는 right.string=\"open\" 형태를 사용한다.",
      "별도 trigger 필드를 지정하지 않는 기본 equals 예시다.",
      "다른 상태를 gate로만 검사해야 하면 precondition 예시의 trigger Always/Never 패턴을 함께 검토한다.",
      "switch command는 component=main, capability=switch, command=on 형태를 사용한다."
    ],
    example: {
      name: "Open entry sensor turns on hallway lamp",
      actions: [
        {
          if: {
            equals: {
              left: {
                device: {
                  devices: ["<contactSensorDeviceId>"],
                  component: "main",
                  capability: "contactSensor",
                  attribute: "contact"
                }
              },
              right: { string: "open" }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "on",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "motion-active-switch-on",
    title: "Motion active -> switch on",
    summary: "단일 시작 · motionSensor가 active이면 switch 장치를 켜는 motion 기반 if + equals + command 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / equals + Actions / command",
    patternKind: "derived",
    tags: ["motion", "light", "occupancy", "basic-trigger"],
    aliases: [
      "모션 감지",
      "움직임 감지",
      "동작 감지",
      "사람이 지나가면",
      "조명 켜기",
      "불 켜기",
      "motion detected",
      "motion becomes active",
      "when motion is detected",
      "turn on lights when motion is active",
      "occupancy detected",
      "모션이 감지되면", "움직임이 감지되면"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["motionSensor"],
    actionCapabilities: ["switch"],
    conditions: ["equals"],
    operands: ["device", "string"],
    commands: ["on"],
    requiredContext: ["motionSensor deviceId", "switch deviceId"],
    mappingNotes: [
      "한 룰에서 문 열림과 움직임에 각각 반응하면 " + independent + " 예시의 changes.equals 두 개를 사용합니다.",
      "motionSensor 상태 비교는 capability=motionSensor, attribute=motion를 사용한다.",
      "active 상태 비교는 right.string=\"active\" 형태를 사용한다.",
      "motion active가 Rule을 시작하는 단일 조건일 때 쓰는 예시다.",
      "motion이 다른 이벤트의 gate라면 precondition 예시를 검토하거나 실행 시작 이벤트를 사용자에게 확인한다."
    ],
    example: {
      name: "Workspace motion turns on task lamp",
      actions: [
        {
          if: {
            equals: {
              left: {
                device: {
                  devices: ["<motionSensorDeviceId>"],
                  component: "main",
                  capability: "motionSensor",
                  attribute: "motion"
                }
              },
              right: { string: "active" }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "on",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    ...multiStartSource, id: independent, title: "Independent door and motion triggers in one Rule",
    summary: "한 룰에서 두 동작을 독립 실행. 문이 열리면 조명 A만, 움직임이 시작되면 조명 B만 켭니다. 각각 changes.equals를 씁니다.",
    tags: ["independent-starts", "multiple-triggers", "changes", "contact", "motion"],
    aliases: ["문 열림과 움직임", "문 열림과 움직임 감지", "문과 모션", "두 조건을 각각", "서로 독립적으로", "독립된 두 조건",
      "복수 트리거 독립 실행", "여러 시작 조건을 따로 처리", "한 룰 두 조건", "두 개의 if", "분기 두 개",
      "각각 다른 조명", "independent triggers", "separate actions"],
    triggerCapabilities: ["contactSensor", "motionSensor"], actionCapabilities: ["switch"],
    conditions: ["changes", "equals"], operands: ["device", "string"], commands: ["on"],
    requiredContext: ["contact sensor", "motion sensor", "two distinct lights"],
    mappingNotes: [
      "문이 열린 채 움직임이 시작되면 B만 켭니다. 움직임이 계속될 때 문을 열면 A만 켭니다.",
      "두 센서 모두 Always로 룰을 시작합니다. 각 if에서 고유한 changes.id와 changes.equals로 자기 조건이 참이 된 순간만 검사합니다.",
      "한 센서가 다른 동작의 선행조건이면 button-press-with-switch-precondition, 첫 명령의 결과로 이어지면 " + chain + " 예시를 확인합니다."
    ],
    example: { name: "Independent entry lights", actions: [
      onEntry("door", "<contactId>", "contactSensor", "contact", "open", send("<lightA>", "switch", "on")),
      onEntry("motion", "<motionId>", "motionSensor", "motion", "active", send("<lightB>", "switch", "on"))
    ] }
  }, {
    ...multiStartSource, id: chain, title: "Two starts in one Rule, including a change caused by the first command",
    summary: "연쇄 실행 · 첫 명령의 결과가 바뀌면 다음 동작이 시작됩니다. 문이 열리는 순간만 감지해 반복을 막습니다. changes.equals → changes.operand.",
    tags: ["changes", "multiple-triggers", "chain", "contact", "level"],
    aliases: ["연쇄 실행", "여러 시작 조건", "복수 트리거", "다른 신호로 재실행", "명령 결과", "후속 동작", "완료 신호",
      "multiple triggers", "event chain", "changes.operand", "changes.equals"],
    triggerCapabilities: ["contactSensor", "switchLevel"], actionCapabilities: ["switchLevel"],
    conditions: ["changes", "equals"], operands: ["device", "string", "integer"], commands: ["setLevel"],
    requiredContext: ["contact sensor", "two distinct dimmable lights", "requested brightness"],
    mappingNotes: [
      "문이 열리는 순간에는 changes.equals를 씁니다. 문이 열린 채 밝기가 변하면 두 번째 if만 실행합니다.",
      "문이 열릴 때 현재 값을 읽기만 하면 인자에 Never를 쓰고, 별도의 결과 이벤트가 필요할 때만 두 번째 if를 둡니다.",
      "두 if는 서로 다른 시작 신호에 반응합니다. 두 번째는 수동 밝기 변경에도 반응하며 실제 밝기 변화가 없으면 시작되지 않습니다.",
      "각 changes에 고유 id를 둡니다. 값 변화는 operand.device에 연결하고 비교식에는 left와 right를 둡니다. 명령 인자의 밝기 조회는 Never입니다.",
      "A와 B는 서로 다른 조명입니다. 독립된 센서 두 개에 각각 반응하면 " + independent + " 예시를 확인합니다."
    ],
    example: { name: "Mirror a changed light level", actions: [
      onEntry("open", "<contactId>", "contactSensor", "contact", "open",
        send("<lightA>", "switchLevel", "setLevel", [{ integer: 60 }])),
      { if: { changes: { id: "level", operand: ref("<lightA>", "switchLevel", "level") },
        then: [send("<lightB>", "switchLevel", "setLevel", [ref("<lightA>", "switchLevel", "level", "Never")])] } }
    ] }
  },
  {
    id: "motion-inactive-remains-switch-off",
    title: "Motion inactive remains -> switch off",
    summary: "motionSensor가 inactive 상태로 일정 시간 유지되면 switch를 끄는 remains 조건 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / remains + equals",
    patternKind: "derived",
    tags: ["motion", "no-motion", "timeout", "light"],
    aliases: [
      "움직임 없음",
      "모션 없음",
      "일정 시간 동안",
      "5분 동안 움직임 없으면",
      "움직임이 계속 없으면",
      "모션이 일정 시간 없으면",
      "유지되면",
      "꺼줘",
      "불 끄기",
      "자동 꺼짐",
      "no motion",
      "motion inactive",
      "motion remains inactive",
      "after no motion",
      "after no motion for 5 minutes",
      "turn off after no motion",
      "turn off lights after motion stops",
      "motion stays inactive for minutes"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["motionSensor"],
    actionCapabilities: ["switch"],
    conditions: ["remains", "equals"],
    operands: ["device", "string", "integer"],
    commands: ["off"],
    requiredContext: ["motionSensor deviceId", "switch deviceId", "duration minutes"],
    mappingNotes: [
      "remains는 일정 시간 조건이 유지될 때 true가 되는 조건으로 사용한다.",
      "motion inactive 상태가 N분 유지될 때 쓰며, inactive로 바뀌는 순간은 changes 계열 예시를 검토한다.",
      "명령 후 N분 기다렸다 다음 명령을 실행하는 흐름은 sleep action 예시를 사용한다.",
      "duration은 value + unit 구조를 사용하며 unit은 Minute, Second 등으로 표현한다.",
      "꺼짐 동작은 switch capability의 off command를 사용한다."
    ],
    example: {
      name: "Quiet hallway turns off its lamp after seven minutes",
      actions: [
        {
          if: {
            remains: {
              id: "quiet-hallway-window",
              equals: {
                left: {
                  device: {
                    devices: ["<motionSensorDeviceId>"],
                    component: "main",
                    capability: "motionSensor",
                    attribute: "motion"
                  }
                },
                right: { string: "inactive" }
              },
              duration: {
                value: { integer: 7 },
                unit: "Minute"
              }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "schedule-switch-off",
    title: "Scheduled time -> switch off",
    summary: "정해진 시간마다 switch를 끄는 every + datetime/specific + command 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Actions / every + datetime specific",
    patternKind: "derived",
    tags: ["schedule", "time", "daily", "light", "specific"],
    aliases: [
      "예약",
      "정해진 시간",
      "매일",
      "스케줄",
      "오전",
      "오후",
      "불 끄기",
      "조명 끄기",
      "schedule",
      "scheduled time",
      "daily schedule",
      "every day at a time",
      "turn off lights at 11",
      "turn off switch at a scheduled time"
    ],
    constructs: ["every", "command"],
    triggerCapabilities: [],
    actionCapabilities: ["switch"],
    conditions: [],
    operands: ["datetime", "specific", "time", "integer"],
    commands: ["off"],
    requiredContext: ["switch deviceId", "timeZoneId", "time value"],
    mappingNotes: [
      "정시 실행은 every action의 specific datetime operand로 표현한다.",
      "사용자 위치의 timeZoneId를 명시하면 시간 해석이 안정적이다.",
      "반복 요일이 필요하면 datetime.daysOfWeek를 추가한다."
    ],
    example: {
      name: "Turn off porch switch at 12:15 PM",
      actions: [
        {
          every: {
            specific: {
              reference: "Noon",
              offset: {
                value: { integer: 15 },
                unit: "Minute"
              }
            },
            actions: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "sunset-switch-on",
    title: "Sunset -> switch on",
    summary: "일몰 기준 시각에 switch를 켜는 every + datetime reference=Sunset 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Actions / every + Sunset reference",
    patternKind: "derived",
    tags: ["sunset", "sunrise", "time", "light", "specific"],
    aliases: [
      "해질 때",
      "일몰",
      "석양",
      "저녁",
      "노을",
      "불 켜기",
      "조명 켜기",
      "sunset",
      "sunrise",
      "when the sun sets",
      "at sunset",
      "turn on lights at sunset",
      "evening lights"
    ],
    constructs: ["every", "command"],
    triggerCapabilities: [],
    actionCapabilities: ["switch"],
    conditions: [],
    operands: ["datetime", "specific", "time"],
    commands: ["on"],
    requiredContext: ["switch deviceId", "locationId", "timeZoneId"],
    mappingNotes: [
      "Sunset/Sunrise 기준 실행은 datetime.reference에 Sunset 또는 Sunrise를 둔다.",
      "offset을 추가하면 일몰 전후 n분 실행 패턴으로 확장할 수 있다.",
      "이 템플릿은 Sunset reference와 offset 문법만 보여준다. 생성 단계에서 필요하면 사용자 위치 정보를 보강한다."
    ],
    example: {
      name: "Turn on porch light twenty minutes before sunset",
      actions: [
        {
          every: {
            specific: {
              reference: "Sunset",
              offset: {
                value: { integer: -20 },
                unit: "Minute"
              }
            },
            actions: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "on",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "switch-on-sleep-switch-off",
    title: "Switch on -> sleep -> switch off",
    summary: "switch를 켠 뒤 일정 시간 sleep 후 다시 끄는 command + sleep + command 순차 실행 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Actions / command + sleep",
    patternKind: "derived",
    tags: ["sleep", "timer", "auto-off", "light"],
    aliases: [
      "5분 뒤",
      "5분 후",
      "잠시 켰다가",
      "켜고 5분 뒤 꺼줘",
      "켜고 5분 후 꺼줘",
      "켜고 기다렸다 꺼줘",
      "자동으로 꺼줘",
      "타이머",
      "지연",
      "대기",
      "sleep",
      "timer",
      "auto off",
      "turn on for 5 minutes",
      "turn it on for 5 minutes",
      "turn on then wait and turn off",
      "turn off after delay",
      "wait then turn off",
      "sleep then switch off"
    ],
    constructs: ["command", "sleep"],
    triggerCapabilities: [],
    actionCapabilities: ["switch"],
    conditions: [],
    operands: ["integer"],
    commands: ["on", "off"],
    requiredContext: ["switch deviceId", "duration"],
    mappingNotes: [
      "sleep action은 조건이 아니라 이미 실행 중인 action sequence의 대기 단계다.",
      "sleep action은 duration.value와 duration.unit으로 대기 시간을 표현한다.",
      "actions 배열 순서가 순차 실행 의도를 나타낸다.",
      "상태가 N분 유지되면 실행하는 의미는 sleep이 아니라 remains 조건 예시를 사용한다.",
      "자동 꺼짐 Rule을 만들 때 command on 다음 sleep, command off 순서로 참조한다."
    ],
    example: {
      name: "Run indicator switch for three minutes",
      actions: [
        {
          command: {
            devices: ["<switchDeviceId>"],
            commands: [
              {
                component: "main",
                capability: "switch",
                command: "on",
                arguments: []
              }
            ]
          }
        },
        {
          sleep: {
            duration: {
              value: { integer: 3 },
              unit: "Minute"
            }
          }
        },
        {
          command: {
            devices: ["<switchDeviceId>"],
            commands: [
              {
                component: "main",
                capability: "switch",
                command: "off",
                arguments: []
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "location-mode-switch-command",
    title: "Location mode equals -> switch command",
    summary: "location Mode가 특정 값이면 switch command를 실행하는 location operand 패턴.",
    sourceName: "SmartThings Rules guide",
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / and + or",
    patternKind: "derived",
    tags: ["location-mode", "mode", "presence", "home-away"],
    aliases: [
      "모드",
      "외출 모드",
      "귀가 모드",
      "집 모드",
      "위치 모드",
      "장소 모드",
      "location mode",
      "home mode",
      "away mode",
      "night mode",
      "when mode is away",
      "if location mode is home"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: [],
    actionCapabilities: ["switch"],
    conditions: ["equals"],
    operands: ["location", "string"],
    commands: ["on", "off"],
    requiredContext: ["locationId", "modeId", "switch deviceId"],
    mappingNotes: [
      "location mode 비교는 left.location.attribute=Mode와 right.string=<modeId> 구조를 사용한다.",
      "이 예시는 location mode 자체를 비교하는 상태 조건이다.",
      "다른 device 이벤트가 Rule을 시작하고 location mode는 gate로만 쓰여야 하면 precondition/trigger 패턴을 검토하거나 사용자에게 확인한다.",
      "modeId는 location modes 조회 결과가 필요하므로 생성 단계에서 별도 조회/입력이 필요하다.",
      "then/else에 서로 다른 switch command를 넣는 패턴으로 확장할 수 있다."
    ],
    example: {
      name: "Control switch when location mode matches",
      actions: [
        {
          if: {
            equals: {
              left: {
                location: {
                  locationId: "<locationId>",
                  attribute: "Mode"
                }
              },
              right: { string: "<modeId>" }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  humidityReference("lessThan"),
  {
    id: "switch-level-remains-less-than",
    title: "Switch level remains below threshold",
    summary: "switchLevel 값이 기준보다 낮은 상태로 유지되면 command를 실행하는 lessThan + remains 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / remains + lessThan",
    patternKind: "derived",
    tags: ["switchLevel", "level", "dimmer", "threshold"],
    aliases: [
      "밝기",
      "레벨",
      "디머",
      "기준보다 낮은 상태가 지속되면",
      "기준 미만으로 유지되면",
      "임계값",
      "유지되면",
      "brightness",
      "dimmer level",
      "level stays below",
      "brightness remains low",
      "dimmer below threshold for seconds",
      "level remains less than threshold"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["switchLevel"],
    actionCapabilities: ["switch"],
    conditions: ["remains", "lessThan"],
    operands: ["device", "integer"],
    commands: ["off"],
    requiredContext: ["switchLevel deviceId", "threshold", "duration", "switch deviceId"],
    mappingNotes: [
      "switchLevel 값 비교는 capability=switchLevel, attribute=level을 사용한다.",
      "숫자 기준값은 right.integer 또는 right.decimal 형태로 표현한다.",
      "remains와 비교 조건을 결합해 기준 미만 상태가 일정 시간 유지되는 조건을 표현한다.",
      "현재 값이 기준을 만족하면 항상 실행하는 의미는 humidity-less-than-with-switch-precondition 같은 plain comparison 예시를 검토한다.",
      "기준 아래로 진입하는 순간만 필요하면 switch-level-changes-less-than 예시를 검토한다."
    ],
    example: {
      name: "Dimmer below 30 percent for 45 seconds turns off target switch",
      actions: [
        {
          if: {
            remains: {
              lessThan: {
                left: {
                  device: {
                    devices: ["<switchLevelDeviceId>"],
                    component: "main",
                    capability: "switchLevel",
                    attribute: "level"
                  }
                },
                right: { integer: 30 }
              },
              duration: {
                value: { integer: 45 },
                unit: "Second"
              }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "switch-level-changes-less-than",
    title: "Switch level changes below threshold",
    summary:
      "switchLevel 값이 기준 아래로 진입할 때만 command를 실행하는 changes + lessThan 패턴.",
    sourceName: "SmartThings Rules guide",
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / changes with lessThan",
    patternKind: "derived",
    tags: ["changes", "threshold", "level", "dimmer", "one-shot", "edge-trigger"],
    aliases: [
      "기준 아래로 바뀌면",
      "기준 미만으로 바뀌면",
      "기준 미만으로 내려가면",
      "한 번만 실행",
      "진입할 때",
      "변화할 때",
      "변할 때",
      "바뀔 때",
      "변경될 때",
      "changes",
      "when level drops below",
      "when brightness changes below",
      "when level becomes less than",
      "falls below threshold"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["switchLevel"],
    actionCapabilities: ["switch"],
    conditions: ["changes", "lessThan"],
    operands: ["device", "integer"],
    commands: ["off"],
    requiredContext: ["switchLevel deviceId", "threshold", "switch deviceId"],
    mappingNotes: [
      "changes는 내부 조건이 false에서 true로 바뀌는 순간에만 true가 되는 조건이다.",
      "switchLevel 값이 threshold 미만 상태로 계속 머무는 동안 반복 실행되지 않게 할 때 사용한다.",
      "이미 기준 아래인 현재 상태를 검사하려면 humidity-less-than-with-switch-precondition 같은 plain comparison을, 기준 미만 상태가 일정 시간 유지되어야 하면 remains 예시를 검토한다.",
      "changes 되는 순간에 다른 상태 gate도 필요하면 switch-level-changes-less-than-with-switch-precondition 예시를 검토한다.",
      "공식 문서는 changes로 lessThan 조건을 감싸는 형태를 제시한다."
    ],
    example: {
      name: "When switch level changes below threshold, turn off switch",
      actions: [
        {
          if: {
            changes: {
              lessThan: {
                left: {
                  device: {
                    devices: ["<switchLevelDeviceId>"],
                    component: "main",
                    capability: "switchLevel",
                    attribute: "level"
                  }
                },
                right: { integer: 50 }
              }
            },
            then: [
              {
                command: {
                  devices: ["<switchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "switch-level-changes-less-than-with-switch-precondition",
    title: "Switch level changes below threshold with switch precondition",
    summary:
      "switchLevel 값이 기준 아래로 진입하는 순간에 다른 switch 상태를 gate로 검사하는 changes + trigger precondition 패턴.",
    sourceName: "SmartThings Rules guide",
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / changes + Operands / trigger",
    patternKind: "derived",
    tags: [
      "changes",
      "threshold",
      "level",
      "dimmer",
      "one-shot",
      "edge-trigger",
      "precondition",
      "state-gate"
    ],
    aliases: [
      "기준 아래로 바뀔 때 스위치가 켜져 있으면",
      "기준 아래로 진입할 때 스위치가 켜져 있으면",
      "밝기가 기준 미만으로 내려갈 때 스위치가 켜져 있으면",
      "changes with state gate",
      "level change with state gate",
      "edge trigger with gate"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["switchLevel"],
    actionCapabilities: ["switch"],
    conditions: ["and", "changes", "lessThan", "equals"],
    operands: ["device", "integer", "string", "trigger"],
    commands: ["off"],
    requiredContext: [
      "switchLevel deviceId",
      "threshold",
      "gate switch deviceId",
      "target switch deviceId"
    ],
    mappingNotes: [
      "changes 조건은 상태 전이를 잡는 실행 시작 조건이다.",
      "changes 안의 device operand에는 trigger=\"Never\"를 붙이지 않는다.",
      "gate 역할의 상태 조건에만 trigger=\"Never\"를 둔다."
    ],
    example: {
      name: "When level changes with a switch gate, turn off target switch",
      actions: [
        {
          if: {
            and: [
              {
                changes: {
                  lessThan: {
                    left: {
                      device: {
                        devices: ["<switchLevelDeviceId>"],
                        component: "main",
                        capability: "switchLevel",
                        attribute: "level"
                      }
                    },
                    right: { integer: 50 }
                  }
                }
              },
              {
                equals: {
                  left: {
                    device: {
                      devices: ["<gateSwitchDeviceId>"],
                      component: "main",
                      capability: "switch",
                      attribute: "switch",
                      trigger: "Never"
                    }
                  },
                  right: { string: "on" }
                }
              }
            ],
            then: [
              {
                command: {
                  devices: ["<targetSwitchDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "switch",
                      command: "off",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "presence-departure-lock",
    title: "Presence departure -> lock command",
    summary: "presenceSensor 상태가 not present이면 lock command를 실행하는 presence + lock 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / equals + lock command",
    patternKind: "derived",
    tags: ["presence", "departure", "lock", "door-lock"],
    aliases: [
      "외출",
      "떠나면",
      "나가면",
      "부재",
      "문 잠금",
      "잠가줘",
      "도어락",
      "when I leave",
      "when everyone leaves",
      "presence not present",
      "departure",
      "lock when away",
      "lock door when I leave"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["presenceSensor"],
    actionCapabilities: ["lock"],
    conditions: ["equals"],
    operands: ["device", "string"],
    commands: ["lock"],
    requiredContext: ["presenceSensor deviceId", "lock deviceId"],
    mappingNotes: [
      "presenceSensor는 attribute=presence 값을 present/not present와 비교하는 상태 조건으로 쓴다.",
      "이 예시는 presence == not present 기반의 departure 패턴이다.",
      "presence를 다른 이벤트의 gate로만 써야 하면 precondition 예시를 검토한다.",
      "lock action은 capability=lock, command=lock 구조를 참조한다.",
    ],
    example: {
      name: "Lock entry when household presence is away",
      actions: [
        {
          if: {
            equals: {
              left: {
                device: {
                  devices: ["<presenceSensorDeviceId>"],
                  component: "main",
                  capability: "presenceSensor",
                  attribute: "presence"
                }
              },
              right: { string: "not present" }
            },
            then: [
              {
                command: {
                  devices: ["<lockDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "lock",
                      command: "lock",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "button-press-with-switch-precondition",
    title: "Button pressed with switch precondition",
    summary:
      "button 이벤트만 Rule을 트리거하고 switch 상태는 선행조건으로만 검사하는 trigger Always/Never 패턴.",
    sourceName: "SmartThings Rules guide",
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Operands / trigger",
    patternKind: "derived",
    tags: [
      "precondition",
      "trigger",
      "button",
      "switch",
      "state-gate",
      "conditional-trigger"
    ],
    aliases: [
      "선행조건",
      "조건부 트리거",
      "버튼이 눌릴 때만",
      "스위치가 켜져 있을 때",
      "상태를 조건으로",
      "precondition",
      "button pressed while switch is on",
      "button pressed only if switch is on",
      "when button is pushed and switch is on",
      "only when switch is on",
      "while switch is on",
      "state gate",
      "condition gate"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["button"],
    actionCapabilities: ["switch"],
    conditions: ["equals"],
    operands: ["device", "string", "trigger"],
    commands: ["on", "off"],
    requiredContext: [
      "button deviceId",
      "precondition switch deviceId",
      "target switch deviceId"
    ],
    mappingNotes: [
      "A 상태일 때 B 이벤트가 발생하면 쓰는 precondition 패턴이다.",
      "trigger=\"Always\"인 button 조건만 Rule 실행을 시작하도록 지정한다.",
      "trigger=\"Never\"인 switch 조건은 Rule을 시작하지 않고 선행조건 검사로만 사용한다.",
      "\"A와 B가 모두 참이면\"처럼 실행 시작 이벤트가 명확하지 않으면 바로 이 예시를 쓰지 말고 사용자에게 어떤 이벤트가 Rule을 시작해야 하는지 확인한다.",
      "SmartThings 앱의 선행조건은 공식 Rules 문서의 trigger/precondition operand 설명에 대응한다."
    ],
    example: {
      name: "When button is pushed and switch is on, control target switch",
      actions: [
        {
          if: {
            equals: {
              left: { string: "pushed" },
              right: {
                device: {
                  devices: ["<buttonDeviceId>"],
                  component: "main",
                  capability: "button",
                  attribute: "button",
                  trigger: "Always"
                }
              }
            },
            then: [
              {
                if: {
                  equals: {
                    left: {
                      device: {
                        devices: ["<preconditionSwitchDeviceId>"],
                        component: "main",
                        capability: "switch",
                        attribute: "switch",
                        trigger: "Never"
                      }
                    },
                    right: { string: "on" }
                  },
                  then: [
                    {
                      command: {
                        devices: ["<targetSwitchDeviceId>"],
                        commands: [
                          {
                            component: "main",
                            capability: "switch",
                            command: "on",
                            arguments: []
                          }
                        ]
                      }
                    }
                  ],
                  else: [
                    {
                      command: {
                        devices: ["<targetSwitchDeviceId>"],
                        commands: [
                          {
                            component: "main",
                            capability: "switch",
                            command: "off",
                            arguments: []
                          }
                        ]
                      }
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "switch-opens-garage",
    title: "Switch command -> garage door command",
    summary: "switch 상태 변화에 따라 doorControl command를 실행하는 command 참조 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Conditions / equals + doorControl command",
    patternKind: "derived",
    tags: ["garage", "switch", "door", "command"],
    aliases: [
      "차고",
      "차고문",
      "garage",
      "스위치를 켜면",
      "문 열기",
      "열어줘",
      "garage door",
      "open garage",
      "open garage when switch turns on",
      "switch controls garage door",
      "garage door opens"
    ],
    constructs: ["if", "command"],
    triggerCapabilities: ["switch"],
    actionCapabilities: ["doorControl"],
    conditions: ["equals"],
    operands: ["device", "string"],
    commands: ["open", "close"],
    requiredContext: ["switch deviceId", "doorControl deviceId"],
    mappingNotes: [
      "switch 상태 비교는 capability=switch, attribute=switch 값을 on/off와 비교한다.",
      "별도 trigger 필드를 지정하지 않는 기본 equals 예시다.",
      "switch 상태를 다른 이벤트의 gate로만 써야 하면 precondition 예시를 검토한다.",
      "이 프로젝트 템플릿은 Door Control capability 기준으로 doorControl command를 사용한다."
    ],
    example: {
      name: "Wall switch opens garage door",
      actions: [
        {
          if: {
            equals: {
              left: {
                device: {
                  devices: ["<switchDeviceId>"],
                  component: "main",
                  capability: "switch",
                  attribute: "switch"
                }
              },
              right: { string: "on" }
            },
            then: [
              {
                command: {
                  devices: ["<garageDoorDeviceId>"],
                  commands: [
                    {
                      component: "main",
                      capability: "doorControl",
                      command: "open",
                      arguments: []
                    }
                  ]
                }
              }
            ]
          }
        }
      ]
    }
  },
  {
    id: "color-control-set-color",
    title: "Set color command",
    summary: "colorControl capability의 setColor command와 argument 구조를 참조하는 색상 제어 패턴.",
    sourceName: PROJECT_TEMPLATE_SOURCE,
    sourceUrl: SMARTTHINGS_RULES_GUIDE,
    sourceExamplePath: "Rules guide / Actions / command arguments",
    patternKind: "derived",
    tags: ["color", "colorControl", "light", "arguments"],
    aliases: [
      "색상",
      "컬러",
      "색 바꾸기",
      "전구 색",
      "조명 색",
      "hue",
      "saturation",
      "set light color",
      "change bulb color",
      "make the light red",
      "turn the light red",
      "set hue and saturation",
      "color command arguments"
    ],
    constructs: ["command"],
    triggerCapabilities: [],
    actionCapabilities: ["colorControl", "switch"],
    conditions: [],
    operands: ["map", "integer", "string"],
    commands: ["setColor"],
    requiredContext: ["colorControl deviceId", "color argument"],
    mappingNotes: [
      "setColor command는 capability=colorControl, command=setColor를 사용한다.",
      "색상 argument는 capability 정의에 맞는 map operand로 구성한다.",
      "색상 명령 전후에 switch on command를 함께 둘 수 있다."
    ],
    example: {
      name: "Set reading lamp to a cool accent color",
      actions: [
        {
          command: {
            devices: ["<colorLightDeviceId>"],
            commands: [
              {
                component: "main",
                capability: "colorControl",
                command: "setColor",
                arguments: [
                  {
                    map: {
                      hue: { integer: 65 },
                      saturation: { integer: 80 }
                    }
                  }
                ]
              }
            ]
          }
        }
      ]
    }
  },
  ventilationReference(),
  humidityReference("lessThanOrEquals"),
  humidityReference("greaterThan"),
  humidityReference("greaterThanOrEquals"),
  ...logicReferences(),
  ...stateReferences(),
  ...branchReferences(),
  {
    ...multiStartSource, id: "two-sensor-value-changes", title: "Either sensor changes value",
    summary: "두 조도 센서 중 어느 쪽 값이든 바뀌면 표시등을 켭니다. or로 두 changes.operand를 연결합니다.",
    tags: ["changes", "value-change", "or", "sensor"], aliases: ["속성값 변화", "둘 중 하나가 변하면", "changes.operand", "either sensor changes"],
    triggerCapabilities: ["illuminanceMeasurement"], actionCapabilities: ["switch"],
    conditions: ["or", "changes"], operands: ["device"], commands: ["on"],
    requiredContext: ["two illuminance sensors", "indicator switch"],
    mappingNotes: [
      "두 센서 모두 시작 신호이므로 각각 Always를 둡니다. 현재 값만 필요한 센서는 시작 조건에 추가하지 말고 Never로 읽습니다.",
      "변화 방향을 가리지 않을 때 changes.operand.device를 사용합니다. 특정 값으로 바뀌는 시점에는 changes.equals를 사용합니다."
    ],
    example: { name: "Indicate either sensor change", actions: [{ if: {
      or: ["a", "b"].map(id => ({ changes: { id, operand: ref("<sensor-" + id + ">", "illuminanceMeasurement", "illuminance") } })),
      then: [send("<indicator>", "switch", "on")]
    } }] }
  }
];

// Index only positive metadata. Notes often describe when to use a different
// example and would make an unrelated rule match the same search.
const searchIndex = RULE_REFERENCE_CATALOG.map(reference => {
  const labels = [
    reference.id, reference.title, ...reference.tags, ...reference.aliases,
    ...reference.constructs, ...reference.triggerCapabilities, ...reference.actionCapabilities,
    ...reference.conditions, ...reference.operands, ...reference.commands
  ].map(normalize);
  return { reference, labels: new Set(labels), tokens: new Set(labels.flatMap(splitQueryTerms)) };
});

// Compact public catalog only. No user inventory or example bodies in guidance.
export const ruleReferenceIndex = RULE_REFERENCE_CATALOG.map(
  ({ id, summary }) => `Example: ${id} — ${summary.replace(/\s+/gu, " ").trim()}`
);

export function searchRuleReferences(
  filters: RuleReferenceSearchFilters = {}
): RuleReferenceSearchResult[] {
  const normalized = normalizeFilters(filters);
  const hasFilters = hasActiveFilters(normalized);

  return searchIndex.map((entry, index) => ({
    reference: entry.reference,
    index,
    score: scoreReference(entry, normalized)
  }))
    .filter(({ score }) => !hasFilters || score.value > 0)
    .sort((left, right) => {
      if (right.score.value !== left.score.value) {
        return right.score.value - left.score.value;
      }
      // Index placement helps discovery. Keep single-start examples first for
      // equally good filter matches when no narrative requested multiple starts.
      if (hasFilters && !normalized.query) {
        const extraStart = Number(left.reference.tags.includes("multiple-triggers")) -
          Number(right.reference.tags.includes("multiple-triggers"));
        if (extraStart) return extraStart;
      }
      return left.index - right.index;
    })
    .slice(0, normalized.limit)
    .map(({ reference, score }) => toSearchResult(reference, score, hasFilters));
}

export function getRuleReference(referenceId: string): RuleReference | undefined {
  const normalizedId = normalize(referenceId);
  return RULE_REFERENCE_CATALOG.find((reference) => normalize(reference.id) === normalizedId);
}

export function referenceFiltersFromUrl(url: string): RuleReferenceSearchFilters {
  const params = new URL(url).searchParams;
  return {
    query: textParam(params, "query") ?? textParam(params, "q"),
    constructs: listParam(params, "constructs"),
    triggerCapabilities: listParam(params, "triggerCapabilities"),
    actionCapabilities: listParam(params, "actionCapabilities"),
    conditions: listParam(params, "conditions"),
    operands: listParam(params, "operands"),
    commands: listParam(params, "commands"),
    tags: listParam(params, "tags"),
    limit: numberParam(params, "limit")
  };
}

type SearchPattern = {
  field: "conditions" | "operands" | "tags";
  value: string;
};

// A clock inside a range is an operand, not an every.specific schedule.
// Keep this separate from "and" in prose, "not present" and "at or below".
function searchPattern(text: string): SearchPattern | undefined {
  const operator = /^(and|or|not|between)(?:\s*조건)?$/u.exec(text);
  if (operator) return { field: "conditions", value: operator[1] };

  const timeWindow =
    /시간대|시간\s*(?:범위|구간)|\btime (?:range|window)\b/u.test(text) ||
    (/\bbetween\b/u.test(text) && looksLikeSpecificTimeQuery(text)) ||
    /\d{1,2}\s*[~–-]\s*\d{1,2}\s*시(?!간)/u.test(text) ||
    /\d{1,2}\s*(?:시(?!간)|:\d{2}|am|pm)(?:\s*\d{1,2}분)?\s*(?:부터|에서|[~–-]|와|과)/u.test(text) ||
    /(?:시(?!간)|:\d{2})\s*(?:사이|까지)|\bfrom \d{1,2}(?::\d{2})?\s*(?:am|pm)? to \d/u.test(text);
  if (timeWindow) return { field: "conditions", value: "between" };

  const negativeState =
    /부정 조건|(?:켜져|켜진|켜짐|\bon\b)[^,.\n]{0,12}(?:않|아니|아닐)|\b(?:not on|unless|negated condition|not[. ]equals)\b/u.test(text);
  if (negativeState) return { field: "conditions", value: "not" };

  const mode = /모드|\bmodes?\b/u.test(text);
  const alternatives = /또는|혹은|중\s*하나|하나라도|\b(?:either|or|any of)\b/u.test(text);
  const logicContext = mode || /조건|만족|센서|모션|움직임|감지|외출|야간|\b(?:conditions?|sensors?|motion|away|night)\b/u.test(text);
  const symbolic = /^[a-z]\s+(or|and|또는|혹은)\s+[a-z](?:$|[가-힣])/u.exec(text);
  if ((alternatives && (logicContext || symbolic)) ||
      (mode && /이나|모드나|이거나/u.test(text))) {
    return { field: "conditions", value: "or" };
  }
  if (mode && /집\s*모드|외출|귀가|야간|장소|위치|\b(?:home|away|night|location)\b/u.test(text)) {
    return { field: "operands", value: "location" };
  }

  const both = symbolic?.[1] === "and" ||
    /둘\s*다|양쪽\s*모두|동시에\s*(?:만족|감지)|모두\s*만족/u.test(text) ||
    (/(?:센서|조건|모션|감지|\b(?:sensors?|conditions?)\b)/u.test(text) && /모두|전부|\b(?:both|all)\b/u.test(text));
  if (both) return { field: "tags", value: "all-of" };
  if (looksLikeSpecificTimeQuery(text) || /특정 시각|정해진 시각|\bspecific time\b/u.test(text)) {
    return { field: "tags", value: "schedule" };
  }
  if (/버튼|\bbutton\b/u.test(text)) return { field: "tags", value: "button" };
}

interface QueryIntent {
  pattern?: SearchPattern;
  comparisons: Set<Comparison>;
  measurement?: string;
  timing?: "changes" | "remains";
  delayedAction?: boolean;
  recheckSource?: "motionSensor" | "switch";
}

function switchTransition(text: string): "on" | "off" | undefined {
  const korean = /(켜|꺼)(?:지(?:는|면)|질\s*때|졌을\s*때|진\s*순간|짐\s*(?:상태)?(?:으)?로\s*(?:바뀌|바뀔|변|전환))/u.exec(text);
  if (korean) return korean[1] === "켜" ? "on" : "off";
  const english = /\bswitch (?:turns|becomes|(?:changes|goes) (?:from \w+ )?to) (on|off)\b/u.exec(text)
    ?? /\b(on|off)\s*(?:상태)?(?:으)?로\s*(?:바뀌|바뀔|변|전환)/u.exec(text);
  if (english) return english[1] === "on" ? "on" : "off";
}

// An end-of-delay check can succeed even if the condition was false in
// the middle. Keep it separate from a continuous duration and a plain wait.
function executionIntent(query: string, measurement: string | undefined, comparing: boolean): Omit<QueryIntent, "comparisons"> {
  const contact = /문(?:이|을|은|\s|$)|열려|열린|열림|\b(?:door|window|contact)\b/u.test(query);
  const motion = /모션|움직임|\bmotion\b/u.test(query);
  const switchState = /스위치|켜짐|꺼짐|켜져|꺼져|\bswitch\b/u.test(query);
  const delay = /(?:분|초|시간)\s*(?:뒤|후)|기다|대기|\b(?:sleep|wait|later|after|delay)\b/u.test(query);
  const recheck = /재\s*(?:확인|검사)|다시\s*(?:확인|검사)|\brecheck\b|\bcheck\b.*\bagain\b/u.test(query) ||
    (delay && /(?:후|뒤)에도|여전히|아직|\bstill\b/u.test(query)) ||
    (contact && /(?:후|뒤|기다)[^,.\n]{0,25}(?:열려|확인)|\b(?:after|wait)\b.*\b(?:check|if open)\b/u.test(query));
  if (recheck) {
    // The available recheck uses a door. Report a different requested source
    // as a partial structural match instead of claiming the same device.
    const otherSource = !contact && (motion || switchState);
    return {
      pattern: { field: "tags", value: "recheck" },
      ...(otherSource && { recheckSource: motion ? "motionSensor" : "switch" })
    };
  }

  const duration = /(?:분|초|시간)\s*(?:간|동안|내내)|\bfor \w+ (?:seconds?|minutes?|hours?)\b/u.test(query);
  const held = /유지|지속되|계속|\b(?:remains|stays|continuously)\b/u.test(query) ||
    (duration && (comparing || contact || /없으면|없는|\b(?:no motion|inactive)\b/u.test(query)));
  if (held) {
    if (contact) return { timing: "remains", measurement: "contactSensor" };
    if (motion) return { timing: "remains", measurement: "motionSensor" };
    if (!measurement && switchState) return { timing: "remains", measurement: "switch" };
    return { timing: "remains" };
  }

  const anyValue = /\bchanges\.operand\b|(?:상태|값)(?:이|가)?\s*바뀔\s*때마다|\bswitch (?:state changes|changes state)\b/u.test(query);
  if (anyValue) return { timing: "changes", measurement: switchState ? "switch" : undefined,
    pattern: { field: "tags", value: "value-change" } };

  if (comparing || measurement) {
    const edge = /바뀌|바뀔|변하|변할 때|변경될 때|순간|진입|넘을 때|(?:낮아|작아|높아|커)질 때|\b(?:changes|drops|falls|rises|crosses|becomes|goes)\b/u.test(query);
    return edge ? { timing: "changes" } : {};
  }

  const transition = switchTransition(query);
  if (transition || /\bchanges\.equals\b/u.test(query)) {
    return {
      timing: "changes", delayedAction: delay,
      pattern: { field: "tags", value: transition === "off" ? "switch-off-transition" : "switch-on-transition" }
    };
  }
  if (/바뀌|바뀔|변할 때|변경될 때|진입할 때|\bchanges\b/u.test(query)) return { timing: "changes" };
  if (query !== "sleep" && delay && !contact && !motion) {
    return { pattern: { field: "tags", value: "timer" } };
  }
  if (/스위치가?\s*(?:이미\s*)?켜져\s*있(?:으|을|는)|\bswitch (?:is |is already |already )on\b/u.test(query)) {
    return { pattern: { field: "tags", value: "conditional-trigger" } };
  }
  return {};
}

// The standard scorer treats any named measurement as a trigger. In a request
// to read a value on entry, that measurement is an argument to the action.
function startPattern(query: string, intent: QueryIntent): QueryIntent {
  if (intent.comparisons.size || intent.timing === "remains") return intent;
  const byTag = (value: string): QueryIntent => ({ comparisons: intent.comparisons, pattern: { field: "tags", value } });
  const opening = /(?:문|창)[^,.]{0,12}열(?:리면|릴|리는|림)|\b(?:door|window) opens?\b/u.test(query);
  const motion = /움직임|모션|\bmotion\b/u.test(query);
  const gate = /(?:문|창)[^,.]{0,12}(?:열려|닫혀|열린 상태|닫힌 상태)|\b(?:door|window) is (?:open|closed)\b/u.test(query);
  if (motion && gate && !opening && (!intent.pattern || intent.pattern.value === "switch-on-transition")) {
    return byTag("conditional-trigger");
  }
  if (intent.pattern && intent.pattern.value !== "value-change") return intent;
  const separate = /각각|따로|독립|다른 (?:동작|조명)|\b(?:independent\w*|separate\w*)\b/u.test(query);
  const twoActions = /켜고|끄고|켜주고|꺼주고|\b(?:and|then) when\b/u.test(query);
  if (motion && ((opening && twoActions) || (separate && /문|창|\b(?:door|window|contact)\b/u.test(query)))) {
    return byTag("independent-starts");
  }
  const followUp = /연쇄|후속|(?:결과|밝기|값)[이가]?\s*(?:바뀌|바뀔|변하|변할)|\b(?:event chain|follow[- ]up)\b/u.test(query);
  const readout = /읽어|읽고|알려|안내|표시|\b(?:read|announce|display)\b/u.test(query);
  if ((opening && intent.measurement && readout) ||
      (followUp && (opening || /명령|동작|\bcommand\b/u.test(query)))) {
    return byTag("chain");
  }
  return intent;
}

// Consume inclusive phrases before strict ones so e.g. "at or below" never
// also produces "below". Keep multiple distinct comparisons in one request.
function queryIntent(query: string): QueryIntent {
  const comparisons = new Set<Comparison>();
  let rest = query;
  function take(operator: Comparison, pattern: RegExp) {
    rest = rest.replace(pattern, () => {
      comparisons.add(operator);
      // Mark the removed comparison so "40 초과 시" cannot become "40 시".
      return "#";
    });
  }
  take("lessThanOrEquals", /<=|≤|이하|넘지\s*않|(?:낮|작)거나\s*같/gu);
  take("greaterThanOrEquals", />=|≥|적어도|(?:높|크)거나\s*같/gu);
  take("lessThanOrEquals", /\b(?:lessthanorequals|at or below|at most|no more than|(?:less|lower) than or equal(?:s| to)?|or (?:less|lower))\b/gu);
  take("greaterThanOrEquals", /\b(?:greaterthanorequals|at or above|at least|no less than|(?:greater|higher) than or equal(?:s| to)?|or (?:more|higher))\b/gu);
  // "기기 이상 감지" refers to a fault, not a numeric lower bound.
  if (/^이상(?:이면|일 때)?$|[0-9]|기준|임계값|습도|온도|기온|밝기|레벨|수치|값/u.test(query)) {
    take("greaterThanOrEquals", /이상/gu);
  }
  take("lessThan", /<|미만|보다\s*(?:더\s*)?(?:낮|작|시원)|\b(?:lessthan|less than|below|under|cooler than|lower than)\b/gu);
  take("greaterThan", />|초과|넘(?:으면|는|을 때)|보다\s*(?:더\s*)?(?:높|크)|\b(?:greaterthan|greater than|more than|above|over|exceeds?|higher than)\b/gu);

  const indoorOutdoor = /실내|집 안|indoor|inside/u.test(query) && /실외|밖이|외부|바깥|outdoor|outside/u.test(query);
  let measurement: string | undefined;
  if (/습도|\b(?:rh|humidity|relativehumiditymeasurement)\b/u.test(query)) {
    measurement = "relativeHumidityMeasurement";
  } else if (indoorOutdoor || /온도|기온|환기|환풍|실내외|\d\s*(?:도|°)|\b(?:temperature|temperaturemeasurement|degrees?|ventilat(?:e|ion)|cooler outside)\b/u.test(query)) {
    measurement = "temperatureMeasurement";
  } else if (/밝기|레벨|디머|\b(?:level|brightness|switchlevel|dimmer)\b/u.test(query)) {
    measurement = "switchLevel";
  }

  const pattern = searchPattern(rest.trim());
  // "Unless the switch is on" contains a positive state phrase inside a negation.
  if (pattern?.value === "not") return { comparisons, measurement, pattern };
  return { comparisons, measurement, pattern, ...executionIntent(query, measurement, comparisons.size > 0) };
}

interface NormalizedFilters {
  intent: QueryIntent;
  query: string;
  queryTerms: string[];
  constructs: Set<string>;
  triggerCapabilities: Set<string>;
  actionCapabilities: Set<string>;
  conditions: Set<string>;
  operands: Set<string>;
  commands: Set<string>;
  tags: Set<string>;
  limit: number;
}

const GENERIC_TERMS = new Set(["on", "off", "켜기", "끄기", "비교", "조건", "이상", "기준", "기기", "감지"]);
const FULL_FILTER_BONUS = 1000;

interface Score {
  partial?: string;
  value: number;
  matchedFields: string[];
}

function normalizeFilters(filters: RuleReferenceSearchFilters): NormalizedFilters {
  const query = normalize(filters.query ?? "");
  return {
    query,
    intent: startPattern(query, queryIntent(query)),
    queryTerms: queryTermsFor(query),
    constructs: normalizeSet(filters.constructs),
    triggerCapabilities: normalizeSet(filters.triggerCapabilities),
    actionCapabilities: normalizeSet(filters.actionCapabilities),
    conditions: normalizeSet(filters.conditions),
    operands: normalizeSet(filters.operands),
    commands: normalizeSet(filters.commands),
    tags: normalizeSet(filters.tags),
    limit: normalizeLimit(filters.limit)
  };
}

const rankedFields = [
  ["triggerCapabilities", 12], ["actionCapabilities", 12], ["commands", 10],
  ["constructs", 8], ["conditions", 7], ["operands", 6], ["tags", 5]
] as const;

const knownFilters = new Set(rankedFields.flatMap(([field]) =>
  RULE_REFERENCE_CATALOG.flatMap(reference => reference[field].map(term => `${field}:${normalize(term)}`))
));

function hasActiveFilters(filters: NormalizedFilters): boolean {
  return Boolean(filters.query) || rankedFields.some(([field]) => filters[field].size > 0);
}

function scoreReference(entry: typeof searchIndex[number], filters: NormalizedFilters): Score {
  const { reference, tokens, labels } = entry;
  const matchedFields: string[] = [];
  const missingFilters: string[] = [];
  let value = 0;
  for (const [field, weight] of rankedFields) {
    if (!filters[field].size) continue;
    const available = new Set(reference[field].map(normalize));
    for (const key of filters[field]) {
      if (available.has(key)) {
        value += weight;
        matchedFields.push(`${field}:${key}`);
      } else if (missingFilters.length < 5) {
        // Keep mismatch hints bounded and avoid echoing arbitrary input.
        const missing = `${field}:${key}`;
        missingFilters.push(knownFilters.has(missing) ? missing : field);
      }
    }
  }

  const complete = matchedFields.length > 0 && missingFilters.length === 0;
  if (complete) value += FULL_FILTER_BONUS;

  if (filters.query) {
    // A complete ID is a lookup, even if the words also describe another pattern.
    if (filters.query === normalize(reference.id)) {
      return { value: value + 300, matchedFields: [...matchedFields, "query:" + filters.query],
        partial: missingFilters.length ? missingFilters.join(", ") : undefined };
    }
    const { comparisons, measurement, timing, pattern } = filters.intent;
    // A plain contact hold must not silently acquire a second appliance condition.
    if (reference.tags.includes("cooling-gate") && timing === "remains" && measurement === "contactSensor" &&
        !/냉방|에어컨|cool|aircondition|air condition/u.test(filters.query) && !complete) {
      return { value: 0, matchedFields: [] };
    }
    const missing = [...comparisons].filter(op => !reference.conditions.includes(op));
    const wrongMeasurement = measurement && !reference.triggerCapabilities.includes(measurement);
    const needsPlain = !timing && comparisons.size > 0 &&
      !filters.conditions.has("changes") && !filters.conditions.has("remains") &&
      (measurement || /항상|매번|\b(?:always|every time)\b/u.test(filters.query));
    const wrongTiming = timing ? !reference.conditions.includes(timing)
      : needsPlain && reference.conditions.some(key => key === "changes" || key === "remains");
    const wrongPattern = pattern && !reference[pattern.field].includes(pattern.value);
    if (missing.length || wrongMeasurement || wrongTiming || wrongPattern) {
      // Honor a directly conflicting explicit filter, but never use a generic
      // match (e.g. actionCapabilities=switch) to reverse a comparison.
      const explicitComparison = reference.conditions.some(key =>
        Object.hasOwn(comparisonTypes, key) && filters.conditions.has(normalize(key))
      );
      if (!complete || (missing.length && !explicitComparison) ||
          (wrongMeasurement && !filters.triggerCapabilities.size) ||
          (wrongTiming && !filters.conditions.size) || (wrongPattern && !filters[pattern.field].size)) {
        return { value: 0, matchedFields: [] };
      }
      const unmatched = [
        ...missing, ...(wrongMeasurement ? [measurement] : []),
        ...(wrongTiming ? [timing ?? "plain comparison"] : []), ...(wrongPattern ? [pattern.value] : [])
      ];
      return { value, matchedFields, partial: unmatched.join(", ") };
    }

    const hits = new Set<string>();
    for (const op of comparisons) hits.add(normalize(op));
    if (measurement) hits.add(normalize(measurement));
    if (timing) hits.add(timing);
    if (pattern) hits.add(pattern.value);

    // The mode OR example can demonstrate the operator, not device operands.
    if (pattern?.value === "or" && !reference.operands.includes("device") &&
        /센서|모션|움직임|\b(?:motion|sensors?)\b/u.test(filters.query)) {
      missingFilters.push("operands:device");
    }
    if (filters.intent.delayedAction && !reference.constructs.includes("sleep")) {
      missingFilters.push("constructs:sleep");
    }
    const { recheckSource } = filters.intent;
    if (recheckSource && !reference.triggerCapabilities.includes(recheckSource)) {
      missingFilters.push(`triggerCapabilities:${recheckSource}`);
    }

    const exact = labels.has(filters.query);
    if (exact) hits.add(filters.query);
    for (const term of filters.queryTerms) {
      if (tokens.has(term)) hits.add(term);
    }
    const meaningful = exact || [...hits].some(term => !GENERIC_TERMS.has(term));
    if (meaningful) {
      for (const term of hits) matchedFields.push(`query:${term}`);
      value += (exact ? 40 : 0) + Math.min(hits.size, 20) * 3;
      // A switch gate adds a real requirement. Prefer the simpler edge
      // unless the request also calls for a precondition.
      if (timing === "changes" && comparisons.size) {
        const gate = /선행\s*조건|켜져|다른 조건|\b(?:precondition|gate|while|only if)\b/u.test(filters.query);
        if (reference.tags.includes("state-gate") === gate) value += 120;
      }
      // Prefer a plain threshold over examples that additionally require
      // an edge, duration or second comparison unless specifically requested.
      if (comparisons.size && !timing) {
        const simple = !reference.conditions.some(key => key === "changes" || key === "remains");
        const sameSize = reference.conditions.filter(key => Object.hasOwn(comparisonTypes, key)).length === comparisons.size;
        if (simple && sameSize) value += 120;
      }
    }
  }

  return {
    value,
    matchedFields,
    partial: missingFilters.length ? missingFilters.join(", ") : undefined
  };
}

function queryTermsFor(query: string): string[] {
  if (!query) {
    return [];
  }

  const terms = new Set<string>();
  const baseTerms = splitQueryTerms(query);
  for (const term of baseTerms) {
    addQueryTerms(terms, [term]);
    addQueryTerms(terms, singularEnglishTerm(term));
    if (Object.hasOwn(QUERY_TERM_EXPANSIONS, term)) addQueryTerms(terms, QUERY_TERM_EXPANSIONS[term]);
  }

  for (const [phrase, expansions] of QUERY_PHRASE_EXPANSIONS) {
    if (query.includes(normalize(phrase))) {
      addQueryTerms(terms, expansions);
    }
  }

  return [...terms].filter(
    (term) => term.length > 1 && !QUERY_STOP_WORDS.has(term)
  );
}

function looksLikeSpecificTimeQuery(query: string): boolean {
  return (
    /\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/u.test(query) ||
    /\b(?:at|by)\s+\d{1,2}(?::\d{2})?\b/u.test(query) ||
    /\d{1,2}(?:\s*시(?!간)|:\d{2})/u.test(query)
  );
}

function splitQueryTerms(value: string): string[] {
  return normalize(value)
    .split(/[\s,./:_-]+/u)
    .map((term) => term.trim())
    .filter((term) => term.length > 1 && !/^\d+$/u.test(term) && !QUERY_STOP_WORDS.has(term));
}

function addQueryTerms(target: Set<string>, values: readonly string[] | string): void {
  const list = Array.isArray(values) ? values : [values];
  for (const value of list) {
    for (const term of splitQueryTerms(value)) {
      target.add(term);
    }
  }
}

function singularEnglishTerm(term: string): string[] {
  if (/^[a-z]+s$/u.test(term) && term.length > 3) {
    return [term.slice(0, -1)];
  }
  return [];
}


function toSearchResult(
  reference: RuleReference,
  score: Score,
  hasFilters: boolean
): RuleReferenceSearchResult {
  const { example: _example, mappingNotes: _mappingNotes, ...summary } = reference;
  return {
    ...summary,
    score: score.value,
    matchedFields: score.matchedFields,
    matchReason: score.partial
      ? `Partial match (${score.matchedFields.join(", ")}). Unmatched: ${score.partial}.`
      : score.matchedFields.length > 0
        ? `Matched ${score.matchedFields.join(", ")}`
        : hasFilters
          ? "No explicit field match"
          : "Default reference candidate"
  };
}

function normalizeSet(values: string[] | undefined): Set<string> {
  return new Set(
    (values ?? [])
      .flatMap((value) => value.split(","))
      .map(normalize)
      .filter(Boolean)
  );
}

function listParam(params: URLSearchParams, name: string): string[] | undefined {
  const values = params.getAll(name).flatMap((value) => value.split(","));
  const trimmed = values.map((value) => value.trim()).filter(Boolean);
  return trimmed.length > 0 ? trimmed : undefined;
}

function textParam(params: URLSearchParams, name: string): string | undefined {
  const value = params.get(name)?.trim();
  return value || undefined;
}

function numberParam(params: URLSearchParams, name: string): number | undefined {
  const value = params.get(name);
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit)) {
    return DEFAULT_LIMIT;
  }

  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit as number)));
}

function normalize(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
}
