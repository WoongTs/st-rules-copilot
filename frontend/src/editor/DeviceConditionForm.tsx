import { useId, useMemo, useState } from "react";
import { ConditionPanel, type PanelProps } from "./ConditionSettingsForm";
import { ArgumentField } from "./ArgumentField";
import type { CommandFormData } from "./CommandForm";
import { AttributeStatus, DeviceAttributeFields, Trigger, temperatureUnit, useAttribute } from "./ComparisonForm";
import { attributeLabel, capabilityLabel } from "./command-labels";
import type { ComparisonDevice } from "./comparison-edit";
import {
  deviceConditionField, replaceDeviceCondition, type DeviceConditionInput, type DeviceConditionSource,
} from "./device-condition-edit";

export function DeviceConditionForm({ source, data, savedInput, onInput, ...panel }: PanelProps & {
  source: DeviceConditionSource; data: CommandFormData; savedInput?: DeviceConditionInput;
  onInput: (input: DeviceConditionInput, dirty: boolean) => void;
}) {
  const { draft, openedDraft } = panel;
  const id = useId();
  const [selection, setSelection] = useState(savedInput ?? source.input);
  const reading = useAttribute(data, selection.device);
  const { context } = reading;
  const attributes = context?.normalized.attributeValueSchemas ?? [];
  const device = useMemo(() => selection.device.attribute || attributes.length !== 1 ? selection.device
    : { ...selection.device, attribute: attributes[0].attribute }, [selection.device, attributes]);
  const input = { ...selection, device };
  const title = input.kind === "between" ? "범위 비교" : "감지 대상";
  const { field, warning } = useMemo(() => {
    if (!device.attribute || !context) return {};
    try {
      return { field: deviceConditionField(input.kind, device, context, data.compileSchema) };
    } catch (reason) {
      return { warning: reason instanceof Error ? reason.message : "항목을 확인하세요." };
    }
  }, [device, input.kind, context, data.compileSchema]);
  const showAttribute = attributes.length > 0 && (attributes.length !== 1 || attributes[0].attribute !== device.attribute ||
    (attributeLabel(device.capability, device.attribute) ?? device.attribute) !== capabilityLabel(device.capability));
  const unit = temperatureUnit(data, device);
  const dirty = (next: DeviceConditionInput) => JSON.stringify(next) !== JSON.stringify(source.input);
  function update(next: DeviceConditionInput) {
    setSelection(next);
    onInput(next, dirty(next));
  }
  function changeTarget(device: ComparisonDevice) {
    // The new attribute can use a different unit or scale. Trigger-only
    // edits leave both bounds intact.
    update(input.kind === "between" ? { ...input, device, start: { used: true }, end: { used: true } } : { ...input, device });
  }
  return <ConditionPanel {...panel} title={title} className="comparison-form" dirty={dirty(input)} ready={!!field}
    build={() => replaceDeviceCondition(draft, openedDraft, source.path, input, context!, data.compileSchema)}
    advanced={<Trigger value={device} change={device => update({ ...input, device })}/>}>
      <DeviceAttributeFields device={device} data={data} context={context} changeDevice={changeTarget} showAttribute={showAttribute}/>
      {input.kind === "between" && field && (["start", "end"] as const).map(key => {
        const label = key === "start" ? "시작값" : "끝값";
        return <ArgumentField key={key} id={id + key} initial={false}
          field={{ ...field, label: unit ? `${label} (${unit})` : label }}
          input={input[key]} onChange={bound => update({ ...input, [key]: bound })}/>;
      })}
      <AttributeStatus data={data} readings={[reading]}/>
      {warning && <small role="alert" className="editor-validate">{warning}</small>}
  </ConditionPanel>;
}
