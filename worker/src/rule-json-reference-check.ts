import { actionKeys, branchKeys, isBranchKey, readBranch, type BranchKey } from "./rule-structure.ts";
import type { DeviceSummary, LocationSummary, SmartThingsRuleJson } from "./types";

type UnknownRecord = Record<string, unknown>;

export type RuleJsonCandidate = SmartThingsRuleJson;

export interface RuleJsonReferenceCheckInput {
  locationId: string;
  ruleJson: RuleJsonCandidate;
}

export interface RuleJsonReferenceCheckContext {
  locations: LocationSummary[];
  devices: DeviceSummary[];
  /** Only true for a complete device inventory already read for existing checks. */
  devicesComplete?: boolean;
  locationsComplete?: boolean;
}

export interface RuleJsonReferenceCheckResponse {
  messageForUser: string;
  referencesOk: boolean;
  errors: RuleJsonReferenceCheckIssue[];
  /** Internal only. Tool adapters render advice as text, never as errors. */
  advice: RuleAdvice[];
}

export interface RuleAdvice {
  code: "CHECK_TOGGLE_TARGET" | "CHECK_DATETIME_LOCATION" | "MISSING_OPERAND" |
    "INVALID_TRIGGER" | "EXPECTED_ACTION_ARRAY" | "INVALID_LITERAL_TYPE" | "INVALID_INTERVAL_UNIT" | "MISPLACED_BRANCH" |
    "CHANGE_DEVICE" | "CHANGE_COMPARISON" | "NUMBER_OPERAND";
  suggestedPath?: string;
  path: string;
}

export interface RuleJsonReferenceCheckIssue {
  code: string;
  message: string;
  path: string;
}

export interface RuleJsonReferenceScan {
  errors: RuleJsonReferenceCheckIssue[];
  advice: RuleAdvice[];
  locationReferences: LocationReference[];
  deviceReferences: DeviceReference[];
  toggleReferences: DeviceReference[];
  datetimeReferences: LocationReference[];
}

interface LocationReference {
  locationId: string;
  path: string;
}

interface DeviceReference {
  deviceIds: IndexedString[];
  deviceIdsPath: string;
  component?: string;
  componentPath: string;
  capability?: string;
  capabilityPath: string;
}

interface IndexedString {
  value: string;
  index: number;
}

const MAX_SCAN_NODES = 2000;
const MAX_REFERENCES = 200;
const MAX_ADVICE = 20;

// Track the context of known constructs without making it an allowlist.
// Unknown branches still receive the original recursive reference checks.
type Role = "rule" | "actions" | "action" | "if" | "conditions" | "condition" | "state"
  | "comparison" | "between" | "command" | "commands" | "invocation" | "operands"
  | "operand" | "map" | "array" | "group" | "every" | "sleep" | "interval"
  | "time" | "datetime" | "device" | "location" | "unknown";

const comparisons = new Set(["equals", "lessThan", "greaterThan", "lessThanOrEquals", "greaterThanOrEquals"]);
const intervalUnits = new Set(["Second", "Minute", "Hour", "Day", "Week", "Month", "Year"]);

function itemRole(role: Role): Role {
  switch (role) {
    case "actions": return "action";
    case "conditions": return "condition";
    case "commands": return "invocation";
    case "operands": return "operand";
    default: return "unknown";
  }
}

function childRole(role: Role, key: string): Role {
  switch (role) {
    case "rule":
    case "group": return key === "actions" ? "actions" : "unknown";
    case "action":
      if (key === "if" || key === "every" || key === "command" || key === "sleep") return key;
      if (key === "group" || key === "limit") return "group";
      break;
    case "if":
    case "condition":
    case "state":
      if (role === "if" && isBranchKey(key)) return "actions";
      if (role === "state" && key === "duration") return "interval";
      if (role === "state" && key === "operand") return "operand";
      if (key === "and" || key === "or") return "conditions";
      if (key === "not") return "condition";
      if (key === "changes" || key === "remains" || key === "was") return "state";
      if (key === "between") return "between";
      if (comparisons.has(key)) return "comparison";
      break;
    case "comparison": return key === "left" || key === "right" ? "operand" : "unknown";
    case "between": return ["value", "start", "end"].includes(key) ? "operand" : "unknown";
    case "command": return key === "commands" ? "commands" : "unknown";
    case "invocation": return key === "arguments" ? "operands" : "unknown";
    case "operand":
      if (key === "array" || key === "map" || key === "time" || key === "datetime" ||
          key === "device" || key === "location") return key;
      break;
    case "array": return key === "operands" ? "operands" : "unknown";
    case "map": return "operand";
    case "every":
      if (key === "actions") return "actions";
      if (key === "specific") return "datetime";
      if (key === "interval") return "interval";
      break;
    case "sleep": return key === "duration" ? "interval" : "unknown";
    case "datetime":
    case "time": return key === "offset" ? "interval" : "unknown";
    case "interval": return key === "value" ? "operand" : "unknown";
  }
  return "unknown";
}

