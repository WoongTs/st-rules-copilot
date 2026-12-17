import { actionKeys, readBranch } from "../../../worker/src/rule-structure.ts";
import { attributeLabel, booleanLabel, commandLabel, componentLabel, scheduleLabels, sequenceLabels, triggerLabel, visibleSequence } from "./command-labels.ts";
import { decodeOperand } from "./operand.ts";
import {
  DURATION_UNIT_LABELS, type JsonValue, type RuleJson, type RulePath,
  type RuleCard, type RuleCondition, type RuleDuration, type RuleProjection,
  type RecognitionIssue, type ExecuteInput, type RuleCommandDisplay, type ConditionLiteral,
} from "./rule-types.ts";

// Recognition is a read-only projection, never an API acceptance validator.
// Each interpreted object declares consumed fields; everything else is reported.
const OPERANDS = ["integer", "decimal", "string", "boolean", "device", "location", "array", "map", "date", "time", "datetime"];
const COMPARISONS: Readonly<Record<string, string>> = {
  equals: "=", greaterThan: ">", greaterThanOrEquals: "≥", lessThan: "<", lessThanOrEquals: "≤",
};
const CONDITIONS = [...Object.keys(COMPARISONS), "and", "or", "not", "changes", "remains", "between"];
const ACTIONS = ["if", "group", "every", "sleep", "command", "location"];
const META = ["id", "metadata", "type"];
const DAYS: Readonly<Record<string, string>> = { Sun: "일", Mon: "월", Tue: "화", Wed: "수", Thu: "목", Fri: "금", Sat: "토" };
const REFERENCES: Readonly<Record<string, string>> = { Now: "현재", Midnight: "자정", Sunrise: "일출", Noon: "정오", Sunset: "일몰", Today: "오늘" };
type Names = Readonly<Record<string, string>>;
const object = (v: JsonValue | undefined): v is RuleJson => v !== null && typeof v === "object" && !Array.isArray(v);
const own = (v: RuleJson, k: string): JsonValue | undefined => Object.hasOwn(v, k) ? v[k] : undefined;
const json = (v: JsonValue | undefined) => JSON.stringify(v) ?? "없음";

function scheduleTitle(data: RuleJson) {
  if ((data.interval !== undefined) === (data.specific !== undefined)) return "일정 확인 필요";
  if (data.interval !== undefined) return scheduleLabels.interval;
  if (object(data.specific) && data.specific.year !== undefined && data.specific.month !== undefined && data.specific.day !== undefined) {
    return "지정 날짜와 시각";
  }
  return scheduleLabels.specific;
}

function aggregationLabel(value: JsonValue) {
  const names: Record<string, string> = {
    All: "모두 충족", Any: "하나 이상 충족", Sum: "합계", Average: "평균", Min: "최솟값", Max: "최댓값",
  };
  const label = typeof value === "string" ? (Object.hasOwn(names, value) ? names[value] : value) : json(value);
  return `여러 값 처리 방식 · ${label}`;
}

/** Shared wording for a device reading in a condition or a command argument. */
export function deviceReadingLabel(devices: string, value: RuleJson): string {
  const attribute = attributeLabel(value.capability, value.attribute) ?? `${value.capability}.${value.attribute}`;
  const component = value.component !== undefined && value.component !== "main"
    ? ` · ${typeof value.component === "string" ? componentLabel(value.component) : json(value.component)}` : "";
  let label = `${devices}${component} · ${attribute}`;
  if (value.path !== undefined) label += ` · ${json(value.path).replace(/^"|"$/g, "")}`;
  if (value.aggregation !== undefined) label += ` · ${aggregationLabel(value.aggregation)}`;
  return label;
}

class Reader {
  issues: RecognitionIssue[] = [];
  private decisions = 0;
  private names: Names;
  constructor(names: Names) { this.names = names; }

  issue(path: RulePath, kind: RecognitionIssue["kind"], message: string) {
    if (!this.issues.some(i => JSON.stringify(i.path) === JSON.stringify(path) && i.kind === kind)) {
      this.issues.push({ path, kind, message });
    }
  }

