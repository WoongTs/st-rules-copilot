import { useEffect, useId, useMemo, useState } from "react";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import { ConditionPanel, type PanelProps } from "./ConditionSettingsForm";
import { ArgumentField } from "./ArgumentField";
import type { CommandFormData } from "./CommandForm";
import { attributeLabel, capabilityLabel, componentLabel } from "./command-labels";
import {
  comparisonField, operatorForSide, operators, replaceComparison, triggers,
  type ComparisonDevice, type ComparisonInput, type ComparisonSource,
} from "./comparison-edit";
import { deviceDisplayName } from "./display-flow";
import { ApiLabel } from "./ui";
import "./styles/comparison.css";

type Component = { componentId: string; capabilities: string[]; capabilityVersions?: Record<string, number> };
type Reading = { context?: CapabilityContext; error?: string };

// Keep each side tied to its exact target. Results for a previous selection
// are unusable immediately, even before the next effect starts.
export function useAttribute(data: CommandFormData, device?: ComparisonDevice) {
  const { deviceId, component, capability } = device ?? {};
  const { devices, load, locationId, deviceList, onLoadError } = data;
  const [attempt, retry] = useState(0);
  const waiting = !!deviceList;
  const target = useMemo(() => {
    if (!deviceId || !component || !capability || waiting) return;
    const part: Component | undefined = devices.find(d => d.deviceId === deviceId)?.components?.find(c => c.componentId === component);
    if (!part?.capabilities.includes(capability)) return;
    return { locationId, deviceId, componentId: component, capabilityId: capability,
      version: part.capabilityVersions?.[capability], purpose: "condition" as const };
  }, [devices, deviceId, component, capability, waiting, locationId, attempt, load]);
  const [result, setResult] = useState<Reading & { target: typeof target }>();
  useEffect(() => {
    if (!target) return;
    const controller = new AbortController();
    const { signal } = controller;
    load(target, signal).then(context => {
      if (signal.aborted) return;
      if (context.deviceId !== target.deviceId || context.componentId !== target.componentId ||
          context.capabilityId !== target.capabilityId || target.version !== undefined && context.capabilityVersion !== target.version)
        throw new Error("선택한 기기와 조회 결과가 다릅니다.");
      setResult({ target, context });
    }).catch(error => {
      if (signal.aborted) return;
      onLoadError?.(error);
      setResult({ target, error: error instanceof Error ? error.message : "항목을 확인하지 못했습니다." });
    });
    return () => controller.abort();
  }, [target, load, onLoadError]);
  const active = target && target === result?.target ? result : undefined;
  return { context: active?.context, loading: !!target && !active, error: active?.error, retry: () => retry(n => n + 1) };
}

function TargetFields({ secondary = false, value, data, change }: {
  secondary?: boolean; value: ComparisonDevice; data: CommandFormData; change: (target: ComparisonDevice) => void;
}) {
  const supports = (part: Component) => !secondary || part.capabilities.includes(value.capability);
  const devices = data.devices.filter(d => d.components?.some(supports));
  const device = devices.find(d => d.deviceId === value.deviceId);
  const parts = device?.components?.filter(supports) ?? [];
  function choose(deviceId: string, part?: Component) {
    const keep = secondary || part?.capabilities.includes(value.capability);
    change({ ...value, deviceId, component: part?.componentId ?? "",
      capability: keep ? value.capability : part?.capabilities.length === 1 ? part.capabilities[0] : "",
      attribute: keep ? value.attribute : "" });
  }
  return <>
    <label className="editor-edit-field"><ApiLabel label={secondary ? "비교할 기기" : "기기"} term="device"/>
      <select data-initial-focus={!secondary || undefined} value={value.deviceId} disabled={!!data.deviceList} onChange={event => {
        const id = event.target.value;
        const components = devices.find(d => d.deviceId === id)?.components?.filter(supports) ?? [];
        choose(id, components.find(c => c.componentId === value.component) ?? (components.length === 1 ? components[0] : undefined));
      }}>
        {!device && <option value={value.deviceId} disabled>{value.deviceId ? "기기 확인 필요" : "기기 선택"}</option>}
        {devices.map(d => <option key={d.deviceId} value={d.deviceId}>{deviceDisplayName(d, devices)}</option>)}
      </select>
    </label>
    {device && (parts.length > 1 || value.component !== "main" || parts[0]?.componentId !== "main") &&
    <label className="editor-edit-field"><ApiLabel label={secondary ? "비교할 구성 요소" : "구성 요소"} term="component"/>
      <select value={value.component} disabled={!device || !!data.deviceList}
        onChange={event => choose(value.deviceId, parts.find(c => c.componentId === event.target.value))}>
        {!parts.some(c => c.componentId === value.component) && <option value={value.component} disabled>
          {value.component ? componentLabel(value.component) + " · 확인 필요" : "구성 요소 선택"}
        </option>}
        {parts.map(c => <option key={c.componentId} value={c.componentId}>{componentLabel(c.componentId)}</option>)}
      </select>
    </label>}
  </>;
}