// Only suggest a move if a single known condition owns every stray branch.
// Use the scan's existing condition vocabulary and the GUI's branch reads.
function outsideBranches(action: UnknownRecord): BranchKey[] {
  const condition = action.if;
  if (!isRecord(condition) || (action.type !== undefined && action.type !== "if")) return [];
  const siblings = actionKeys(action).filter(key => key !== "if");
  if (!siblings.length || !siblings.every(isBranchKey)) return [];
  const keys = actionKeys(condition).filter(key => !isBranchKey(key));
  if (keys.length !== 1 || childRole("condition", keys[0]) === "unknown") return [];
  return siblings.every(key => Array.isArray(action[key]) && readBranch(condition, key).shape === "absent")
    ? siblings : [];
}

// Inspect only explicit fields in known positions. Nothing here participates
// in the decision to allow a review or changes the candidate JSON.
function collectAdvice(role: Role, value: UnknownRecord, path: string, scan: RuleJsonReferenceScan): void {
  if (role === "action" && isRecord(value.toggle) && scan.toggleReferences.length < MAX_REFERENCES) {
    const target = deviceReference(value.toggle, `${path}.toggle`);
    if (target.deviceIds.length) scan.toggleReferences.push(target);
  }
  if (role === "datetime" && scan.datetimeReferences.length < MAX_REFERENCES) {
    const locationId = stringValue(value.locationId);
    if (locationId) scan.datetimeReferences.push({ locationId, path: `${path}.locationId` });
  }
  if (scan.advice.length >= MAX_ADVICE) return;
  switch (role) {
    case "action":
      for (const key of outsideBranches(value)) {
        if (scan.advice.length >= MAX_ADVICE) break;
        scan.advice.push({ code: "MISPLACED_BRANCH", path: `${path}.${key}`,
          suggestedPath: `${path}.if.${key}` });
      }
      break;
    case "comparison":
      for (const key of ["left", "right"]) {
        if (!Object.hasOwn(value, key)) {
          scan.advice.push({ code: "MISSING_OPERAND", path: `${path}.${key}` });
          break;
        }
      }
      break;
    case "if":
      for (const key of branchKeys) {
        if (readBranch(value, key).shape === "invalid" && scan.advice.length < MAX_ADVICE) {
          scan.advice.push({ code: "EXPECTED_ACTION_ARRAY", path: `${path}.${key}` });
        }
      }
      break;
    case "device":
    case "location":
      if (Object.hasOwn(value, "trigger") &&
          (typeof value.trigger !== "string" || !["Auto", "Always", "Never"].includes(value.trigger))) {
        scan.advice.push({ code: "INVALID_TRIGGER", path: `${path}.trigger` });
      }
      break;
    case "interval":
      if (typeof value.unit === "string" && !intervalUnits.has(value.unit)) {
        scan.advice.push({ code: "INVALID_INTERVAL_UNIT", path: `${path}.unit` });
      }
      break;
    case "operand": {
      // Multi-key operands can carry vendor metadata or another representation.
      const keys = Object.keys(value);
      if (keys.length !== 1) break;
      const key = keys[0];
      const literal = value[key];
      if (key === "number" && Number.isFinite(literal)) {
        scan.advice.push({ code: "NUMBER_OPERAND", path: path + ".number" });
      }
      if ((key === "integer" && !Number.isInteger(literal)) ||
          (key === "decimal" && !Number.isFinite(literal)) ||
          (key === "boolean" && typeof literal !== "boolean") ||
          (key === "string" && typeof literal !== "string")) {
        scan.advice.push({ code: "INVALID_LITERAL_TYPE", path: `${path}.${key}` });
      }
      break;
    }
  }
  if ((role === "if" || role === "condition") && isRecord(value.changes) && scan.advice.length < MAX_ADVICE) {
    const change = value.changes;
    const keys = Object.keys(change).filter(key => key !== "id");
    if (keys.length !== 1) return;
    if (keys[0] === "device" && isRecord(change.device) && Array.isArray(change.device.devices)) {
      scan.advice.push({ code: "CHANGE_DEVICE", path: path + ".changes.device" });
    }
    const operand = change.operand;
    if (keys[0] === "operand" && isRecord(operand) && Object.keys(operand).length === 2 &&
        Object.hasOwn(operand, "left") && Object.hasOwn(operand, "right")) {
      scan.advice.push({ code: "CHANGE_COMPARISON", path: path + ".changes.operand" });
    }
  }
}

