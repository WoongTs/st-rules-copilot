import type { RuleReader } from "./api";
import { firstRuleIconTarget } from "../../../worker/src/device-appearance.ts";
import { demoCatalog } from "./demo-catalog.ts";
import { demoContext, demoDevices } from "./demo-devices.ts";

const home = { locationId: "example-home", name: "우리 집" };
const rules = demoCatalog.map(({ id, name, actions }) => ({
  id: "example-" + id, locationId: home.locationId, name, actions, status: "Enabled",
}));

export const demoStart = { locationId: home.locationId, ruleId: rules[0].id };

// Only the data source changes. Never use account data as a fallback for a
// missing device, mode or rule, even if the browser has a live connection.
export const demoReader: RuleReader = {
  async context(target, statusOnly, signal) {
    const device = demoDevices.find(item => item.deviceId === target.deviceId);
    const component = device?.components?.find(item => item.componentId === target.componentId);
    if (target.locationId !== home.locationId || !component?.capabilities.includes(target.capabilityId)) {
      throw new Error("이 항목의 설정을 확인할 수 없습니다.");
    }
    return demoContext(target, statusOnly, signal);
  },
  async modes(locationId) {
    return locationId === home.locationId ? ["재택", "외출", "야간"].map(name => ({ id: name, name })) : [];
  },
  async locations() {
    return [{ ...home }];
  },
  async devices(locationId) {
    return locationId === home.locationId ? structuredClone(demoDevices) : [];
  },
  async rules(locationId) {
    if (locationId !== home.locationId) return [];
    return rules.map(rule => ({
      id: rule.id, name: rule.name, locationId, status: rule.status, iconTarget: firstRuleIconTarget(rule),
    }));
  },
  async detail(locationId, ruleId) {
    const rule = rules.find(rule => rule.locationId === locationId && rule.id === ruleId);
    if (!rule) throw new Error("선택한 룰을 찾을 수 없습니다.");
    return structuredClone(rule);
  },
};