  fields(data: RuleJson, path: RulePath, consumed: readonly string[], metadata = META) {
    for (const key of Object.keys(data)) {
      if (!consumed.includes(key) && !metadata.includes(key)) {
        this.issue([...path, key], "unhandled", "일부 항목 확인 필요 · 원문을 확인하세요.");
      }
    }
  }

  sequence(value: JsonValue | undefined, path: RulePath, parallel?: JsonValue): string | undefined {
    if (value === "Serial" || (value === undefined && parallel === false)) return sequenceLabels.Serial;
    if (value === "Parallel" || (value === undefined && parallel === true)) return sequenceLabels.Parallel;
    if (value !== undefined || (parallel !== undefined && typeof parallel !== "boolean")) {
      this.issue(path, "shape", "실행 순서 값을 확인하세요.");
      return "실행 순서 원문 확인";
    }
    return undefined;
  }

  sequences(data: RuleJson, path: RulePath, keys: string[]) {
    if (data.sequence === undefined) return;
    if (data.parallel !== undefined) this.issue([...path, "parallel"], "unhandled", "sequence와 parallel이 함께 있어 sequence를 표시합니다. 원문을 확인하세요.");
    if (!object(data.sequence)) this.issue([...path, "sequence"], "shape", "실행 순서 객체가 필요합니다.");
    else this.fields(data.sequence, [...path, "sequence"], keys, []);
  }

  seq(data: RuleJson, key: string): JsonValue | undefined {
    return object(data.sequence) ? own(data.sequence, key) : undefined;
  }

  devices(value: JsonValue | undefined): string | undefined {
    if (!Array.isArray(value) || !value.length || !value.every(v => typeof v === "string" && v.length)) return;
    return value.map(id => Object.hasOwn(this.names, id as string) ? this.names[id as string] || id : id).join(", ");
  }

  operand(data: JsonValue | undefined, path: RulePath, depth = 0): string | undefined {
    if (!object(data) || depth > 64) return;
    const keys = OPERANDS.filter(k => Object.hasOwn(data, k));
    if (keys.length !== 1 || (data.type !== undefined && data.type !== keys[0])) return;
    const key = keys[0]!;
    this.fields(data, path, [key]);
    const value = data[key];
    const p = [...path, key];
    if (key === "integer" && typeof value === "number" && Number.isSafeInteger(value)) return String(value);
    if (key === "decimal" && typeof value === "number" && Number.isFinite(value)) return String(value);
    if (key === "string" && typeof value === "string") return value === "" ? "빈 값" : json(value);
    if (key === "boolean" && typeof value === "boolean") return booleanLabel(value);
    if (!object(value)) return;
    if (key === "device" || key === "location") {
      this.fields(value, p, key === "device"
        ? ["devices", "component", "capability", "attribute", "path", "trigger", "aggregation"]
        : ["locationId", "attribute", "trigger"]);
      if (typeof value.attribute !== "string") return;
      let label: string;
      if (key === "device") {
        const devices = this.devices(value.devices);
        if (!devices || typeof value.capability !== "string") return;
        label = deviceReadingLabel(devices, value);
      } else label = `${value.locationId === undefined ? "현재 장소" : `장소 ${json(value.locationId)}`} · ${value.attribute}`;
      if (value.trigger !== undefined) {
        label += ` (${typeof value.trigger === "string" ? triggerLabel(value.trigger) : json(value.trigger)})`;
        if (!["Auto", "Always", "Never"].includes(String(value.trigger))) this.issue([...p, "trigger"], "shape", "알 수 없는 트리거 값입니다.");
      }
      return label;
    }
    if (["time", "date", "datetime"].includes(key)) return this.calendar(value, p);
    if (key === "map") {
      const entries = Object.entries(value).map(([k, v]) => {
        const text = this.operand(v, [...p, k], depth + 1);
        if (text === undefined) this.issue([...p, k], "shape", "맵 값을 해석하지 못했습니다.");
        return `${k}: ${text ?? json(v)}`;
      });
      return `{ ${entries.join(", ")} }`;
    }
    if (key === "array") {
      this.fields(value, p, ["operands", "aggregation"]);
      if (!Array.isArray(value.operands)) return;
      const entries = value.operands.map((v, i) => {
        const text = this.operand(v, [...p, "operands", i], depth + 1);
        if (text === undefined) this.issue([...p, "operands", i], "shape", "배열 값을 해석하지 못했습니다.");
        return text ?? json(v);
      });
      return `[${entries.join(", ")}]${value.aggregation !== undefined ? ` · ${aggregationLabel(value.aggregation)}` : ""}`;
    }
  }

