import { projectRule, type RuleCard, type RuleCondition, type RuleJson, type RulePath } from "./draft-model.ts";

// Visit only recognized execution branches, never arbitrary metadata or command payloads.
export function* flowNodes(cards: RuleCard[]): Generator<RuleCard | RuleCondition> {
  function* conditions(items: RuleCondition[]): Generator<RuleCondition> {
    for (const condition of items) {
      yield condition;
      if (condition.children) yield* conditions(condition.children);
    }
  }
  for (const card of cards) {
    yield card;
    if (card.conditions) yield* conditions(card.conditions);
    for (const children of [card.then, card.else, card.cards]) if (children) yield* flowNodes(children);
  }
}

export function findCondition(rule: RuleJson, path: RulePath): RuleCondition | undefined {
  for (const node of flowNodes(projectRule(rule).cards)) {
    if (node.kind !== "comparison" && node.kind !== "group") continue;
    if (node.kind === "group" && !("children" in node)) continue;
    if (node.path.length === path.length && node.path.every((key, i) => key === path[i])) return node as RuleCondition;
  }
}
