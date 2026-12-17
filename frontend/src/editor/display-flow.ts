import { commandSources, formatPath, getRuleValue, type RuleJson, type RuleProjection, type RuleCard, type RuleCommandDisplay, type RuleCondition, type ConditionLiteral } from "./draft-model.ts";
import { commandChoices, decodeOperand, type CompileSchema } from "./command-fields.ts";
import { argumentPreview, soundbarNightModeLabel } from "./editor-presentation.ts";
import type { CommandData } from "./CommandForm";
import { conditionValueLabel, visibleSequence } from "./command-labels.ts";
import type { DeviceSummary } from "../types";

export function deviceDisplayName(device: DeviceSummary, devices: DeviceSummary[]) {
  return devices.some(other => other.deviceId !== device.deviceId && other.label === device.label)
    ? [device.label, device.roomName, device.deviceId.slice(-8)].filter(Boolean).join(" · ") : device.label;
}

export function deviceNamesFor(devices: DeviceSummary[]) {
  return Object.fromEntries(devices.map(device => [device.deviceId, deviceDisplayName(device, devices)]));
}

// The displayed unit must be known and identical for all targets.
export function temperatureUnitsFor(devices: Pick<DeviceSummary, "deviceId" | "temperatureUnit">[]) {
  const units = new Map(devices.map(d => [d.deviceId, d.temperatureUnit]));
  return (literal: ConditionLiteral) => {
    if (literal.component !== "main" || literal.capability !== "temperatureMeasurement" || literal.attribute !== "temperature") return;
    const values = new Set(literal.deviceIds.map(id => units.get(id)));
    return values.size === 1 ? values.values().next().value : undefined;
  };
}

/** No lookup or schema compiler is needed to render existing values. */
export function displayFlow(projection: RuleProjection, rule: RuleJson, displayCommand?: (command: RuleCommandDisplay) => RuleCommandDisplay,
  displayUnit?: (literal: ConditionLiteral) => string | undefined, deviceName?: (id: string) => string | undefined): RuleProjection {
  const conditions = (items: RuleCondition[]): RuleCondition[] => items.map(condition => {
    const literals = displayUnit ? condition.literals?.map(l => ({ ...l, unit: displayUnit(l) })) : condition.literals;
    return { ...condition, literals, terms: condition.terms?.map((term,index) => {
      const literal = literals?.find(l => l.term === index);
      const value = literal && decodeOperand(getRuleValue(rule,literal.path));
      if (literal?.unit && typeof value === "number") return { ...term, text: term.text + literal.unit };
      const label = literal && conditionValueLabel(literal.capability,literal.attribute,value);
      return label ? {...term,text:label} : term;
    }), children: condition.children && conditions(condition.children)
    };
  });
  function displayAction(command: RuleCommandDisplay) {
    const shown = displayCommand?.(command) ?? command;
    if (shown.displayArguments || !command.argumentsPath) return shown;
    const args = getRuleValue(rule, command.argumentsPath);
    if (!Array.isArray(args)) return shown;
    const nightMode = soundbarNightModeLabel(command.code, args);
    if (nightMode) return { ...shown, name: nightMode, displayArguments: [] };
    return { ...shown, displayArguments: argumentPreview(args, command.code, deviceName) };
  }
  const cards = (items: RuleCard[]): RuleCard[] => items.map(card => ({...card,
    sequence: visibleSequence(card.sequence, card.cards),
    thenSequence: visibleSequence(card.thenSequence, card.then),
    elseSequence: visibleSequence(card.elseSequence, card.else),
    commands: card.commands?.map(displayAction),
    conditions: card.conditions && conditions(card.conditions),
    then:card.then && cards(card.then),else:card.else && cards(card.else),cards:card.cards && cards(card.cards)
  }));
  return {...projection, sequence: visibleSequence(projection.sequence, projection.cards), cards:cards(projection.cards)};
}

/** Existing cached command labels are optional. Reading this projection never fetches. */
export function displayFromContext(projection: RuleProjection, rule: RuleJson, data: Pick<CommandData, "locationId" | "devices" | "display">,
  compile: CompileSchema, displayUnit?: (literal: ConditionLiteral) => string | undefined): RuleProjection {
  const sources = commandSources(rule,projection.cards);
  return displayFlow(projection, rule, command => {
    const source = sources.get(formatPath(command.path)); if (!source || source.capability === "execute") return command;
    const choices = source.deviceIds.map(deviceId => {
      const component = data.devices.find(d=>d.deviceId===deviceId)?.components?.find(c=>c.componentId===source.component) as
        {capabilityVersions?:Record<string,number>} | undefined;
      const context = data.display?.peek({locationId:data.locationId,deviceId,componentId:source.component,capabilityId:source.capability,
        version:component?.capabilityVersions?.[source.capability]});
      return context && commandChoices(context, compile).find(c=>c.name===source.name);
    });
    const choice = choices[0];
    if (!choice || choices.some(c=>!c || c.label!==choice.label || c.schemaKey!==choice.schemaKey)) return command;
    return {...command,name:choice.label,displayArguments:argumentPreview(source.args, command.code).map((arg,index) => {
      const value=decodeOperand(source.args[index]);
      if (value === undefined || arg.raw || arg.key !== undefined) return arg;
      const label=choice.fields[index]?.alternatives.get(value);
      return {...arg, value: label && choices.every(c=>c?.fields[index]?.alternatives.get(value)===label) ? label : arg.value,
        choice: choices.every(c => c && !c.reason && (c.fields[index]?.options || c.fields[index]?.kind === "boolean"))};
    })};
  }, displayUnit, id => {
    const device = data.devices.find(d => d.deviceId === id);
    return device && deviceDisplayName(device, data.devices);
  });
}
