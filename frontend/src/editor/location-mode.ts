import { flowNodes } from "./condition-path.ts";
import { getRuleValue, projectRule, replaceRuleLeaf, type JsonValue, type RuleCard, type RuleCondition,
  type RuleJson, type RulePath } from "./draft-model.ts";
import { decodeOperand } from "./operand.ts";

export type Mode = { id: string; name: string };
export type ReadModes = (locationId: string, signal: AbortSignal) => Promise<Mode[]>;
export type ModeSource = { path: RulePath; mode: string; locationId?: string; action: boolean; trigger?: string };

const record = (v: JsonValue | undefined): v is RuleJson => !!v && typeof v === "object" && !Array.isArray(v);
const named = (v: JsonValue | undefined): v is string => typeof v === "string" && !!v.trim();

// Restrict the picker to explicit mode commands and equality with a Mode operand.
export function modeSource(rule: RuleJson, node: RuleCard | RuleCondition): ModeSource | undefined {
  if (node.kind === "location") {
    const path = [...node.path, "location"];
    const action = getRuleValue(rule, path);
    if (!record(action) || !named(action.mode) || (action.locationId !== undefined && !named(action.locationId)) ||
        Object.keys(action).some(k => !["mode", "locationId", "id", "metadata"].includes(k))) return;
    return { path: [...path, "mode"], mode: action.mode, locationId: action.locationId, action: true };
  }
  if (node.kind !== "comparison" || node.path.at(-1) !== "equals") return;
  const pair = getRuleValue(rule, node.path);
  if (!record(pair) || Object.keys(pair).some(k => !["left", "right", "id", "metadata"].includes(k))) return;
  const side = record(pair.left) && record(pair.left.location) ? "left" : "right";
  const opposite = side === "left" ? "right" : "left";
  const ref = pair[side];
  const mode = decodeOperand(pair[opposite]);
  if (!record(ref) || !record(ref.location) || ref.location.attribute !== "Mode" || !named(mode) ||
      Object.keys(ref).some(k => k !== "type" && k !== "location") ||
      Object.keys(ref.location).some(k => !["attribute", "trigger", "locationId"].includes(k))) return;
  const { locationId, trigger } = ref.location;
  if (locationId !== undefined && !named(locationId) ||
      trigger !== undefined && (typeof trigger !== "string" || !["Auto", "Always", "Never"].includes(trigger))) return;
  return { path: [...node.path, opposite, "string"], mode, locationId, trigger, action: false };
}

function* modeSources(rule: RuleJson) {
  for (const node of flowNodes(projectRule(rule).cards)) {
    const source = modeSource(rule, node);
    if (source) yield source;
  }
}

export function referencedModes(rule: RuleJson, active: string, locationId: string) {
  const ids = new Set<string>();
  for (const source of modeSources(rule)) if ((source.locationId ?? active) === locationId) ids.add(source.mode);
  return [...ids];
}

export function replaceMode(rule: RuleJson, opened: RuleJson, path: RulePath, mode: string) {
  if (rule !== opened) throw new Error("초안이 변경되었습니다. 장소 모드를 다시 여세요.");
  if (![...modeSources(rule)].some(s => s.path.length === path.length && s.path.every((k, i) => path[i] === k)))
    throw new Error("장소 모드를 바꿀 수 없는 항목입니다.");
  if (getRuleValue(rule, path) === mode) return rule;
  if (typeof mode !== "string" || !mode || /[\s\p{Cc}\p{Cf}]/u.test(mode)) throw new Error("공백 없이 모드 ID를 입력하세요.");
  return replaceRuleLeaf(rule, path, mode);
}