export function scanRuleJsonReferences(
  input: RuleJsonReferenceCheckInput
): RuleJsonReferenceScan {
  const scan: RuleJsonReferenceScan = {
    errors: [],
    advice: [],
    locationReferences: [],
    deviceReferences: [],
    toggleReferences: [],
    datetimeReferences: []
  };

  const ruleLocationId = input.ruleJson.locationId;
  if (typeof ruleLocationId === "string" && ruleLocationId !== input.locationId) {
    scan.errors.push({
      code: "LOCATION_MISMATCH",
      message: "Rule JSON의 locationId가 요청 locationId와 다릅니다.",
      path: "$.ruleJson.locationId"
    });
  }

  if (ruleLocationId !== undefined && typeof ruleLocationId !== "string") {
    scan.errors.push({
      code: "RULE_LOCATION_ID_NOT_STRING",
      message: "Rule JSON의 locationId가 있으면 string이어야 합니다.",
      path: "$.ruleJson.locationId"
    });
  }

  const stack: Array<{ value: unknown; path: string; role: Role }> = [
    { value: input.ruleJson, path: "$.ruleJson", role: "rule" }
  ];
  let visited = 0;
  let limitReported = false;

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    visited += 1;
    if (visited > MAX_SCAN_NODES) {
      scan.errors.push({
        code: "REFERENCE_CHECK_LIMIT_EXCEEDED",
        message: "Rule JSON이 너무 커서 참조 무결성 점검을 중단했습니다.",
        path: current.path
      });
      break;
    }

    const { value, path, role } = current;
    if (Array.isArray(value)) {
      const item = itemRole(role);
      for (let index = value.length - 1; index >= 0; index -= 1) {
        stack.push({ value: value[index], path: `${path}[${index}]`, role: item });
      }
      continue;
    }

    if (!isRecord(value)) {
      continue;
    }

    // A map's own keys are arbitrary data. Its values are operands and
    // remain on the stack, even if the key itself was named "device".
    if (role !== "map" && isRecord(value.device)) {
      collectDeviceOperand(value.device, `${path}.device`, scan);
      limitReported = stopIfReferenceLimitReached(scan, path, limitReported);
      if (limitReported) {
        break;
      }
    }

    if (role !== "map" && isRecord(value.location)) {
      collectLocationOperand(value.location, `${path}.location`, scan);
    }

    if (role !== "map" && isRecord(value.command)) {
      collectCommandAction(value.command, `${path}.command`, scan);
      limitReported = stopIfReferenceLimitReached(scan, path, limitReported);
      if (limitReported) {
        break;
      }
    }

    // Supplemental references never consume the existing mandatory budget
    // or make a device list request necessary.
    try {
      collectAdvice(role, value, path, scan);
    } catch {
      // An optional check must not interrupt traversal of required references.
    }

    const entries = Object.entries(value);
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, child] = entries[index];
      stack.push({ value: child, path: pathForKey(path, key), role: childRole(role, key) });
    }
  }

  return scan;
}

export function buildRuleJsonReferenceCheckResponse(
  input: RuleJsonReferenceCheckInput,
  scan: RuleJsonReferenceScan,
  context: RuleJsonReferenceCheckContext
): RuleJsonReferenceCheckResponse {
  const deviceIndex = new Map(context.devices.map(device => [device.deviceId, device]));
  const errors = checkReferences(input, scan, context, deviceIndex);
  const referencesOk = errors.length === 0;
  const advice = [...scan.advice];
  try {
    for (const location of scan.datetimeReferences) {
      if (advice.length >= MAX_ADVICE) break;
      if (location.locationId !== input.locationId) {
        advice.push({ code: "CHECK_DATETIME_LOCATION", path: location.path });
      }
    }
    if (context.devicesComplete) {
      const seen = new Set<string>();
      for (const reference of scan.toggleReferences) {
        for (const id of reference.deviceIds) {
          if (advice.length >= MAX_ADVICE) break;
          const mismatches: RuleJsonReferenceCheckIssue[] = [];
          validateDeviceReference(id, reference, deviceIndex, mismatches);
          const path = mismatches[0]?.path;
          if (path && !seen.has(path)) {
            advice.push({ code: "CHECK_TOGGLE_TARGET", path });
            seen.add(path);
          }
        }
      }
    }
  } catch {
    // Required validation above has already completed independently.
  }

  return {
    messageForUser: referencesOk
      ? "Rule JSON의 location/device/component/capability 참조 1차 점검을 통과했습니다. 아직 SmartThings Rule은 생성되지 않았습니다."
      : "Rule JSON에서 확인하지 못한 참조가 있습니다. 오류 위치와 사유를 확인하세요.",
    referencesOk,
    errors,
    advice
  };
}

