import {
  DURATION_UNIT_LABELS, type RuleCard, type RuleDifference, type RuleDuration, type RulePath
} from "../editor/draft-model.ts";
import type { PreviewResult } from "../../../worker/src/mcp-beta/contract.ts";

type Wait = { duration: RuleDuration; next?: RuleCard };

// The first iteration can identify a single wait. Never use an old array index
// as an instruction to the model, or silently omit edits to a second wait.
export function singleWait(cards: RuleCard[]): Wait | undefined {
  const waits: Wait[] = [];
  function visit(nodes: RuleCard[]) {
    nodes.forEach((node, index) => {
      if (node.kind === "sleep" && node.duration) {
        waits.push({ duration: node.duration, next: nodes[index + 1] });
      }
      for (const group of [node.cards, node.then, node.else]) if (group) visit(group);
    });
  }
  visit(cards);
  return waits.length === 1 ? waits[0] : undefined;
}

function label(value: unknown) {
  if (typeof value !== "string") return "";
  const name = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").replace(/[‘’]/gu, "'").trim();
  return name && name.length <= 80 ? `‘${name}’` : "";
}

export function durationEdit(result: PreviewResult, wait: Wait, changes: RuleDifference[]) {
  const { checked, target, devices } = result;
  const { duration: { valuePath, unitPath, value, unit, integer }, next } = wait;
  if (!changes.length) return;
  const matches = (path: RulePath, other: RulePath) =>
    path.length === other.length && path.every((part, i) => part === other[i]);
  let after: unknown = value;
  let afterUnit: unknown = unit;
  for (const change of changes) {
    if (matches(change.path, valuePath) && change.before === value) after = change.after;
    else if (matches(change.path, unitPath) && change.before === unit) afterUnit = change.after;
    else return;
  }
  if (typeof after !== "number" || !Number.isFinite(after) || after < 0 || after > Number.MAX_SAFE_INTEGER ||
      (integer && !Number.isInteger(after)) ||
      typeof afterUnit !== "string" || !Object.hasOwn(DURATION_UNIT_LABELS, afterUnit)) return;

  const location = label(target.locationName);
  const rule = label(checked.name) || "이 카드의";
  const branches = valuePath.filter(p => p === "then" || p === "else")
    .map(p => p === "then" ? "조건 충족" : "아니면").join(" → ");
  // Use a known display label only. Raw command arguments and device IDs
  // may appear in generic summaries and must stay out of the user message.
  const command = next?.commands?.length === 1 ? next.commands[0] : undefined;
  const device = devices.find(d => d.label === next?.commandDevices);
  const component = command?.component;
  // A switch on a component need not power off the whole appliance.
  // Omit the target phrase if the component cannot be identified safely.
  const part = device?.components?.find(c => c.componentId === component)?.componentId;
  const caption = !component || component === "main" ? label(device?.label)
    : part && /^[\p{L}\d_-]{1,32}$/u.test(part)
      ? label(`${device?.label} · ${part.toLowerCase() === "icemaker" ? "아이스메이커" : part}`) : "";
  const step = caption && command?.code === "switch.off"
    ? `${caption} 끄기 전 ` : branches ? `‘${branches}’ 분기의 ` : "";
  const beforeText = `${value}${DURATION_UNIT_LABELS[unit]}`;
  const afterText = `${after}${DURATION_UNIT_LABELS[afterUnit]}`;
  const particle = /[초주일월]$/.test(afterText) ? "로" : "으로";
  const ending = /[초주]$/.test(beforeText) ? "였습니다" : "이었습니다";
  const subject = `${location ? location + "의 " : ""}${rule} 룰`;
  const request = `${subject}에서 ${step}대기시간만 ${afterText}${particle} 바꿔 주세요. ` +
    `이 카드에서는 ${beforeText}${ending}. 나머지는 대화의 최신 수정안대로 유지하고 다시 검사해 주세요. ` +
    "같은 대기를 찾을 수 없거나 모호하면 먼저 물어봐 주세요.";
  return {
    request,
    summary: `${subject} · ${step}대기시간 ${beforeText} → ${afterText}`
  };
}

export function durationRequest(result: PreviewResult, wait: Wait, changes: RuleDifference[]): string | undefined {
  return durationEdit(result, wait, changes)?.request;
}
