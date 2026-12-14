// Labels are display-only. Unknown identifiers and device-defined choices stay intact.
const capabilities: Record<string, string> = {
  switch: "전원", switchLevel: "밝기", temperatureMeasurement: "온도", relativeHumidityMeasurement: "습도",
  illuminanceMeasurement: "주변 밝기", motionSensor: "움직임", contactSensor: "열림 상태", presenceSensor: "재실 여부",
  battery: "배터리", powerMeter: "전력", energyMeter: "사용 전력량", waterSensor: "누수 감지",
  audioVolume: "음량", audioMute: "음소거", airConditionerMode: "운전 모드", refresh: "상태 새로고침",
  colorTemperature: "색온도", colorControl: "색상", windowShade: "블라인드", windowShadeLevel: "블라인드 열림 정도",
  thermostatCoolingSetpoint: "냉방 희망 온도", thermostatHeatingSetpoint: "난방 희망 온도",
  button: "버튼", ovenOperatingState: "오븐 상태", airConditionerFanMode: "풍량",
  "samsungce.airConditionerLighting": "표시등",
  "samsungce.airConditionerAudioFeedback": "안내음", "custom.autoCleaningMode": "자동 청소", "example.notice": "안내 표시",
};
const components: Record<string, string> = { main: "기본", icemaker: "아이스메이커", lamp: "조명", left: "왼쪽", right: "오른쪽" };
const commands: Record<string, string> = {
  "switch.on": "켜기", "switch.off": "끄기", "switchLevel.setLevel": "밝기 설정", "audioVolume.setVolume": "음량 설정",
  "airConditionerMode.setAirConditionerMode": "운전 모드 설정", "audioMute.mute": "음소거", "audioMute.unmute": "음소거 해제",
  "refresh.refresh": "새로고침", "colorTemperature.setColorTemperature": "색온도 설정",
  "windowShade.open": "열기", "windowShade.close": "닫기", "windowShade.pause": "멈추기",
  "samsungce.airConditionerAudioFeedback.setVolumeLevel": "안내음 설정",
  "samsungce.airConditionerLighting.on": "표시등 켜기", "samsungce.airConditionerLighting.off": "표시등 끄기",
  "airConditionerFanMode.setFanMode": "풍량 설정",
  "custom.autoCleaningMode.start": "자동 청소 시작", "custom.autoCleaningMode.stop": "자동 청소 중지",
  "example.notice.setMessage": "안내 문구 설정", "example.notice.configure": "안내 표시 설정",
};
const attributes: Record<string, string> = {
  "switch.switch": "전원", "switchLevel.level": "밝기", "audioVolume.volume": "음량", "audioMute.mute": "음소거",
  "temperatureMeasurement.temperature": "온도", "relativeHumidityMeasurement.humidity": "습도",
  "illuminanceMeasurement.illuminance": "주변 밝기", "motionSensor.motion": "움직임", "contactSensor.contact": "열림 상태",
  "presenceSensor.presence": "재실 여부", "battery.battery": "배터리", "powerMeter.power": "전력", "energyMeter.energy": "사용 전력량",
  "waterSensor.water": "누수 감지", "airConditionerMode.airConditionerMode": "운전 모드", "colorTemperature.colorTemperature": "색온도",
  "colorControl.hue": "색상", "colorControl.saturation": "채도", "windowShade.windowShade": "블라인드 상태",
  "windowShadeLevel.shadeLevel": "열림 정도", "thermostatCoolingSetpoint.coolingSetpoint": "냉방 희망 온도",
  "thermostatHeatingSetpoint.heatingSetpoint": "난방 희망 온도", "custom.autoCleaningMode.operatingState": "자동 청소 상태",
  "custom.autoCleaningMode.progress": "자동 청소 진행률 (%)", "samsungce.airConditionerLighting.lighting": "표시등",
  "button.button": "버튼", "ovenOperatingState.ovenJobState": "조리 상태", "airConditionerFanMode.fanMode": "풍량",
};
const argumentsByCommand: Record<string, string> = {
  "switchLevel.setLevel.level": "밝기", "switchLevel.setLevel.rate": "밝기 전환 속도", "audioVolume.setVolume.volume": "음량",
  "airConditionerMode.setAirConditionerMode.mode": "운전 모드", "colorTemperature.setColorTemperature.temperature": "색온도",
  "samsungce.airConditionerAudioFeedback.setVolumeLevel.level": "안내음", "custom.autoCleaningMode.start.mode": "청소 모드",
  "samsungce.airConditionerAudioFeedback.setVolumeLevel.volumeLevel": "안내음",
  "airConditionerFanMode.setFanMode.fanMode": "풍량",
  "custom.autoCleaningMode.start.time": "시간",
};
const conditions: Record<string, string> = {
  "switch.switch.on": "켜짐", "switch.switch.off": "꺼짐", "contactSensor.contact.open": "열림",
  "contactSensor.contact.closed": "닫힘", "motionSensor.motion.active": "감지됨", "motionSensor.motion.inactive": "감지 안 됨",
  "presenceSensor.presence.present": "있음", "presenceSensor.presence.not present": "없음",
  "waterSensor.water.wet": "감지됨", "waterSensor.water.dry": "감지 안 됨", "audioMute.mute.muted": "켜짐",
  "audioMute.mute.unmuted": "꺼짐", "custom.autoCleaningMode.operatingState.ready": "준비됨",
  "custom.autoCleaningMode.operatingState.cleaning": "청소 중", "custom.autoCleaningMode.operatingState.idle": "대기 중",
  "custom.autoCleaningMode.operatingState.running": "실행 중", "custom.autoCleaningMode.operatingState.finished": "완료",
  "button.button.pushed": "한 번 누름", "button.button.held": "길게 누름", "button.button.double": "두 번 누름",
  "samsungce.airConditionerLighting.lighting.on": "켜짐", "samsungce.airConditionerLighting.lighting.off": "꺼짐",
  "ovenOperatingState.ovenJobState.preheat": "예열 중", "ovenOperatingState.ovenJobState.cooking": "조리 중",
  "ovenOperatingState.ovenJobState.ready": "대기 중",
  "airConditionerMode.airConditionerMode.auto": "자동", "airConditionerMode.airConditionerMode.cool": "냉방",
  "airConditionerMode.airConditionerMode.dry": "제습", "airConditionerMode.airConditionerMode.fanOnly": "송풍",
  "airConditionerFanMode.fanMode.windFree": "무풍", "airConditionerFanMode.fanMode.sleep": "취침",
  "airConditionerFanMode.fanMode.low": "약풍", "airConditionerFanMode.fanMode.high": "강풍",
};
const commandValues: Record<string, string> = {
  "samsungce.airConditionerAudioFeedback.setVolumeLevel.mute": "음소거",
  "samsungce.airConditionerAudioFeedback.setVolumeLevel.quiet": "작게",
  "samsungce.airConditionerAudioFeedback.setVolumeLevel.normal": "보통",
  "custom.autoCleaningMode.start.autoClean": "자동 청소", "custom.autoCleaningMode.start.quick": "빠른 청소",
  "airConditionerMode.setAirConditionerMode.auto": "자동", "airConditionerMode.setAirConditionerMode.cool": "냉방",
  "airConditionerMode.setAirConditionerMode.dry": "제습", "airConditionerMode.setAirConditionerMode.fanOnly": "송풍",
  "airConditionerFanMode.setFanMode.windFree": "무풍", "airConditionerFanMode.setFanMode.sleep": "취침",
  "airConditionerFanMode.setFanMode.low": "약풍", "airConditionerFanMode.setFanMode.high": "강풍",
};
const lookup = (labels: Record<string, string>, key: string) => Object.hasOwn(labels, key) ? labels[key] : undefined;
export const capabilityLabel = (id: string) => lookup(capabilities, id) ?? id;
export const componentLabel = (id: string) => lookup(components, id) ?? id;
export const commandLabel = (capability: string, name: string) => lookup(commands, `${capability}.${name}`) ?? name;
export const attributeLabel = (capability: unknown, attribute: unknown) => lookup(attributes, `${capability}.${attribute}`);
export const argumentLabel = (capability: string, command: string, name: string) =>
  lookup(argumentsByCommand, `${capability}.${command}.${name}`) ?? name;