function deviceReference(value: UnknownRecord, path: string): DeviceReference {
  return {
    deviceIds: indexedStringsFrom(value.devices),
    deviceIdsPath: `${path}.devices`,
    component: stringValue(value.component),
    componentPath: `${path}.component`,
    capability: stringValue(value.capability),
    capabilityPath: `${path}.capability`
  };
}

function collectDeviceOperand(
  deviceOperand: UnknownRecord,
  path: string,
  scan: RuleJsonReferenceScan
): void {
  const reference = deviceReference(deviceOperand, path);
  const { deviceIds, component, capability } = reference;

  if (deviceIds.length === 0) {
    scan.errors.push({
      code: "DEVICE_REFERENCE_REQUIRED",
      message: "device operand에는 하나 이상의 devices 항목이 필요합니다.",
      path: `${path}.devices`
    });
  }

  if (!component) {
    scan.errors.push({
      code: "DEVICE_COMPONENT_REQUIRED",
      message: "device operand에는 component가 필요합니다.",
      path: `${path}.component`
    });
  }

  if (!capability) {
    scan.errors.push({
      code: "DEVICE_CAPABILITY_REQUIRED",
      message: "device operand에는 capability가 필요합니다.",
      path: `${path}.capability`
    });
  }

  if (deviceIds.length > 0) {
    scan.deviceReferences.push(reference);
  }
}

function collectLocationOperand(
  locationOperand: UnknownRecord,
  path: string,
  scan: RuleJsonReferenceScan
): void {
  const locationId = stringValue(locationOperand.locationId);
  if (locationId) {
    scan.locationReferences.push({ locationId, path: `${path}.locationId` });
  }
}

function collectCommandAction(
  commandAction: UnknownRecord,
  path: string,
  scan: RuleJsonReferenceScan
): void {
  const deviceIds = indexedStringsFrom(commandAction.devices);
  if (deviceIds.length === 0) {
    scan.errors.push({
      code: "COMMAND_DEVICES_REQUIRED",
      message: "command action에는 하나 이상의 devices 항목이 필요합니다.",
      path: `${path}.devices`
    });
  }

  const commands = Array.isArray(commandAction.commands) ? commandAction.commands : [];
  if (commands.length === 0) {
    scan.errors.push({
      code: "COMMANDS_REQUIRED",
      message: "command action에는 하나 이상의 commands 항목이 필요합니다.",
      path: `${path}.commands`
    });
  }

  commands.forEach((command, index) => {
    const commandPath = `${path}.commands[${index}]`;
    if (!isRecord(command)) {
      scan.errors.push({
        code: "COMMAND_NOT_OBJECT",
        message: "commands 항목은 object여야 합니다.",
        path: commandPath
      });
      return;
    }

    const commandComponent = stringValue(command.component);
    const actionComponent = stringValue(commandAction.component);
    const component = commandComponent ?? actionComponent;
    const componentPath = commandComponent ? `${commandPath}.component` : `${path}.component`;
    const capability = stringValue(command.capability);
    const commandName = stringValue(command.command);

    if (!component) {
      scan.errors.push({
        code: "COMMAND_COMPONENT_REQUIRED",
        message: "command에는 component가 필요합니다.",
        path: `${commandPath}.component`
      });
    }

    if (!capability) {
      scan.errors.push({
        code: "COMMAND_CAPABILITY_REQUIRED",
        message: "command에는 capability가 필요합니다.",
        path: `${commandPath}.capability`
      });
    }

    if (!commandName) {
      scan.errors.push({
        code: "COMMAND_NAME_REQUIRED",
        message: "command에는 command 이름이 필요합니다.",
        path: `${commandPath}.command`
      });
    }

    if (deviceIds.length > 0) {
      scan.deviceReferences.push({
        deviceIds,
        deviceIdsPath: `${path}.devices`,
        component,
        componentPath,
        capability,
        capabilityPath: `${commandPath}.capability`
      });
    }
  });
}

