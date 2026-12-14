import { diffRule, type RuleJson } from "./draft-model.ts";

export interface DraftHistory {
  base: RuleJson;
  past: RuleJson[];
  present: RuleJson;
  future: RuleJson[];
}

export function startHistory(base: RuleJson, present = base): DraftHistory {
  return { base, present, past: [], future: [] };
}

// Snapshots share all untouched branches. A single form commit is one step.
export function recordDraft(history: DraftHistory, next: RuleJson): DraftHistory {
  if (history.present === next || !diffRule(history.present, next).length) return history;
  // Reverting a renamed key may change property order. Reuse the actual base
  // so navigation and host dirty checks also see the untouched original.
  const present = history.present !== history.base && !diffRule(history.base, next).length ? history.base : next;
  return { base: history.base, past: [...history.past.slice(-29), history.present], present, future: [] };
}

export function moveDraft(history: DraftHistory, direction: "undo" | "redo"): DraftHistory {
  const from = direction === "undo" ? "past" : "future";
  const to = direction === "undo" ? "future" : "past";
  const present = history[from].at(-1);
  if (!present) return history;
  return { ...history, present, [from]: history[from].slice(0, -1), [to]: [...history[to], history.present] };
}
