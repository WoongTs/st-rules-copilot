import { isRuleResponseField, stableJson } from "./editor/apply-contract";

type RecordValue = Record<string, unknown>;
function record(value: unknown): value is RecordValue {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function ruleRecord(body: unknown): RecordValue {
  if (!record(body)) return {};
  return record(body.rule) ? body.rule : body;
}

export function returnedRuleId(body: unknown, locationId: string): string | null {
  const rule = ruleRecord(body);
  const id = rule.id ?? rule.ruleId;
  if (typeof id !== "string" || !id.trim() ||
      (rule.ruleId !== undefined && rule.ruleId !== id) ||
      (rule.locationId !== undefined && rule.locationId !== locationId)) return null;
  return id;
}

// SmartThings can omit an empty arguments array. Only visit actual command
// entries, never arbitrary data in a manufacturer's map or command arguments.
function normalizeActions(actions: unknown, depth = 0): void {
  if (!Array.isArray(actions) || depth > 80) return;
  for (const action of actions) {
    if (!record(action)) continue;
    if (record(action.command) && Array.isArray(action.command.commands)) {
      for (const command of action.command.commands) {
        if (record(command) && typeof command.command === "string" &&
            Array.isArray(command.arguments) && command.arguments.length === 0) {
          delete command.arguments;
        }
      }
    }
    if (record(action.if)) {
      normalizeActions(action.if.then, depth + 1);
      normalizeActions(action.if.else, depth + 1);
    }
    if (record(action.every)) normalizeActions(action.every.actions, depth + 1);
    if (record(action.group)) normalizeActions(action.group.actions, depth + 1);
  }
}

function comparable(rule: RecordValue): string {
  const copy = structuredClone(rule);
  normalizeActions(copy.actions);
  return stableJson(copy);
}

export function matchesSavedRule(
  expected: RecordValue, body: unknown, locationId: string, ruleId: string
): boolean {
  if (returnedRuleId(body, locationId) !== ruleId) return false;
  const actual = Object.fromEntries(Object.entries(ruleRecord(body))
    .filter(([key]) => !isRuleResponseField(key)));
  try {
    return comparable(actual) === comparable(expected);
  } catch {
    // Keep the raw request and response available even if comparison fails.
    return false;
  }
}
