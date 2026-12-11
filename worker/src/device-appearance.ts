/** Display-only metadata. Never use it to infer a device's commands or permissions. */
export interface DeviceIconTarget { deviceId: string; componentId: string }

export function normalizeIconKey(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 240) return;
  let key = value;
  if (key.startsWith("https://client.smartthings.com/icons/")) {
    key = key.slice("https://client.smartthings.com/icons/".length);
  }
  // A single, static One UI key. No credentials, query, state suffix or arbitrary URL.
  return /^oneui\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(key) && !key.includes("..") ? key : undefined;
}

export function componentAppearance(component: Record<string, unknown>): { iconKey?: string; category?: string } {
  const iconKey = normalizeIconKey(component.icon);
  const categories = Array.isArray(component.categories) ? component.categories : [];
  const valid = categories.filter((entry): entry is { name: string; categoryType: string } =>
    !!entry && typeof entry === "object" && typeof entry.name === "string" &&
    /^[A-Za-z][A-Za-z0-9]{0,79}$/.test(entry.name));
  const category = (valid.find(c => c.categoryType === "user") ?? valid.find(c => c.categoryType === "manufacturer"))?.name;
  return { ...(iconKey ? { iconKey } : {}), ...(category ? { category } : {}) };
}

/** First displayed device action, not a prediction of the branch that will execute. */
export function firstRuleIconTarget(rule: unknown): DeviceIconTarget | undefined {
  const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
  let visited = 0;
  function walk(actions: unknown, depth = 0): DeviceIconTarget | undefined {
    if (!Array.isArray(actions) || depth > 64) return;
    for (const action of actions) {
      if (++visited > 10000) return;
      if (!object(action)) continue;
      if (object(action.command)) {
        const deviceId = Array.isArray(action.command.devices) ? action.command.devices[0] : undefined;
        const command = Array.isArray(action.command.commands) ? action.command.commands[0] : undefined;
        if (typeof deviceId === "string" && deviceId && object(command)) {
          return { deviceId, componentId: typeof command.component === "string" && command.component ? command.component : "main" };
        }
      }
      // Never inspect command arguments, including execute payloads.
      const nested = object(action.if) ? [action.if.then, action.if.else]
        : object(action.group) ? [action.group.actions] : object(action.every) ? [action.every.actions] : [];
      for (const children of nested) { const found = walk(children, depth + 1); if (found) return found; }
    }
  }
  return object(rule) ? walk(rule.actions) : undefined;
}