function checkReferences(
  input: RuleJsonReferenceCheckInput,
  scan: RuleJsonReferenceScan,
  context: RuleJsonReferenceCheckContext,
  deviceIndex: Map<string, DeviceSummary>
): RuleJsonReferenceCheckIssue[] {
  const errors = [...scan.errors];
  const locationIds = new Set(context.locations.map((location) => location.locationId));

  if (!locationIds.has(input.locationId)) {
    errors.push({
      code: "UNKNOWN_LOCATION",
      message: context.locationsComplete === false
        ? "SmartThings 위치 목록을 끝까지 확인하지 못했습니다."
        : "locationId가 현재 SmartThings 연결의 위치 목록에 없습니다.",
      path: "$.locationId"
    });
  }

  for (const reference of scan.locationReferences) {
    if (reference.locationId !== input.locationId) {
      errors.push({
        code: "LOCATION_MISMATCH",
        message: "location operand의 locationId가 요청 locationId와 다릅니다.",
        path: reference.path
      });
    }
  }

  for (const reference of scan.deviceReferences) {
    for (const deviceId of reference.deviceIds) {
      validateDeviceReference(deviceId, reference, deviceIndex, errors, context.devicesComplete);
    }
  }

  return errors;
}

function validateDeviceReference(
  deviceId: IndexedString,
  reference: DeviceReference,
  deviceIndex: Map<string, DeviceSummary>,
  errors: RuleJsonReferenceCheckIssue[],
  complete = true
): void {
  const device = deviceIndex.get(deviceId.value);
  if (!device) {
    errors.push({
      code: "UNKNOWN_DEVICE",
      message: complete ? `deviceId '${deviceId.value}'를 현재 location의 SmartThings 기기 목록에서 찾지 못했습니다.`
        : "SmartThings 기기 목록을 끝까지 확인하지 못했습니다.",
      path: `${reference.deviceIdsPath}[${deviceId.index}]`
    });
    return;
  }

  if (!reference.component || !reference.capability) {
    return;
  }

  const components = componentsFor(device);
  const matchingComponent = components.find(
    (component) => component.componentId === reference.component
  );

  if (!matchingComponent) {
    errors.push({
      code: "DEVICE_COMPONENT_MISSING",
      message: complete
        ? `${device.label}에서 component '${reference.component}'를 찾지 못했습니다. 사용 가능한 component: ${components.map((component) => component.componentId).join(", ") || "없음"}.`
        : "SmartThings 기기 목록이 불완전해 컴포넌트를 확인하지 못했습니다.",
      path: reference.componentPath
    });
    return;
  }

  if (!matchingComponent.capabilities.includes(reference.capability)) {
    errors.push({
      code: "DEVICE_CAPABILITY_MISSING",
      message: complete
        ? `${device.label}의 component '${matchingComponent.componentId}'에 capability '${reference.capability}'가 없습니다. 사용 가능한 capability: ${matchingComponent.capabilities.join(", ") || "없음"}.`
        : "SmartThings 기기 목록이 불완전해 기능을 확인하지 못했습니다.",
      path: reference.capabilityPath
    });
  }
}

function componentsFor(device: DeviceSummary): Array<{
  componentId: string;
  capabilities: string[];
}> {
  if (device.components?.length) {
    return device.components;
  }

  return [{ componentId: "main", capabilities: device.capabilities }];
}

function stopIfReferenceLimitReached(
  scan: RuleJsonReferenceScan,
  path: string,
  alreadyReported: boolean
): boolean {
  if (scan.deviceReferences.length + scan.locationReferences.length <= MAX_REFERENCES) {
    return false;
  }

  if (!alreadyReported) {
    scan.errors.push({
      code: "REFERENCE_CHECK_LIMIT_EXCEEDED",
      message: "Rule JSON의 참조가 너무 많아 참조 무결성 점검을 중단했습니다.",
      path
    });
  }

  return true;
}

function indexedStringsFrom(value: unknown): IndexedString[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item, index) =>
    typeof item === "string" && item.trim().length > 0
      ? [{ value: item.trim(), index }]
      : []
  );
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function pathForKey(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/u.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;
}