  interval(data: JsonValue | undefined, path: RulePath, signed = false): { text: string; edit?: RuleDuration } | undefined {
    if (!object(data) || typeof data.unit !== "string" || !Object.hasOwn(DURATION_UNIT_LABELS, data.unit)) return;
    this.fields(data, path, ["value", "unit"]);
    const text = this.operand(data.value, [...path, "value"]);
    if (text === undefined) return;
    const key = object(data.value) && typeof data.value.integer === "number" ? "integer" : "decimal";
    const number = object(data.value) ? data.value[key] : undefined;
    if (typeof number === "number") {
      if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER || (!signed && number < 0)) return;
      return { text: `${number}${DURATION_UNIT_LABELS[data.unit]}`, edit: signed ? undefined : {
        value: number, unit: data.unit, valuePath: [...path, "value", key], unitPath: [...path, "unit"], integer: key === "integer",
      } };
    }
    return { text: `${text} ${DURATION_UNIT_LABELS[data.unit]}` };
  }

  calendar(data: RuleJson, path: RulePath): string {
    this.fields(data, path, ["timeZoneId", "locationId", "daysOfWeek", "year", "month", "day", "reference", "offset"]);
    const parts: string[] = [];
    if (data.daysOfWeek !== undefined) {
      if (Array.isArray(data.daysOfWeek) && data.daysOfWeek.length && data.daysOfWeek.every(d => typeof d === "string" && Object.hasOwn(DAYS, d))) {
        const days = [...new Set(data.daysOfWeek as string[])];
        parts.push(days.length === 7 ? "매일" : `${days.map(d => DAYS[d]).join("·")}요일`);
      } else {
        this.issue([...path, "daysOfWeek"], "shape", "요일 값을 확인하세요.");
        parts.push(`요일 ${json(data.daysOfWeek)}`);
      }
    }
    for (const [key, unit] of [["year", "년"], ["month", "월"], ["day", "일"]]) {
      if (data[key] !== undefined) parts.push(`${json(data[key])}${unit}`);
    }
    if (data.reference !== undefined) {
      if (typeof data.reference === "string" && Object.hasOwn(REFERENCES, data.reference)) parts.push(REFERENCES[data.reference]!);
      else { parts.push(`기준 ${json(data.reference)}`); this.issue([...path, "reference"], "shape", "시간 기준 값을 확인하세요."); }
    }
    if (data.offset !== undefined) {
      const offset = this.interval(data.offset, [...path, "offset"], true);
      if (!offset) this.issue([...path, "offset"], "shape", "기준 시각과의 차이를 확인하세요.");
      parts.push(`오프셋 ${offset?.text ?? json(data.offset)}`);
    }
    // Only resolve an unambiguous clock within the same day. Preserve the
    // original reference/offset text and never guess location or time zone.
    if (["Midnight", "Noon"].includes(String(data.reference)) && object(data.offset) && object(data.offset.value)) {
      const amount = data.offset.value.integer ?? data.offset.value.decimal;
      const multipliers: Record<string, number> = { Second: 1, Minute: 60, Hour: 3600 };
      const multiplier = typeof data.offset.unit === "string" && Object.hasOwn(multipliers, data.offset.unit) ? multipliers[data.offset.unit] : undefined;
      if (typeof amount === "number" && multiplier) {
        const seconds = (data.reference === "Noon" ? 43200 : 0) + amount * multiplier;
        if (Number.isSafeInteger(seconds) && seconds >= 0 && seconds < 86400) {
          const pad = (n: number) => String(n).padStart(2, "0");
          parts.unshift(`${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}${seconds % 60 ? `:${pad(seconds % 60)}` : ""}`);
        }
      }
    }
    if (data.timeZoneId !== undefined) parts.push(`시간대 ${json(data.timeZoneId)}`);
    if (data.locationId !== undefined) parts.push(`장소 ${json(data.locationId)}`);
    if (!parts.length) this.issue(path, "shape", "날짜·시간 정보가 비어 있습니다.");
    return parts.join(" · ") || "날짜·시간 원문 확인";
  }

  unknownCondition(path: RulePath, key?: string, kind: RecognitionIssue["kind"] = "shape"): RuleCondition {
    this.issue(path, kind, kind === "unsupported" ? "지원하지 않는 항목 · 조건 상세를 확인하세요." : "형식 확인 필요 · 조건 상세를 확인하세요.");
    return { kind: "unknown", title: key ? `조건 상세 · ${key}` : "조건 상세", path, summary: "원래 설정 유지 · 읽기 전용" };
  }

  term(operand: JsonValue | undefined, text: string) {
    if (!object(operand) || !object(operand.device)) return { text };
    const device = operand.device;
    const iconTargets = Array.isArray(device.devices) ? device.devices.filter((id): id is string => typeof id === "string")
      .map(deviceId => ({deviceId, componentId: typeof device.component === "string" ? device.component : "main"})) : [];
    // Preserve uncommon qualifiers together in the existing complete operand label.
    if (device.path !== undefined || device.aggregation !== undefined) return { text, iconTargets };
    const attributeName = attributeLabel(device.capability,device.attribute) ?? String(device.attribute);
    const component = typeof device.component === "string" && device.component !== "main" ? componentLabel(device.component) : "";
    const deviceName = [this.devices(device.devices), component].filter(Boolean).join(" · ");
    return {
      text: `${deviceName} · ${attributeName}`, deviceName, attributeName, iconTargets,
      detail: `${device.capability}.${device.attribute}`,
      trigger: device.trigger === undefined ? undefined : typeof device.trigger === "string" ? device.trigger : json(device.trigger),
    };
  }

  conditions(data: JsonValue | undefined, path: RulePath, extra: string[] = [], depth = 0): RuleCondition[] {
    if (!object(data) || depth > 64) return [this.unknownCondition(path)];
    const issueCount = this.issues.length;
    const candidates = Object.keys(data).filter(k => !META.includes(k) && !extra.includes(k));
    const keys = candidates.filter(k => CONDITIONS.includes(k));
    if (keys.length !== 1) return [this.unknownCondition(candidates.length === 1 ? [...path, candidates[0]!] : path, candidates.join(" + "), keys.length ? "shape" : "unsupported")];
    const key = keys[0]!;
    this.fields(data, path, [key, ...extra]);
    if (data.type !== undefined && data.type !== key) return [this.unknownCondition(path, key)];
    const value = data[key];
    const p = [...path, key];
    if (key === "and" || key === "or") {
      if (!Array.isArray(value) || !value.length) return [this.unknownCondition(p, key)];
      return [{ kind: "group", title: key === "and" ? "모두 충족" : "하나 이상 충족", path: p,
        children: value.flatMap((v, i) => this.conditions(v, [...p, i], [], depth + 1)) }];
    }
    if (key === "not") return [{ kind: "group", title: "조건 불충족 시", path: p, children: this.conditions(value, p, [], depth + 1) }];
    if (key === "changes" || key === "remains") {
      if (!object(value)) return [this.unknownCondition(p, key)];
      const duration = key === "remains" ? this.interval(value.duration, [...p, "duration"]) : undefined;
      if (key === "remains" && !duration) return [this.unknownCondition(p, key)];
      if (value.operand !== undefined) {
        this.fields(value, p, key === "remains" ? ["operand", "duration"] : ["operand"]);
        if (CONDITIONS.some(k => Object.hasOwn(value, k))) return [this.unknownCondition(p, key)];
        const text = this.operand(value.operand, [...p, "operand"]);
        if (text === undefined) return [this.unknownCondition(p, key)];
        return [{ kind: "comparison", title: key === "changes" ? "값이 바뀔 때" : "값이 유지될 때", path: p,
          duration: this.issues.length === issueCount ? duration?.edit : undefined,
          terms: [this.term(value.operand, text)], qualifier: duration?.text, summary: `${text}${duration ? ` · ${duration.text}` : ""}` }];
      }
      const children = this.conditions(value, p, duration ? ["duration"] : [], depth + 1);
      return [{ kind: "group", title: key === "changes" ? "해당 상태로 바뀔 때만" : "해당 상태가 유지될 때", path: p, children,
        duration: this.issues.length === issueCount ? duration?.edit : undefined, summary: duration?.text }];
    }
    if (!object(value)) return [this.unknownCondition(p, key)];
    const operandKeys = key === "between" ? ["value", "start", "end"] : ["left", "right"];
    this.fields(value, p, [...operandKeys, "aggregation"]);
    const values = operandKeys.map(k => this.operand(value[k], [...p, k]));
    if (values.some(v => v === undefined)) return [this.unknownCondition(p, key)];
    const qualifier = value.aggregation !== undefined ? aggregationLabel(value.aggregation) : undefined;
    const literals: ConditionLiteral[] = [];
    const deviceIndex = operandKeys.findIndex(k => object(value[k]) && object(value[k].device));
    const operand = value[operandKeys[deviceIndex]];
    const device = object(operand) ? operand.device : undefined;
    if (object(operand) && Object.keys(operand).every(k => ["device","type"].includes(k)) && object(device) &&
      (key !== "between" || deviceIndex === 0) &&
      (value.aggregation === undefined || value.aggregation === "Any" || value.aggregation === "All") &&
      Object.keys(value).every(k => operandKeys.includes(k) || META.includes(k) || k === "aggregation") &&
      Object.keys(device).every(k => ["component","devices","capability","attribute","trigger"].includes(k)) &&
      typeof device.capability === "string" && typeof device.attribute === "string" &&
      (device.component === undefined || typeof device.component === "string") &&
      Array.isArray(device.devices) && device.devices.length && device.devices.every(v => typeof v === "string" && v)) {
      operandKeys.forEach((k,i) => {
        if (i === deviceIndex || decodeOperand(value[k]) === undefined) return;
        literals.push({ path:[...p,k],term:i,deviceIds:device.devices as string[],component:typeof device.component === "string" ? device.component : "main",
          capability:device.capability as string,attribute:device.attribute as string,
          subject:this.term(operand,values[deviceIndex]!).text, label:k === "start" ? "시작값" : k === "end" ? "끝값" : "기준값" });
      });
    }
    return [{ kind: "comparison", title: key === "between" ? "범위 비교" : "값 비교", path: p,
      ...(literals.length ? { literals } : {}),
      terms: operandKeys.map((k, index) => this.term(value[k], values[index]!)),
      operator: key === "between" ? "범위" : COMPARISONS[key], qualifier,
      summary: (key === "between" ? `${values[0]} · ${values[1]} ~ ${values[2]}` : `${values[0]} ${COMPARISONS[key]} ${values[1]}`) + (qualifier ? ` · ${qualifier}` : "") }];
  }

  unknownAction(path: RulePath, key?: string, kind: RecognitionIssue["kind"] = "shape"): RuleCard {
    this.issue(path, kind, kind === "unsupported" ? "지원하지 않는 항목 · 동작 상세를 확인하세요." : "형식 확인 필요 · 동작 상세를 확인하세요.");
    return { kind: "unknown", title: key ? `동작 상세 · ${key}` : "동작 상세", path, summary: "원래 설정 유지 · 읽기 전용", readOnly: true };
  }

  actions(data: JsonValue | undefined, path: RulePath, depth = 0): RuleCard[] {
    if (data === undefined) return [];
    if (!Array.isArray(data) || depth > 64) return [this.unknownAction(path)];
    return data.map((v, i) => this.action(v, [...path, i], depth));
  }

  action(action: JsonValue, path: RulePath, depth: number): RuleCard {
    if (!object(action)) return this.unknownAction(path);
    const keys = actionKeys(action);
    if (keys.length !== 1) return this.unknownAction(path, keys.join(" + "));
    const key = keys[0]!;
    if (!ACTIONS.includes(key)) return this.unknownAction(path, key, "unsupported");
    if (action.type !== undefined && action.type !== key) return this.unknownAction(path, key);
    const data = action[key];
    if (!object(data)) return this.unknownAction(path, key);
    const p = [...path, key];
    this.fields(action, path, [key, "actionId", ...(key === "group" ? ["parallel"] : [])]);
    if (key === "if") {
      const yes = readBranch(data, "then");
      const no = readBranch(data, "else");
      this.sequences(data, p, ["then", "else"]);
      // A..Z, AA..; membership labels identify decisions, never execution order.
      let number = ++this.decisions;
      let decision = "";
      while (number > 0) {
        number--;
        decision = String.fromCharCode(65 + number % 26) + decision;
        number = Math.floor(number / 26);
      }
      return { kind: "if", title: "만약", path, decision,
        conditions: this.conditions(data, p, ["then", "else", "sequence", "parallel"]),
        then: this.actions(yes.value, [...path, ...yes.path], depth + 1),
        else: this.actions(no.value, [...path, ...no.path], depth + 1),
        thenSequence: this.sequence(this.seq(data, "then"), [...p, "sequence", "then"], data.parallel),
        elseSequence: this.sequence(this.seq(data, "else"), [...p, "sequence", "else"], data.parallel) };
    }
    if (key === "group" || key === "every") {
      this.fields(data, p, key === "group" ? ["actions", "sequence", "parallel"] : ["interval", "specific", "actions", "sequence"]);
      this.sequences(data, p, ["actions"]);
      if (!Array.isArray(data.actions)) return this.unknownAction(path, key);
      let summary: string | undefined;
      if (key === "every") {
        if ((data.interval !== undefined) === (data.specific !== undefined)) this.issue(p, "shape", "반복 간격 또는 지정 일정 중 하나가 필요합니다.");
        if (data.interval !== undefined) {
          const interval = this.interval(data.interval, [...p, "interval"]);
          summary = interval ? `${interval.text}마다` : `반복 간격 ${json(data.interval)}`;
          if (!interval) this.issue([...p, "interval"], "shape", "반복 간격을 해석하지 못했습니다.");
        }
        if (data.specific !== undefined) {
          if (object(data.specific)) summary = this.calendar(data.specific, [...p, "specific"]);
          else this.issue([...p, "specific"], "shape", "일정 객체가 필요합니다.");
        }
      }
      return { kind: key, title: key === "group" ? "동작 묶음" : scheduleTitle(data), path, summary,
        cards: this.actions(data.actions, [...p, "actions"], depth + 1),
        sequence: this.sequence(this.seq(data, "actions"), [...p, "sequence", "actions"], data.parallel ?? (key === "group" ? action.parallel : undefined)) };
    }
    if (key === "sleep") {
      this.fields(data, p, ["duration"]);
      const duration = this.interval(data.duration, [...p, "duration"]);
      return duration ? { kind: "sleep", title: "대기", path, summary: duration.text, duration: duration.edit } : this.unknownAction(path, key);
    }
    if (key === "location") {
      this.fields(data, p, ["locationId", "mode"]);
      if (typeof data.mode !== "string") return this.unknownAction(path, key);
      return { kind: "location", title: "장소 모드 변경", path, readOnly: true, summary: `${data.locationId === undefined ? "현재 장소" : json(data.locationId)} · ${data.mode}` };
    }
    this.fields(data, p, ["devices", "commands", "sequence"]);
    this.sequences(data, p, ["commands", "devices"]);
    const devices = this.devices(data.devices);
    if (!devices || !Array.isArray(data.commands) || !data.commands.length) return this.unknownAction(path, key);
    const commands: string[] = [];
    const commandDisplays: RuleCommandDisplay[] = [];
    const executeInputs: ExecuteInput[] = [];
    for (let i = 0; i < data.commands.length; i++) {
      const command = data.commands[i];
      const cp = [...p, "commands", i];
      if (!object(command) || typeof command.capability !== "string" || typeof command.command !== "string") return this.unknownAction(path, key);
      this.fields(command, cp, ["component", "capability", "command", "arguments"]);
      if (command.component !== undefined && typeof command.component !== "string") this.issue([...cp, "component"], "shape", "구성 요소 (component) 값을 확인하세요.");
      const code = `${command.capability}.${command.command}`;
      const component = command.component !== undefined && command.component !== "main"
        ? `${typeof command.component === "string" ? componentLabel(command.component) : json(command.component)} · ` : "";
      const name = commandLabel(command.capability, command.command);
      const title = code === "switch.on" || code === "switch.off" ? `${name} (${code})` : code;
      if (command.arguments !== undefined && !Array.isArray(command.arguments)) this.issue([...cp, "arguments"], "shape", "동작의 설정값 배열을 확인하세요.");
      // Command payloads are intentionally rendered verbatim, never parsed as actions.
      const args = Array.isArray(command.arguments) && !command.arguments.length ? "" : command.arguments !== undefined ? ` · 설정값 ${json(command.arguments)}` : "";
      commands.push(`${component}${title}${args}`);
      commandDisplays.push({ path: cp, title, name, code,
        component: typeof command.component === "string" ? command.component : undefined,
        argumentsPath: command.arguments === undefined ? undefined : [...cp, "arguments"],
        argumentCount: Array.isArray(command.arguments) ? command.arguments.length : undefined,
      });
      if (command.capability === "execute" && command.command === "execute" && Array.isArray(command.arguments)) {
        executeInputs.push({ path: [...cp, "arguments"], label: data.commands.length === 1 ? "execute 동작 설정" : `동작 ${i + 1} · execute 동작 설정` });
      }
    }
    const cs = visibleSequence(this.sequence(this.seq(data, "commands"), [...p, "sequence", "commands"]), data.commands);
    const ds = visibleSequence(this.sequence(this.seq(data, "devices"), [...p, "sequence", "devices"]), Array.isArray(data.devices) ? data.devices : undefined);
    const sequence = [cs && `동작을 ${cs}`, ds && `기기를 ${ds}`].filter(Boolean).join(" · ");
    return { kind: "command", title: "기기 명령", path, summary: `${devices} · ${commands.join(" / ")}${sequence ? ` · ${sequence}` : ""}`, readOnly: !executeInputs.length, executeInputs,
      commandDevices: devices, commands: commandDisplays, sequence: sequence || undefined };
  }

  project(rule: RuleJson): RuleProjection {
    this.fields(rule, [], ["name", "actions", "sequence", "parallel", "timeZoneId"], [...META, "locationId", "ownerType", "ownerId", "dateCreated", "dateUpdated", "dateExecuted", "status", "executionLocation", "creator", "installSource"]);
    this.sequences(rule, [], ["actions"]);
    const cards = this.actions(own(rule, "actions"), ["actions"]);
    const sequence = this.sequence(this.seq(rule, "actions"), ["sequence", "actions"], own(rule, "parallel"));
    return { name: typeof rule.name === "string" ? rule.name : "이름 없는 Rule", namePath: typeof rule.name === "string" ? ["name"] : null,
      cards, sequence, timeZone: rule.timeZoneId === undefined ? undefined : json(rule.timeZoneId), issues: this.issues };
  }
}

export function projectRule(rule: RuleJson, options: { deviceNames?: Names } = {}): RuleProjection {
  return new Reader(options.deviceNames ?? {}).project(rule);
}