export const scheduleLabels = { specific: "특정 시각 마다", interval: "특정 간격 마다" };
export const sequenceLabels = { Serial: "순서대로 실행", Parallel: "병렬로 실행" };

// A single item has no ordering choice. Keep warnings about unrecognized values.
export function visibleSequence(label?: string, items?: readonly unknown[]) {
  return items?.length === 1 && (label === sequenceLabels.Serial || label === sequenceLabels.Parallel)
    ? undefined : label;
}

// Only interpret real booleans. A device can also use "false" as a string enum.
export function booleanLabel(value: boolean, key?: string) {
  switch (key) {
    case "switch.switch":
    case "audioMute.mute": return value ? "켜짐" : "꺼짐";
    case "motionSensor.motion":
    case "waterSensor.water": return value ? "감지됨" : "감지 안 됨";
    case "contactSensor.contact": return value ? "열림" : "닫힘";
    case "presenceSensor.presence": return value ? "있음" : "없음";
    case "enabled":
    case "알림": return value ? "사용" : "사용 안 함";
    default: return value ? "예" : "아니요";
  }
}
export const conditionValueLabel = (capability: string, attribute: string, value: unknown) =>
  typeof value === "boolean" ? booleanLabel(value, attribute === "enabled" ? attribute : `${capability}.${attribute}`) :
  typeof value === "string" ? lookup(conditions, `${capability}.${attribute}.${value}`) : undefined;
export const commandValueLabel = (code: string, index: number, value: unknown, name?: string) =>
  typeof value === "boolean" ? booleanLabel(value, code === "example.notice.configure" && index === 1 ? "알림" : name) :
  index === 0 && typeof value === "string" ? lookup(commandValues, `${code}.${value}`) : undefined;

export const triggerLabel = (value = "Auto") =>
  lookup({ Auto: "자동", Always: "트리거", Never: "선행 조건" }, value) ?? value;
export const comparisonLabel = (symbol: string) =>
  lookup({ "=": "같음", "<": "미만", "≤": "이하", ">": "초과", "≥": "이상" }, symbol) ?? symbol;
export const reverseComparison = (symbol: string) =>
  lookup({ "<": ">", "≤": "≥", ">": "<", "≥": "≤" }, symbol) ?? symbol;
