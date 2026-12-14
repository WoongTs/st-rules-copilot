import {
  diffRule, formatPath, getRuleValue, projectRule, replaceRuleLeaf, revertDraftValue,
  type RuleCard, type RuleCondition, type RuleDifference, type RuleJson, type RulePath, type RuleProjection
} from "./draft-model.ts";

// A condition is a key on an object which may also own then, else or duration.
// Never replace that object with a stale copy when reverting or sending a delta.
export type ReviewChange = RuleDifference & {
  comparison?: { previous: RuleCondition; current: RuleCondition; parts: RuleDifference[] };
  grouped?: "duration" | "schedule" | "mode" | "operand";
};

function boundaries(projection: RuleProjection) {
  const fields = new Map<string, "duration" | "schedule" | "mode">();
  const owners = new Map<string, RuleCondition>();
  function conditions(items: RuleCondition[]) {
    for (const item of items) {
      if (item.duration) fields.set(formatPath(item.duration.unitPath.slice(0, -1)), "duration");
      if (item.kind !== "unknown") owners.set(formatPath(item.path.slice(0, -1)), item);
      if (item.children) conditions(item.children);
    }
  }
  function visit(cards: RuleCard[]) {
    for (const card of cards) {
      if (card.duration) fields.set(formatPath(card.duration.unitPath.slice(0, -1)), "duration");
      if (card.kind === "location") fields.set(formatPath([...card.path, "location", "mode"]), "mode");
      if (card.kind === "every") {
        for (const key of ["interval", "specific"]) fields.set(formatPath([...card.path, "every", key]), "schedule");
      }
      if (card.conditions) conditions(card.conditions);
      for (const children of [card.cards, card.then, card.else]) if (children) visit(children);
    }
  }
  visit(projection.cards);
  return { fields, owners };
}

function fragment(rule: RuleJson, path: RulePath): RuleJson {
  const key = String(path.at(-1));
  const owner = getRuleValue(rule, path.slice(0, -1)) as RuleJson;
  return { ...(owner.type === key ? { type: key } : {}), [key]: owner[key] };
}

/** Group only projected fields. Keep diffRule's original, precise differences for highlights and transport. */
export function reviewChanges(changes: RuleDifference[], before: RuleJson, after: RuleJson,
  previousView?: RuleProjection, currentView?: RuleProjection): ReviewChange[] {
  if (!changes.length) return [];
  const previous = boundaries(previousView ?? projectRule(before));
  const current = boundaries(currentView ?? projectRule(after));
  const grouped = new Map<string, ReviewChange>();
  for (const change of changes) {
    const { path } = change;
    let consumed = false;
    // Compare enclosing conditions before their children. Recreating a monitor
    // may replace its id while keeping the same key and several nested paths.
    for (let i = 1; i <= path.length; i++) {
      const owner = path.slice(0, i);
      const key = formatPath(owner);
      const field = previous.fields.get(key);
      if (field && current.fields.get(key) === field) {
        if (!grouped.has(key)) grouped.set(key, { path: owner, grouped: field,
          before: getRuleValue(before, owner), after: getRuleValue(after, owner) });
        consumed = true;
        break;
      }
      const from = previous.owners.get(key);
      const to = current.owners.get(key);
      if (!from || !to || ![from.path.at(-1), to.path.at(-1), "type"].includes(path[i])) continue;
      // A changed wrapper owns its whole condition. An unchanged wrapper or
      // logical group leaves its children and hold duration independent.
      const kind = from.path.at(-1);
      const replaced = kind !== to.path.at(-1) || ((kind === "changes" || kind === "remains") &&
        (getRuleValue(before, [...from.path, "id"]) !== getRuleValue(after, [...to.path, "id"]) ||
          getRuleValue(before, [...owner, "type"]) !== getRuleValue(after, [...owner, "type"])));
      if (!replaced && (from.children || to.children)) continue;
      const operand = !replaced && from.terms?.length === 1 && to.terms?.length === 1;
      if (operand && path[i + 1] !== "operand") continue;
      const boundary = operand ? [...to.path, "operand"] : owner;
      const rowKey = formatPath(boundary);
      if (!grouped.has(rowKey)) grouped.set(rowKey, {
        path: boundary,
        ...(operand ? { grouped: "operand" as const, before: getRuleValue(before, boundary), after: getRuleValue(after, boundary) }
          : { before: fragment(before, from.path), after: fragment(after, to.path) }),
        comparison: { previous: from, current: to, parts: [] }
      });
      grouped.get(rowKey)!.comparison!.parts.push(change);
      consumed = true;
      break;
    }
    if (!consumed) grouped.set(formatPath(path), change);
  }
  return [...grouped.values()].map(change => {
    // Keep the existing short scalar summary when only a literal changed.
    const pair = change.comparison;
    if (pair?.parts.length === 1) {
      const path = formatPath(pair.parts[0].path);
      if ([pair.previous, pair.current].every(c => c.literals?.some(l => formatPath(l.path) === path))) return pair.parts[0];
    }
    return change;
  });
}

export function revertReviewChange(original: RuleJson, draft: RuleJson, requested: ReviewChange) {
  // A condition can keep the same owner path after its operator or wrapper
  // changed again. Re-derive the boundary, allowing unrelated sibling edits.
  const key = formatPath(requested.path);
  const change = reviewChanges(diffRule(original, draft), original, draft).find(row => formatPath(row.path) === key);
  if (!change || JSON.stringify(change.before) !== JSON.stringify(requested.before) ||
    JSON.stringify(change.after) !== JSON.stringify(requested.after)) {
    throw new Error("검토한 항목이 변경되었습니다. 변경 내용을 다시 확인하세요.");
  }
  if (change.comparison && !change.grouped) {
    const owner = { ...(getRuleValue(draft, change.path) as RuleJson) };
    delete owner[String(change.comparison.current.path.at(-1))];
    delete owner.type;
    return replaceRuleLeaf(draft, change.path, { ...owner, ...fragment(original, change.comparison.previous.path) });
  }
  if (change.grouped) {
    const value = getRuleValue(original, change.path);
    if (value === undefined) throw new Error("원본에서 해당 항목을 찾을 수 없습니다.");
    return replaceRuleLeaf(draft, change.path, value);
  }
  return revertDraftValue(original, draft, change.path);
}
