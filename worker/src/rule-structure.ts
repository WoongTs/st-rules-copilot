// Pure, shallow reads of the original JSON. No rendering, traversal or acceptance policy.
export const branchKeys = ["then", "else"] as const;
export type BranchKey = typeof branchKeys[number];
const metadata = new Set(["id", "metadata", "type", "actionId", "parallel", "sequence"]);

export function actionKeys(action: Record<string, unknown>) {
  return Object.keys(action).filter(key => !metadata.has(key));
}

export function isBranchKey(key: string): key is BranchKey {
  return key === "then" || key === "else";
}

export function readBranch<T>(condition: Record<string, T>, key: BranchKey) {
  const present = Object.hasOwn(condition, key);
  const value = present ? condition[key] : undefined;
  return {
    key, path: ["if", key] as const, value,
    shape: !present ? "absent" : Array.isArray(value) ? "array" : "invalid"
  } as const;
}
