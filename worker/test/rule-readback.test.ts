import { describe, expect, it } from "vitest";
import { matchesSavedRule } from "../src/rule-readback";
import { switchOnRuleJson } from "./test-helpers";

const submitted = switchOnRuleJson();
const current = { id: "a", locationId: "home", status: "Enabled", ...submitted };
const matches = (body: unknown) => matchesSavedRule(submitted, body, "home", "a");

describe("same-connection Rule content comparison", () => {
  it("recognizes response fields, alternate ID spelling and missing empty command arguments", () => {
    const command = { capability: "switch", component: "main", command: "on" };
    const actual = { ruleId: "a", dateExecuted: "later", name: submitted.name,
      actions: [{ command: { commands: [command], devices: ["dev-1"] } }] };
    expect(matches({ rule: actual })).toBe(true);
    expect(submitted.actions[0].command.commands[0].arguments).toEqual([]);
    expect(command).not.toHaveProperty("arguments");
  });

  it.each([
    { id: "b" }, { id: undefined }, { ruleId: "b" }, { locationId: "other" },
    { name: "Changed" }, { sequence: "Parallel" }, { actions: [] },
    { actions: [...submitted.actions, ...submitted.actions] },
    { actions: [{ ...submitted.actions[0], else: [] }] }
  ])("does not confirm a different target or payload %o", difference => {
    expect(matches({ ...current, ...difference })).toBe(false);
  });

  it("preserves vendor arguments, nested keys and array order", () => {
    const rule = (args: unknown[]) => ({ name: "Vendor", actions: [
      { if: { then: [{ command: { commands: [{ command: "preset", arguments: args }] } }] } }
    ] });
    const map = { map: { arguments: [] } };
    const value = { string: "1" };
    const expected = rule([map, value]);
    const check = (args: unknown[]) => matchesSavedRule(expected, { id: "a", ...rule(args) }, "home", "a");
    expect(check([map, value])).toBe(true);
    expect(check([value, map])).toBe(false);
    expect(check([{ map: {} }, value])).toBe(false);
    expect(check([map, { integer: 1 }])).toBe(false);
  });
});