export function DeviceAttributeFields({ device, data, context, changeDevice, showAttribute }: {
  device: ComparisonDevice; data: CommandFormData; context?: CapabilityContext;
  changeDevice: (device: ComparisonDevice) => void; showAttribute: boolean;
}) {
  const attributes = context?.normalized.attributeValueSchemas ?? [];
  const capabilities = data.devices.find(d => d.deviceId === device.deviceId)?.components?.find(c => c.componentId === device.component)?.capabilities ?? [];
  return <>
    <TargetFields value={device} data={data} change={changeDevice} />
    <label className="editor-edit-field"><ApiLabel label="항목" term="capability"/>
      <select value={device.capability} disabled={!!data.deviceList || !capabilities.length}
        onChange={event => changeDevice({ ...device, capability: event.target.value, attribute: "" })}>
        {!capabilities.includes(device.capability) && <option disabled value={device.capability}>
          {device.capability ? capabilityLabel(device.capability) + " · 확인 필요" : "항목 선택"}
        </option>}
        {capabilities.map(cap => <option key={cap} value={cap}>{capabilityLabel(cap)}</option>)}
      </select>
    </label>
    {showAttribute &&
      <label className="editor-edit-field"><ApiLabel label="세부 항목" term="attribute"/>
        <select value={device.attribute} onChange={event => changeDevice({ ...device, attribute: event.target.value })}>
          {!attributes.some(a => a.attribute === device.attribute) && <option value={device.attribute} disabled>{device.attribute || "세부 항목 선택"}</option>}
          {attributes.map(({ attribute }) => <option key={attribute} value={attribute}>
            {attributeLabel(device.capability, attribute) ?? attribute}
          </option>)}
        </select>
      </label>}
    {context && !attributes.length && <small role="status">이 항목에는 선택할 값이 없습니다.</small>}
  </>;
}

export function AttributeStatus({ data, readings }: { data: CommandFormData; readings: ReturnType<typeof useAttribute>[] }) {
  return <>
    {data.deviceList?.state === "loading" || readings.some(r => r.loading) ?
      <small role="status">불러오는 중…</small> : null}
    {data.deviceList?.state === "error" && <button type="button" className="editor-button editor-button--text editor-button--compact"
      onClick={data.deviceList.retry}>기기 목록 다시 시도</button>}
    {readings.map((result, index) => result.error && <div key={index} role="alert">
      <small>{result.error}</small>
      <button type="button" className="editor-button editor-button--text editor-button--compact" onClick={result.retry}>다시 시도</button>
    </div>)}
  </>;
}

export function temperatureUnit(data: CommandFormData, target: ComparisonDevice) {
  if (target.component !== "main" || target.capability !== "temperatureMeasurement" || target.attribute !== "temperature") return;
  return data.devices.find(d => d.deviceId === target.deviceId)?.temperatureUnit;
}

