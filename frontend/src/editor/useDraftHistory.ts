import { useState } from "react";
import { moveDraft, recordDraft, startHistory, type DraftHistory } from "./draft-history";
import type { RuleJson } from "./draft-model";

/** Only the current mounted editor owns history. A host replacement starts a fresh timeline. */
export function useDraftHistory(base: RuleJson, draft: RuleJson, onChange: (draft: RuleJson) => void) {
  const [stored, setStored] = useState(() => startHistory(base, draft));
  const history = stored.base === base && stored.present === draft ? stored : startHistory(base, draft);
  if (stored !== history) setStored(history);

  function select(next: DraftHistory) {
    if (next !== history) setStored(next);
    onChange(next.present);
  }
  return {
    steps: history.past.length,
    oneStepToBase: history.past.length === 1 && history.past[0] === base,
    canRedo: !!history.future.length,
    commit: (value: RuleJson) => select(recordDraft(history, value)),
    undo: () => select(moveDraft(history, "undo")),
    redo: () => select(moveDraft(history, "redo")),
    reset: () => select(startHistory(base))
  };
}
