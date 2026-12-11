import { commandSources, formatPath, getRuleValue, type RuleJson, type RuleProjection, type RuleCard, type RuleCondition } from "./draft-model.ts";
import { argumentPreview } from "./editor-presentation.ts";
import { commandChoices, decodeOperand } from "./command-input.ts";
import { conditionValueLabel } from "./command-labels.ts";
import type { CommandData } from "./CommandForm";
import type { DeviceSummary } from "../types";

export function deviceDisplayName(device: DeviceSummary, devices: DeviceSummary[]) {
  return devices.some(other => other.deviceId !== device.deviceId && other.label === device.label)
    ? [device.label, device.roomName, device.deviceId.slice(-8)].filter(Boolean).join(" · ") : device.label;
}

export function deviceNamesFor(devices: DeviceSummary[]) {
  return Object.fromEntries(devices.map(device => [device.deviceId, deviceDisplayName(device, devices)]));
}

/** Presentation only: never reads the network or modifies the source Rule. */
export function displayProjection(projection: RuleProjection, rule: RuleJson, data: CommandData): RuleProjection {
  const sources = commandSources(rule,projection.cards);
  const conditions = (items: RuleCondition[]): RuleCondition[] => items.map(condition => ({...condition,
    terms: condition.terms?.map((term,index) => {
      const literal = condition.literals?.find(l => l.term === index);
      const value = literal && decodeOperand(getRuleValue(rule,literal.path));
      const label = literal && conditionValueLabel(literal.capability,literal.attribute,value);
      return label ? {...term,text:label} : term;
    }), children: condition.children && conditions(condition.children)
  }));
  const cards = (items: RuleCard[]): RuleCard[] => items.map(card => ({...card,
    commands: card.commands?.map(command => {
      const source = sources.get(formatPath(command.path)); if (!source || source.capability === "execute") return command;
      const choices = source.deviceIds.map(deviceId => {
        const component = data.devices.find(d=>d.deviceId===deviceId)?.components?.find(c=>c.componentId===source.component) as
          {capabilityVersions?:Record<string,number>} | undefined;
        const context = data.display?.peek({locationId:data.locationId,deviceId,componentId:source.component,capabilityId:source.capability,
          version:component?.capabilityVersions?.[source.capability]});
        return context && commandChoices(context).find(c=>c.name===source.name);
      });
      const choice = choices[0];
      if (!choice || choices.some(c=>!c || c.label!==choice.label || c.schemaKey!==choice.schemaKey)) return command;
      return {...command,name:choice.label,displayArguments:argumentPreview(source.args).map((arg,index) => {
        const value=decodeOperand(source.args[index]);
        if (value === undefined || arg.raw || arg.key !== undefined) return arg;
        const label=choice.fields[index]?.alternatives.get(value);
        return {...arg, value: label && choices.every(c=>c?.fields[index]?.alternatives.get(value)===label) ? label : arg.value,
          choice: choices.every(c => c && !c.reason && (c.fields[index]?.options || c.fields[index]?.kind === "boolean"))};
      })};
    }), conditions:card.conditions && conditions(card.conditions),
    then:card.then && cards(card.then),else:card.else && cards(card.else),cards:card.cards && cards(card.cards)
  }));
  return {...projection,cards:cards(projection.cards)};
}
