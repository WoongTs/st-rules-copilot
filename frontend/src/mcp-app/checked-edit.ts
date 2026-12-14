import { stableJson } from "../editor/apply-contract.ts";
import { sameTarget, targetRef, type PreviewRequest, type PreviewResult } from "../../../worker/src/mcp-beta/contract.ts";
import { diffRule, type RuleDifference, type RuleJson } from "../editor/draft-model.ts";
import { reviewChanges, type ReviewChange } from "../editor/review-changes.ts";
import { describeChange, executeMessage } from "../editor/editor-presentation.ts";
import { previewProjection } from "./preview-projection.ts";
import { readResult } from "./result.ts";

export type CheckAgain = (input: PreviewRequest) => Promise<{
  isError?: boolean; structuredContent?: unknown; _meta?: Record<string, unknown>;
}>;
export type CheckedEdit = ReturnType<typeof checkedEdit>;
export type DeliveryResult = "accepted" | "messageOnly" | "contextOnly" | "unsupported" | "rejected" | "unconfirmed";
export type ShareResult = {
  canMessage: boolean;
  deliver(edit: CheckedEdit): Promise<DeliveryResult>;
};
export const MAX_MESSAGE_LENGTH = 8000;

export function verifiedResult(prior: PreviewResult, draft: RuleJson,
  response: Awaited<ReturnType<CheckAgain>>) {
  const result = response.isError ? undefined : readResult(response.structuredContent, true, response._meta);
  if (!result || !sameTarget(result.target, prior.target) ||
      stableJson(result.checked) !== stableJson(draft)) return { state: "mismatch" as const };
  if (stableJson(result.original) !== stableJson(prior.original)) return { state: "stale" as const };
  return { state: "matched" as const, result };
}

// Review one edit, transmit precise paths. An operator rename is a remove/add
// pair, never a replacement of its enclosing branch. Keep weekday arrays atomic.
function messageParts(change: ReviewChange): RuleDifference[] {
  if (change.comparison) return change.comparison.parts;
  if (change.grouped !== "schedule" || change.path.at(-1) !== "specific" || !change.before || !change.after) return [change];
  const before = change.before as RuleJson, after = change.after as RuleJson;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => stableJson(before[key]) !== stableJson(after[key]) || Object.hasOwn(before, key) !== Object.hasOwn(after, key))
    .map(key => ({ path: [...change.path, key], before: before[key], after: after[key] }));
}

function oneLine(value: string) {
  return value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
}

// Keep the text transport lossless even for strings containing invisible characters or long whitespace.
function messageJson(value: unknown) {
  return JSON.stringify(value)
    .replace(/[\p{Cf}\u2028\u2029\u007f-\u009f]/gu, char => char
      .split("").map(unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")).join(""))
    .replace(/ {65,}/g, spaces => "\\u0020".repeat(spaces.length));
}

function describeDelta(prior: PreviewResult, checked: RuleJson, summary?: string, project = previewProjection(prior.devices)) {
  const direct = diffRule(prior.checked, checked);
  if (!direct.length) throw Error("No direct changes");
  const current = project(checked), previous = project(prior.checked);
  const changes = reviewChanges(direct, prior.checked, checked, previous, current);
  if (!summary) {
    const change = changes[0];
    const detail = describeChange(change, prior.checked, checked, current, previous);
    const previousText = executeMessage(change.before);
    const nextText = executeMessage(change.after);
    const label = previousText && nextText ? "실행할 문구 " + previousText.text + " → " + nextText.text
      : detail.raw ? "변경 " + changes.length + "건"
      : (detail.summary?.title ?? detail.title) + " " + (detail.summary?.before ?? detail.before) + " → " +
        (detail.summary?.after ?? detail.after);
    const title = oneLine(String(checked.name)).slice(0, 80);
    const more = changes.length > 1 && (!detail.raw || previousText && nextText) ? " 외 " + (changes.length - 1) + "건" : "";
    summary = (detail.title === "룰 이름" ? "" : title + " · ") + oneLine(label).slice(0, 160) + more;
  }
  return {
    summary: oneLine(summary),
    target: targetRef(prior.target),
    changes: changes.flatMap(messageParts).map(({ path, before, after }) => {
      // Structured clone keeps undefined keys, JSON drops them. Send identical
      // objects through both host channels even when an operator key changes.
      if (before === undefined) return { path, op: "add", after };
      if (after === undefined) return { path, op: "remove", before };
      return { path, before, after };
    })
  };
}

// Hosts without app-initiated server tools can copy a request. Never turn this
// into a success message, and do not discard changes to a second field.
export function uncheckedRequest(prior: PreviewResult, draft: RuleJson) {
  const { summary, target, changes } = describeDelta(prior, draft);
  return "카드 수정 요청 · " + summary + " · 검사 필요\n" +
    "같은 룰의 최신 초안에서 아래 항목만 바꾸고 검사해 주세요. 기존 값이나 대상이 다르면 먼저 확인해 주세요.\n" +
    messageJson({ kind: "unchecked-rule-edit", target, saved: false, changes });
}

// Compare against this card's last checked body, never the persisted original.
// Only the changed values enter the visible chat. The context carries the entire checked draft.
export function checkedEdit(prior: PreviewResult, result: PreviewResult, summary?: string,
  project?: ReturnType<typeof previewProjection>) {
  const { target, checked, check } = result;
  if (!check.referencesOk || check.errors.length || check.notices.length ||
      !sameTarget(target, prior.target) ||
      stableJson(result.original) !== stableJson(prior.original)) {
    throw Error("Unresolved preview");
  }
  const devices = new Map([...prior.devices, ...result.devices].map(d => [d.deviceId, d]));
  const change = describeDelta(prior, checked, summary, project ?? previewProjection([...devices.values()]));
  const header = "카드 편집 완료 · " + (target.draftKey ? "새 룰 · " : "") + change.summary;
  const delta = {
    kind: "checked-rule-edit", target: change.target, changes: change.changes
  };
  return { header, summary: change.summary, text: header + "\n" + messageJson(delta), context: { ...delta, saved: false, referencesOk: true, checked } };
}

export function editContext(edit: CheckedEdit, supported: { text?: object; structuredContent?: object }) {
  const structured = !!supported.structuredContent;
  return {
    ...(supported.text || !structured ? { content: [{
      type: "text" as const, text: structured ? edit.header : edit.header + "\n" + messageJson(edit.context)
    }] } : {}),
    ...(structured ? { structuredContent: edit.context } : {})
  };
}
