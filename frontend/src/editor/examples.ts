import type { RuleJson } from "./rule-types.ts";

// Independently authored structural fixtures; no account/device identifiers.
function demoCommand(device: string, capability: string, command: string, value?: string): RuleJson {
  return { command: { devices: [device], commands: [{ component: "main", capability, command,
    arguments: value === undefined ? [] : [{ string: value }] }] } };
}

export const AC_BRANCH_EXAMPLE: RuleJson = {
  id: "example-ac-cleaning", name: "에어컨 청소 조건 예시", locationId: "example-home", status: "Enabled",
  actions: [{ if: {
    changes: { equals: {
      left: { device: { devices: ["example-ac"], component: "main", capability: "custom.autoCleaningMode", attribute: "operatingState", trigger: "Always" } },
      right: { string: "ready" },
    } },
    then: [{ if: {
      equals: { left: { device: { devices: ["example-latch"], component: "main", capability: "switch", attribute: "switch", trigger: "Never" } }, right: { string: "on" } },
      then: [demoCommand("example-latch", "switch", "off")],
      else: [
        demoCommand("example-latch", "switch", "on"),
        demoCommand("example-ac", "samsungce.airConditionerAudioFeedback", "setVolumeLevel", "mute"),
        demoCommand("example-ac", "custom.autoCleaningMode", "start", "autoClean"),
        { sleep: { duration: { value: { integer: 10 }, unit: "Second" } } },
        demoCommand("example-ac", "samsungce.airConditionerAudioFeedback", "setVolumeLevel", "quiet"),
      ],
    } }],
  } }],
};

export const NIGHT_MODE_EXAMPLE: RuleJson = {
  id: "example-night-mode", name: "사운드바 야간모드 예시", locationId: "example-home", status: "Enabled",
  actions: [
    { every: { specific: { daysOfWeek: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], reference: "Noon", offset: { value: { integer: 450 }, unit: "Minute" } },
      actions: [{ command: { devices: ["example-soundbar"], commands: [{ component: "main", capability: "execute", command: "execute",
        arguments: [{ string: "/example/audio" }, { map: { nightMode: { integer: 1 } } }] }] } }], sequence: { actions: "Parallel" } } },
    { every: { specific: { reference: "Midnight", offset: { value: { integer: 480 }, unit: "Minute" } },
      actions: [{ command: { devices: ["example-soundbar"], commands: [{ component: "main", capability: "execute", command: "execute",
        arguments: [{ string: "/example/audio" }, { map: { nightMode: { integer: 0 } } }] }] } }] } },
  ],
};

export const VALUE_CHANGE_EXAMPLE: RuleJson = {
  id: "example-value-change", name: "값 변경 감지 예시", locationId: "example-home",
  actions: [{ if: { or: [
    { changes: { operand: { device: { devices: ["example-soundbar"], component: "main", capability: "audioVolume", attribute: "volume" } } } },
    { changes: { operand: { device: { devices: ["example-soundbar"], component: "main", capability: "audioMute", attribute: "mute" } } } },
  ], then: [{ command: { devices: ["example-soundbar"], commands: [{ component: "main", capability: "refresh", command: "refresh", arguments: [] }] } }] } }],
};
