import type { RuleJson } from "../../../frontend/src/editor/rule-types";

export type ReviewState = "prepared" | "applying" | "updated" | "rejected" | "uncertain" | "reconciled" | "invalidated";
export interface ApplyWriteResult {
  ok: boolean;
  executionStatus: string;
  request: unknown;
  response: { status: number; body: unknown } | null;
  readback: { confirmed: boolean; status: number; body: unknown } | null;
}
export interface ApplyReview {
  id: string;
  locationId: string;
  ruleId: string;
  expiresAt: number;
  before: RuleJson;
  ruleJson: RuleJson;
  state: ReviewState;
  message: string;
  result?: ApplyWriteResult;
  currentRule?: RuleJson;
}

// Preserve nested syntax verbatim; only known response-only top-level fields are omitted.
const writable = new Set(["name", "actions", "sequence", "timeZoneId"]);
const responseOnly = new Set(["id", "ruleId", "locationId", "status", "ownerType", "ownerId", "dateCreated", "dateUpdated", "dateExecuted", "executionLocation", "creator", "installSource"]);
export function isRuleResponseField(key: string): boolean {
  return responseOnly.has(key);
}
export function ruleRequest(rule: RuleJson): RuleJson {
  const result: RuleJson = {};
  for (const [key, value] of Object.entries(rule)) {
    if (writable.has(key)) result[key] = value;
    else if (!isRuleResponseField(key)) throw new Error(`지원 여부를 확인하지 못한 최상위 필드(${key})가 있어 적용을 중단했습니다.`);
  }
  return result;
}

export function stableJson(value: unknown, depth = 0): string {
  if (depth > 80) throw new Error("Rule 구조가 너무 깊습니다.");
  if (Array.isArray(value)) return `[${value.map(v => stableJson(v, depth + 1)).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${JSON.stringify(k)}:${stableJson(v,depth+1)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

// Runtime-only fields may change while a Rule executes; editable content and enable state must not.
export function sourceSignature(rule: RuleJson): string {
  return stableJson({ rule: ruleRequest(rule), status: rule.status ?? null });
}
