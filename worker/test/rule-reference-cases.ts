// Natural-language cases share the same ranking path. Keep their expected targets independent
// of catalog order. HTTP parameter encoding and MCP transport are tested in app.test.ts.
export const searchQueries: Record<string, string[]> = {
  "indoor-outdoor-temperature-ventilation": [
    "실내외 온도 비교", "환기", "온도가 26도 이상이고 실외가 더 시원하면 환기", "밖이 집 안보다 낮을 때 환풍기 켜기",
    "온도가 실내보다 외부에서 더 낮을 때 환풍기",
    "indoor temperature >= 27 and outside is cooler", "안팎의 기온을 비교해서 환기팬 작동",
    "실내 26도 이상, 바깥이 더 시원할 때", "실내와 비교해 밖이 낮으면"
  ],
  "humidity-less-than-with-switch-precondition": [
    "습도가 35 미만이면 가습기 켜기", "humidity less than 35", "습도 미만이면 항상",
    "습도가 43퍼센트 미만이라면 보조 가습기 작동", "humidity is under 41%"
  ],
  "humidity-less-than-or-equals-with-switch-precondition": [
    "습도가 35 이하면 가습기 켜기", "humidity at or below 35",
    "relative humidity 52% or lower", "상대 습도가 48% 이하면 콘센트를 켜 줘",
    "relative humidity ≤ 55"
  ],
  "humidity-greater-than-with-switch-precondition": [
    "습도가 기준 초과면 가습기 켜기", "humidity greater than 35", "실내 습도 68% 초과 시 제습기 켜 줘",
    "RH > 52%", "humidity exceeds 72%", "습도 40 초과 시 항상"
  ],
  "humidity-greater-than-or-equals-with-switch-precondition": [
    "습도가 기준 이상이면 가습기 켜기", "humidity at or above 35", "humidity ≥ 61 percent",
    "습도가 60퍼센트이상일 때", "humidity at least 60 percent"
  ],
  "schedule-switch-off": [
    "특정 시간에 조명 꺼줘", "특정 시각에 거실 등을 꺼줘", "저녁 7시에 조명 끄기", "7시에 조명 꺼줘",
    "turn off light at a specific time", "turn off lights at 7 pm"
  ],
  "motion-active-and-time-window-switch-on": [
    "오후 6시부터 9시 사이에 움직임이 감지되면 켜기", "모션이고 특정 시간대면",
    "움직임이 저녁 7시 15분에서 10시 사이에 감지될 때", "저녁 7시부터 밤 10시까지만 움직이면 조명 켜줘",
    "모션 감지 18:00~21:00 켜기",
    "turn on the hallway light if motion is detected between 6pm and 9pm",
    "모션 센서가 7시부터 9시까지 감지하면", "오후 6~9시에 동작 감지", "motion from 18:00 to 21:00"
  ],
  "location-mode-or-switch-command": [
    "외출 또는 야간 모드일 때", "외출 모드나 취침 모드 중 하나일 때",
    "when the location mode is away or night", "A 또는 B이면", "하나라도 만족"
  ],
  "button-with-not-switch-on": [
    "버튼을 누를 때 스위치가 켜져 있지 않으면", "unless the switch is on",
    "버튼을 눌렀을 때 전등이 켜진 상태가 아니라면", "button pushed while switch is not on",
    "스위치 켜짐이 아니면", "NOT 조건", "not.equals"
  ],
  "two-motion-sensors-active-switch-on": [
    "두 센서가 모두 감지 상태일 때", "if both hallway sensors detect motion",
    "거실과 복도의 모션 센서 둘 다 움직임을 감지하면", "both motion sensors are active", "X and Y",
    "모두 만족"
  ],
  "button-press-with-switch-precondition": [
    "선행조건", "button pressed while switch is on", "스위치가 켜져 있을 때",
    "스위치가 켜져 있을 때만 버튼으로 조명 켜기", "선행 조건"
  ],
  "switch-changes-to-on": [
    "스위치가 켜지는 순간", "거실 스위치가 꺼짐에서 켜짐으로 바뀔 때", "스위치가 켜질 때", "switch turns on",
    "changes.equals", "on 상태로 바뀌면"
  ],
  "contact-open-sleep-recheck": [
    "5분 후에도 문이 열려 있으면", "if the door is still open 8 minutes later",
    "문이 열리고 3분 뒤에도 열려 있으면", "대기 후 재확인",
    "wait 4 minutes then check the door again", "5분 후 문 열림 여부 확인",
    "when the door opens wait 3 minutes and if open turn on light"
  ],
  "switch-on-sleep-switch-off": ["켜고 5분 뒤 꺼줘", "불을 켰다가 2분 후 꺼줘", "5시간 후 꺼줘", "켜고 5분 후 꺼줘", "켜고 기다렸다 꺼줘"],
  "motion-inactive-remains-switch-off": [
    "5분 동안 움직임 없으면 꺼줘", "5시간 동안 움직임 없으면 꺼줘",
    "turn off after no motion for five minutes", "움직임이 계속 없으면 꺼줘",
    "모션이 일정 시간 없으면 꺼줘"
  ],
  "switch-level-changes-less-than": [
    "level drops below threshold", "밝기가 50 미만으로 내려가는 순간", "기준 미만으로 바뀌면",
    "변할 때"
  ],
  "contact-motion-independent": ["문이 열리면 현관등을 켜고 움직임이 감지되면 스탠드를 켜 줘", "독립된 두 조건", "independent triggers in one rule"],
  "contact-entry-level-chain": ["문 열림 후 밝기가 바뀌면 다른 조명에 복사", "문이 열리면 온도를 읽어 줘", "연쇄 실행", "복수 트리거"],
  "two-sensor-value-changes": ["changes.operand", "속성값 변화"],
  "contact-opens-switch-on": ["turn the lights on when door opens"],
  "motion-active-switch-on": [
    "모션 감지하면 불 켜기", "모션 센서에 움직임이 잡힐 때 조명을 켜줘", "when motion becomes active",
    "동작을 감지하면 불 켜기", "turn on lights when motion is detected"
  ],
  "sunset-switch-on": ["일몰", "해 지기 20분 전", "turn on lights at sunset"],
  "color-control-set-color": ["turn the light red"],
  "switch-opens-garage": ["garage"],
  "switch-level-changes-less-than-with-switch-precondition": ["스위치가 켜져 있고 밝기가 50 미만으로 바뀔 때"],
  "switch-level-remains-less-than-or-equals": [
    "dimmer stays at or below 22 for 90 seconds", "조명 밝기가 30 이하로 10분간 유지되면",
    "level ≤ 50 for 1 minute", "remains.lessThanOrEquals"
  ],
  "switch-level-changes-greater-than": [
    "밝기가 42를 초과하는 순간에만", "밝기가 50을 넘는 순간", "level rises above threshold",
    "level goes above 50", "값이 기준 초과로 변하면", "level becomes greater than 40",
    "changes.greaterThan"
  ],
  "switch-level-remains-less-than": ["level remains below 50"],
  "location-mode-switch-command": ["집 모드일 때", "외출 모드일 때"]
};