export function Trigger({ deviceName, value, change }: {
  deviceName?: string; value: ComparisonDevice; change: (device: ComparisonDevice) => void;
}) {
  return <label className="editor-edit-field"><span>
    {deviceName && <span className="editor-identifier">{deviceName}</span>}조건 유형
  </span>
    <select aria-label={deviceName && deviceName + " 조건 유형"} value={value.trigger}
      onChange={event => change({ ...value, trigger: event.target.value as ComparisonDevice["trigger"] })}>
      {Object.entries(triggers).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
    </select>
  </label>;
}

function comparisonSummary(first: string, second: string, item: string, operator: ComparisonInput["operator"]) {
  // The subject is a localized item, never a user-supplied device name.
  const subject = item + ((item.charCodeAt(item.length - 1) - 0xac00) % 28 ? "이" : "가");
  if (operator === "equals") return `두 기기의 ${subject} 같을 때`;
  const relation = {
    lessThan: "낮을 때", lessThanOrEquals: "낮거나 같을 때", greaterThan: "높을 때", greaterThanOrEquals: "높거나 같을 때",
  }[operator];
  return `${first} ${subject} ${second}보다 ${relation}`;
}

export function ComparisonForm({ source, data, savedInput, onInput, ...panel }: PanelProps & {
  source: ComparisonSource; data: CommandFormData; savedInput?: ComparisonInput;
  onInput: (input: ComparisonInput, dirty: boolean) => void;
}) {
  const { draft, openedDraft } = panel;
  const id = useId();
  const [selection, setSelection] = useState(savedInput ?? source.input);
  const primary = useAttribute(data, selection.device);
  const secondary = useAttribute(data, selection.other);
  const attributes = primary.context?.normalized.attributeValueSchemas ?? [];
  // Resolve a single choice only for a newly selected item. Never rewrite an
  // existing unknown attribute, even if a different one is the only option.
  const input = useMemo(() => {
    if (selection.device.attribute || attributes.length !== 1) return selection;
    const attribute = attributes[0].attribute;
    return { ...selection, device: { ...selection.device, attribute }, other: selection.other && { ...selection.other, attribute } };
  }, [selection, attributes]);
  const { device, other, literal } = input;
  const { field, warning } = useMemo(() => {
    if (!device.attribute || !primary.context) return {};
    try {
      const { field, signature } = comparisonField(device, primary.context, data.compileSchema);
      if (other && secondary.context && comparisonField(other, secondary.context, data.compileSchema).signature !== signature)
        return { field, warning: "두 기기의 값 형식이나 단위가 다릅니다." };
      return { field };
    } catch (reason) {
      return { warning: reason instanceof Error ? reason.message : "항목을 확인하세요." };
    }
  }, [device, other, primary.context, secondary.context, data.compileSchema]);
  const numeric = field?.kind === "number" || field?.kind === "integer";
  const changedItem = device.capability !== source.input.device.capability || device.attribute !== source.input.device.attribute;
  const operator = changedItem && field && !numeric ? "equals" : input.operator;
  const dirty = (next: ComparisonInput) => JSON.stringify(next) !== JSON.stringify(source.input);
  function update(patch: Partial<ComparisonInput>) {
    const next = { ...input, operator, ...patch };
    setSelection(next);
    onInput(next, dirty(next));
  }
  function changeDevice(next: ComparisonDevice) {
    // Re-enter the value for a different target; identical-looking numbers
    // can have different units or allowed ranges.
    update({ device: next, literal: { used: true },
      other: other && { ...other, capability: next.capability, attribute: next.attribute } });
  }
  const unit = temperatureUnit(data, device), otherUnit = other && temperatureUnit(data, other);
  const sameTarget = other && other.deviceId === device.deviceId && other.component === device.component;
  const incompatibility = sameTarget ? "다른 기기나 구성 요소를 선택하세요." :
    unit && otherUnit && unit !== otherUnit ? "두 기기의 온도 단위가 다릅니다." : warning;
  const ready = field && !incompatibility && (numeric || operator === "equals") && (!other || !!secondary.context);
  const name = (target: ComparisonDevice) => {
    const info = data.devices.find(d => d.deviceId === target.deviceId);
    if (!info) return target === device ? "기기" : "비교할 기기";
    return [deviceDisplayName(info, data.devices), target.component !== "main" && componentLabel(target.component)].filter(Boolean).join(" · ");
  };
  const firstTrigger = <Trigger deviceName={other && name(device)} value={device} change={device => update({ device })} />;
  const displayOperator = operatorForSide(operator, source.side);
  const operatorSelect = <select aria-label="비교 방식" value={displayOperator} onChange={event =>
    update({ operator: operatorForSide(event.target.value as ComparisonInput["operator"], source.side) })}>
    {Object.entries(operators).map(([key, text]) =>
      <option key={key} value={key} disabled={key !== "equals" && !numeric}>{text}</option>)}
  </select>;
  const showAttribute = attributes.length > 0 && (attributes.length > 1 || attributes[0].attribute !== device.attribute ||
    !attributeLabel(device.capability, device.attribute) && device.capability !== device.attribute);
  return <ConditionPanel {...panel} title="기기 상태" className="comparison-form" dirty={dirty(input)}
    ready={!!ready} operator={operator}
    build={() => replaceComparison(draft, openedDraft, source.path, { ...input, operator }, primary.context!, secondary.context, data.compileSchema)}
    advanced={<>{firstTrigger}{other && <Trigger deviceName={name(other)} value={other} change={other => update({ other })}/>}</>}>
      <DeviceAttributeFields device={device} data={data} context={primary.context} changeDevice={changeDevice} showAttribute={showAttribute}/>
      <label className="editor-edit-field">비교 기준
        <select value={other ? "device" : "literal"} onChange={event => update({ other: event.target.value === "device" ?
          { ...device, deviceId: "", component: "", trigger: "Never" } : undefined })}>
          <option value="literal">직접 입력</option><option value="device">다른 기기</option>
        </select>
      </label>
      {other ? <>
        <TargetFields secondary value={other} data={data} change={other => update({ other })} />
        {field && (numeric || operator !== "equals") && <label className="editor-edit-field">비교 방식{operatorSelect}</label>}
        {ready && <small className="comparison-summary">
          {comparisonSummary(name(device), name(other), field.label, displayOperator)}
        </small>}
        {numeric && !incompatibility && secondary.context && !(unit && otherUnit) && <small>두 기기의 단위를 확인하세요. 자동 변환되지 않습니다.</small>}
      </> : <>
        {field && <div className="comparison-value">
          <ArgumentField attribute={!showAttribute} field={unit ? { ...field, label: `${field.label} (${unit})` } : field}
            input={literal} id={id} initial={false} onChange={literal => update({ literal })} />
          {(numeric || operator !== "equals") && operatorSelect}
        </div>}
      </>}
      <AttributeStatus data={data} readings={[primary, secondary]}/>
      {field && !numeric && operator !== "equals" && <small role="alert">이 항목은 ‘같음’만 선택할 수 있습니다.</small>}
      {incompatibility && <small role="alert" className="editor-validate">{incompatibility}</small>}
  </ConditionPanel>;
}
