const labels: Record<string,string> = {
  "switch.on": "켜기", "switch.off": "끄기", "switchLevel.setLevel": "밝기 설정", "audioVolume.setVolume": "음량 설정",
  "airConditionerMode.setAirConditionerMode": "운전 모드 설정", "audioMute.mute": "음소거", "audioMute.unmute": "음소거 해제",
  "refresh.refresh": "새로고침",
};
export const commandLabel = (capability: string, name: string) => labels[`${capability}.${name}`] ?? name;
const attributes: Record<string,string> = { "switch.switch":"전원","switchLevel.level":"밝기","audioVolume.volume":"음량","temperatureMeasurement.temperature":"온도" };
export const attributeLabel = (capability: unknown, attribute: unknown) => attributes[`${capability}.${attribute}`];

export function conditionValueLabel(capability: string, attribute: string, value: unknown): string | undefined {
  if (capability === "switch" && attribute === "switch") {
    if (value === "on") return "켜짐";
    if (value === "off") return "꺼짐";
  }
}
