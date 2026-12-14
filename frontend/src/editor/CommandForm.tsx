import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnchoredEditor } from "./AnchoredEditor";
import type { DeviceSummary } from "../types";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { ContextTarget } from "./command-context";
import { decodeOperand, encodeInputs, fieldName, type CompileSchema, type Field } from "./command-fields";
import { capabilityLabel, commandLabel, componentLabel } from "./command-labels";
import { joinChoices, type TargetChoice } from "./command-targets";
import "./styles/command-targets.css";
import { ArgumentField, scalarOptions, type FieldInput } from "./ArgumentField";
import { deviceDisplayName } from "./display-flow";
import { replaceCommand, type CommandSource, type RuleJson } from "./draft-model";
import { ApiLabel, EditActions } from "./ui";

import { ChoiceMenu } from "./ChoiceMenu";
import type { createContextPool } from "./command-context";

export interface CommandData {
  locationId: string; devices: DeviceSummary[];
  modes?: import("./location-mode").ReadModes;
  load: (target: ContextTarget, signal: AbortSignal) => Promise<CapabilityContext>;
  deviceList?: { state: "loading" | "error"; message?: string; retry: () => void };
  display?: Pick<ReturnType<typeof createContextPool>, "peek" | "subscribe" | "getSnapshot">;
}
export interface CommandFormData extends CommandData {
  compileSchema: CompileSchema;
  onLoadError?: (error: unknown) => void;
  confirmDiscard?: () => boolean;
}
type Result = { choices: TargetChoice[] } | { error: string };
type Component = NonNullable<DeviceSummary["components"]>[number] & { capabilityVersions?: Record<string,number> };

function useChoices(data: CommandFormData, ids: string[], componentId: string, capabilities: string[], first: string, retry: number) {
  const components = useMemo(() => ids.map(deviceId => data.devices.find(d => d.deviceId === deviceId)
    ?.components?.find(c => c.componentId === componentId) as Component | undefined), [data.devices, ids, componentId]);
  // The full device list can arrive after the card's initial, partial inventory.
  const scope = JSON.stringify([data.locationId, ids, componentId, retry, components.map(c => c?.capabilityVersions?.[first])]);
  const [results,setResults] = useState<{scope:string;data:Record<string,Result>}>({scope,data:{}});
  const batch = useRef<{ controller: AbortController; requested: Set<string> } | null>(null);
  useEffect(() => {
    const current = { controller: new AbortController(), requested: new Set<string>() };
    batch.current = current;
    setResults({scope,data:{}});
    return () => current.controller.abort();
  }, [scope, data.load, data.compileSchema]);
  useEffect(() => {
    const current = batch.current!;
    const signal = current.controller.signal;
    const candidates = capabilities.filter(c => c === first);
    for (const capabilityId of candidates) {
      if (current.requested.has(capabilityId)) continue;
      current.requested.add(capabilityId);
      const reads = ids.map(async (deviceId, i) => {
        const version = components[i]?.capabilityVersions?.[capabilityId];
        const result = await data.load({ locationId: data.locationId, deviceId, componentId, capabilityId, version }, signal);
        if (result.deviceId !== deviceId || result.componentId !== componentId || result.capabilityId !== capabilityId ||
          (version !== undefined && result.capabilityVersion !== version)) throw new Error("선택한 기기와 조회한 기능 정보가 다릅니다.");
        return result;
      });
      Promise.all(reads).then(contexts => {
        if (signal.aborted) return;
        if (contexts.some(c => !c.definition || !c.definition.commands)) throw new Error("동작 정보를 불러오지 못했습니다.");
        const choices = joinChoices(contexts, data.compileSchema);
        setResults(previous => previous.scope === scope ? { scope, data:{ ...previous.data,[capabilityId]:{ choices } } } : previous);
      }).catch(error => {
        if (signal.aborted) return;
        data.onLoadError?.(error);
        setResults(previous => previous.scope === scope ? { scope,data:{ ...previous.data,[capabilityId]:{ error:error instanceof Error ? error.message : "조회하지 못했습니다." } } } : previous);
      });
    }
  }, [ids, componentId, components, capabilities, first, data.load, data.locationId, data.onLoadError, data.compileSchema, scope]);
  return results.scope === scope ? results.data : {};
}

export type CommandEntry = "command" | "details" | number;
export type CommandFormSnapshot = {
  ids: string[]; componentId: string; selection: {capability:string;name:string;original:boolean};
  overrides: Record<number,FieldInput>; carry: {version:number;schema:string;inputs:FieldInput[]} | null;
  fieldsAt: CommandEntry | null; protectedOriginal: boolean;
};

export function CommandForm({ source, draft, openedDraft, data, entry, quickEntry, details, anchorId, pending, onDirty, apply, cancel, savedInput, onInput }: {
  source: CommandSource; draft: RuleJson; openedDraft: RuleJson; data: CommandFormData;
  entry: CommandEntry; quickEntry: CommandEntry; details: ReactNode; anchorId: string; pending: boolean;
  onDirty: (dirty: boolean) => void; apply: (next: RuleJson, limited: boolean) => void; cancel: () => void;
  savedInput?: CommandFormSnapshot; onInput?: (input:CommandFormSnapshot,dirty:boolean)=>void;
}) {
  const [ids, setIds] = useState(savedInput?.ids ?? source.deviceIds);
  const [componentId, setComponent] = useState(savedInput?.componentId ?? source.component);
  const [selection, setSelection] = useState(savedInput?.selection ?? { capability: source.capability, name: source.name, original: true });
  const [retry, setRetry] = useState(0);
  const [overrides, setOverrides] = useState<Record<number, FieldInput>>(savedInput?.overrides ?? {});
  const [carry, setCarry] = useState<CommandFormSnapshot['carry']>(savedInput?.carry ?? null);
  const [fieldsAt, setFieldsAt] = useState<CommandEntry | null>(savedInput?.fieldsAt ?? null);
  const showFields = fieldsAt === quickEntry;
  const [protectedOriginal, setProtectedOriginal] = useState(savedInput?.protectedOriginal ?? false);
  const [error, setError] = useState("");
  const [pendingSwitch, setPendingSwitch] = useState<(() => void) | null>(null);
  const [attempted, setAttempted] = useState(false);
  const id = useId();
  const advanced = entry === "details";
  const targets = useMemo(() => ids.map(deviceId => data.devices.find(d => d.deviceId === deviceId)), [ids, data.devices]);
  const rooms = useMemo(() => {
    const grouped = new Map<string, DeviceSummary[]>();
    for (const device of data.devices) {
      const name = device.roomName || "방 미지정";
      const room = grouped.get(name) ?? [];
      room.push(device); grouped.set(name, room);
    }
    for (const room of grouped.values()) room.sort((a,b) => a.label.localeCompare(b.label, "ko") || a.deviceId.localeCompare(b.deviceId));
    return [...grouped].sort(([a],[b]) => a.localeCompare(b, "ko"));
  }, [data.devices]);
  const capabilities = useMemo(() => {
    const lists = targets.map(device => device?.components?.find(c => c.componentId === componentId)?.capabilities ?? []);
    return (lists[0] ?? []).filter(cap => cap !== "execute" && lists.every(list => list.includes(cap)));
  }, [componentId, targets]);
  const results = useChoices(data, ids, componentId, capabilities, selection.capability, retry);
  const active = capabilities.includes(selection.capability) ? results[selection.capability] : undefined;
  const choices = active && "choices" in active ? active.choices : [];
  const choice = choices.find(c => c.name === selection.name);
  const loading = capabilities.includes(selection.capability) && !active;
  const sameTarget = componentId === source.component && ids.length === source.deviceIds.length && ids.every((v,i) => v === source.deviceIds[i]);
  const sameCommand = componentId === source.component && selection.capability === source.capability && selection.name === source.name;
  const groupChanged = !sameTarget && (ids.length > 1 || source.deviceIds.length > 1);
  const groupEditable = source.singleCommand && sameCommand && new Set(source.deviceIds).size === source.deviceIds.length;
  const otherRooms = useMemo(() => rooms.map(([room, devices]) => [room, devices.filter(device =>
    !ids.includes(device.deviceId) && device.components?.some(component =>
      component.componentId === componentId && component.capabilities.includes(selection.capability))
  )] as const).filter(([, devices]) => devices.length), [rooms, ids, componentId, selection.capability]);
  const inspectingOriginal = selection.original && sameTarget && !carry;
  const overflow = !!choice && selection.original && source.args.length > choice.fields.length;
  const originalUnknown = inspectingOriginal && source.args.length > 0 &&
    (!choice || !!choice.reason || overflow);
  useEffect(() => {
    if (inspectingOriginal && active && "choices" in active) setProtectedOriginal(originalUnknown);
  }, [inspectingOriginal, active, originalUnknown]);
  const unknownRestriction = groupChanged && choice?.unknownRestriction;
  const safe = !!choice && !choice.reason && !overflow && !originalUnknown && !protectedOriginal && !unknownRestriction;
  const keep = !!choice && selection.original && sameCommand &&
    (!carry || (carry.version === choice.version && carry.schema === choice.schemaKey));
  const inputs: FieldInput[] = choice?.fields.map((field, i) => {
    if (overrides[i]) return overrides[i];
    if (carry && carry.version === choice.version && carry.schema === choice.schemaKey && carry.inputs[i]) {
      const previous = carry.inputs[i];
      if (previous.value === undefined || field.validate(previous.value) && (!field.options || field.options.includes(previous.value))) return previous;
    }
    const value = keep ? decodeOperand(source.args[i]) : undefined;
    return { used: value !== undefined || !field.optional, value };
  }) ?? [];
  const dirty = !sameTarget || selection.capability !== source.capability || selection.name !== source.name ||
    Object.entries(overrides).some(([key, input]) => {
      const value = decodeOperand(source.args[Number(key)]);
      const present = value !== undefined || !choice?.fields[Number(key)]?.optional;
      return present !== input.used || (input.used && (input.value !== value || (input.text !== undefined && input.text !== String(value ?? ""))));
    }) || !!carry;
  const inputCallback=useRef(onInput);inputCallback.current=onInput;
  useLayoutEffect(() => {
    inputCallback.current?.({ids,componentId,selection,overrides,carry,fieldsAt,protectedOriginal},dirty);
  },[ids,componentId,selection,overrides,carry,fieldsAt,protectedOriginal,dirty]);
  useLayoutEffect(() => { if (!onInput && dirty !== pending) onDirty(dirty); }, [dirty, pending, onDirty, onInput]);
  function changeSelection(change: () => void) {
    if (!dirty) return change();
    if (data.confirmDiscard) {
      if (data.confirmDiscard()) change();
      return;
    }
    // Picking a device, component and command is one operation. An embedded
    // form needs an inline decision only when switching could drop user input.
    if (!Object.keys(overrides).length) return change();
    setPendingSwitch(() => change);
  }
  const clearFields = () => { setOverrides({}); setError(""); setAttempted(false); };
  function chooseTarget(deviceId: string, component: string) {
    changeSelection(() => {
      setCarry(choice && !choice.reason ? { version: choice.version, schema: choice.schemaKey, inputs } : null);
      setIds([deviceId]); setComponent(component); clearFields();
    });
  }
  function updateTargets(nextIds: string[]) {
    // Keep pending values visible. The new common definition validates them before commit.
    setIds(nextIds);
    setError("");
    setAttempted(false);
  }
  function commit(action: TargetChoice, values: FieldInput[], preserve: boolean) {
    try {
      const args = encodeInputs(action.fields, values, preserve ? source.args : []);
      apply(replaceCommand(draft, openedDraft, source.path, {
        deviceIds: ids, component: componentId, capability: action.capability, command: action.name, args, checkedChoice: action
      }), action.limited);
    } catch (err) { setError(err instanceof Error ? err.message : "입력한 값을 확인하세요."); }
  }
  function chooseAction(name: string) {
    const action = choices.find(candidate => candidate.name === name);
    if (!action || action.reason || protectedOriginal || originalUnknown) return;
    const changed = action.name !== selection.name || action.capability !== selection.capability;
    const select = () => {
      if (safe && !advanced && !action.fields.length && source.single && sameTarget && !carry) { commit(action, [], false); return; }
      if (!changed && !advanced && !dirty && action.fields.every((field,i) => !fieldError(field,i))) { cancel(); return; }
      if (changed) {
        setCarry(null); clearFields();
        setSelection({ capability: action.capability, name: action.name,
          original: sameTarget && action.capability === source.capability && action.name === source.name });
      }
      setFieldsAt(quickEntry);
    };
    if (changed) changeSelection(select);
    else select();
  }
  function update(i: number, input: FieldInput) {
    setError(""); setOverrides(previous => ({ ...previous, [i]: input }));
  }
  function fieldError(field: Field, i: number) {
    const input = inputs[i];
    if (!input.used && field.optional) return "";
    if (inputs.slice(0,i).some(v => !v.used)) return "앞의 설정값을 먼저 입력하세요.";
    if (input.value === undefined) return "값을 입력하세요.";
    if (!field.validate(input.value) || field.options && !field.options.includes(input.value) ||
      typeof input.value === "number" && Math.abs(input.value) > Number.MAX_SAFE_INTEGER) return "허용 범위 또는 형식에 맞는 값을 입력하세요.";
    return "";
  }
  const singleChoice = safe && sameTarget && !carry && choice.fields.length === 1 && !choice.fields[0].optional &&
    (!!choice.fields[0].options || choice.fields[0].kind === "boolean");
  const fieldIndex = typeof entry === "number" ? entry : 0;
  const options = safe && choice.fields[fieldIndex] ? scalarOptions(choice.fields[fieldIndex], inputs[fieldIndex].value) : undefined;
  const actionMenu = !advanced && entry === "command" && ids.length === 1 && !showFields && !!choices.length && !originalUnknown && !protectedOriginal;
  const valueMenu = !advanced && !actionMenu && !!options && (singleChoice || !showFields);
  const list = actionMenu || valueMenu;
  const message = loading ? "지원 정보 확인 중…" : active && "error" in active ? active.error :
    unknownRestriction ? "모든 기기의 지원 값을 확인하지 못했습니다. 추가한 기기를 제외하고 다시 시도하세요." :
    protectedOriginal || originalUnknown || overflow ? "기존 설정값을 확인할 수 없어 원문을 유지합니다." :
    active && "choices" in active && !choices.length ? "이 항목에는 제어할 동작이 없습니다." :
    choice?.reason ?? (!choice ? (selection.name ? "현재 동작의 지원 정보를 확인할 수 없습니다." : "동작을 선택하세요.") : "");
  const focusKey = [entry, selection.capability, selection.name, loading, list, !!choice, retry].join("/");
  if (pendingSwitch) {
    const prompt = <div className="command-editor" role="group" aria-label="입력값 확인"
      onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); setPendingSwitch(null); }
      }}>
      <p role="alert">선택을 바꾸면 입력한 값을 잃을 수 있습니다.</p>
      <div className="editor-edit-buttons">
        <button type="button" className="editor-button editor-button--text" data-initial-focus autoFocus
          onClick={() => setPendingSwitch(null)}>계속 편집</button>
        <button type="button" className="editor-button editor-button--primary"
          onClick={() => { setPendingSwitch(null); pendingSwitch(); }}>선택 변경</button>
      </div>
    </div>;
    return <AnchoredEditor anchorId={anchorId} label="입력값 확인" dirty cancel={() => setPendingSwitch(null)}>{prompt}</AnchoredEditor>;
  }
  const parts = targets[0]?.components ?? [];
  const showPart = parts.length > 0 && (parts.length > 1 || componentId !== "main" || parts[0].componentId !== componentId);
  const devicePicker = advanced && source.single && <label className="editor-edit-field"><ApiLabel label="기기" term="device"/>
    <select data-initial-focus value={ids[0]} disabled={originalUnknown || !!data.deviceList} onChange={event => {
      const next = data.devices.find(device => device.deviceId === event.target.value);
      const components = next?.components ?? [];
      chooseTarget(event.target.value, components.some(c => c.componentId === componentId) ? componentId : components.length === 1 ? components[0].componentId : "");
    }}>
      {!targets[0] && <option value={ids[0]}>{ids[0]} · 지원 정보 확인 불가</option>}
      {data.deviceList && targets[0] && <option value={ids[0]}>{deviceDisplayName(targets[0], data.devices)}</option>}
      {!data.deviceList && rooms.map(([room, devices]) => <optgroup label={room} key={room}>{devices.map(device =>
        <option key={device.deviceId} value={device.deviceId}>{deviceDisplayName(device, data.devices)}</option>)}</optgroup>)}
    </select>
  </label>;
  const fieldForm = <form className={advanced ? "command-editor editor-routine-form editor-settings-panel command-settings" : "command-editor"}
    aria-label={advanced ? "기기 제어하기" : "설정값 편집"}
    noValidate
    onSubmit={event => {
      event.preventDefault(); setAttempted(true);
      if (!safe) return;
      const invalid = choice.fields.findIndex((field,i) => fieldError(field,i));
      if (invalid >= 0) { document.getElementById(id + "-" + invalid)?.focus({ preventScroll: true }); return; }
      commit(choice, inputs, keep);
    }}>
    {advanced && <strong className="editor-form-heading">기기 제어하기</strong>}
    {advanced && source.singleCommand && data.deviceList && <div className="command-device-picker">
      {data.deviceList.state === "loading" ? <small role="status">기기 목록 확인 중…</small> : <>
        {data.deviceList.message && <small role="status">{data.deviceList.message}</small>}
        <button className="editor-button editor-button--text editor-button--compact" type="button"
          onClick={data.deviceList.retry}>기기 목록 다시 조회</button>
      </>}
    </div>}
    {advanced && source.single && ids.length === 1 && <div className="command-target-fields">
      {devicePicker}
      {showPart && <label className="editor-edit-field"><ApiLabel label="구성 요소" term="component"/>
        <select value={componentId} disabled={originalUnknown} onChange={event => chooseTarget(ids[0], event.target.value)}>
          {!parts.some(c => c.componentId === componentId) && <option value={componentId} disabled>{componentLabel(componentId) || "구성 요소 선택"}</option>}
          {parts.map(c => <option key={c.componentId} value={c.componentId}>{componentLabel(c.componentId)}</option>)}
        </select>
      </label>}
      <label className="editor-edit-field"><ApiLabel label="항목" term="capability"/>
        <select value={selection.capability} disabled={originalUnknown || protectedOriginal || !capabilities.length} onChange={event => {
          const capability = event.target.value;
          changeSelection(() => {
            setSelection({ capability, name: "", original: false }); setCarry(null); clearFields();
          });
        }}>
          {!capabilities.includes(selection.capability) && <option value={selection.capability} disabled>
            {inspectingOriginal && selection.capability ? capabilityLabel(selection.capability) : "항목 선택"}
          </option>}
          {capabilities.map(cap => <option key={cap} value={cap}>{capabilityLabel(cap)}</option>)}
        </select>
      </label>
      {choices.length === 1 && choice && !choice.reason ?
        <div className="editor-edit-field">동작 <span className="command-only-action">{choice.label}</span></div> :
        <label className="editor-edit-field">동작
          <select data-initial-focus value={selection.name} disabled={originalUnknown || protectedOriginal || !choices.length} onChange={event => chooseAction(event.target.value)}>
            {!choice && <option value={selection.name} disabled>{selection.name && (inspectingOriginal || capabilities.includes(selection.capability)) ?
              commandLabel(selection.capability, selection.name) : "동작 선택"}</option>}
            {choices.map(c => <option key={c.name} value={c.name} disabled={!!c.reason}>{c.label}</option>)}
          </select>
        </label>}
    </div>}
    {advanced && groupEditable && (ids.length > 1 || !source.single) &&
      <div className="command-target-list" role="group" aria-label="선택한 기기">
        <small>기기 {ids.length}대{componentId !== "main" && ` · ${componentLabel(componentId)}`} · {choice?.label ?? commandLabel(selection.capability, source.name)}</small>
        {ids.map((deviceId, i) => {
          const device = targets[i];
          const label = device ? deviceDisplayName(device, data.devices) : deviceId;
          return <div key={deviceId}><span>{label}</span>
            {ids.length > 1 && <button type="button" className="editor-button editor-button--text editor-button--compact"
              aria-label={label + " 대상에서 제외"} onClick={() => updateTargets(ids.filter(id => id !== deviceId))}>제외</button>}
          </div>;
        })}
      </div>}
    {!advanced && groupChanged && <small>기기 변경 포함 · {targets.map((device,i) =>
      device ? deviceDisplayName(device, data.devices) : ids[i]).join(", ")}</small>}
    {message && <p role="status" className="command-hint">{message}</p>}
    {!advanced && choice && !selection.original && <strong>{choice.label}</strong>}
    {active && "error" in active && <button data-initial-focus type="button" className="editor-button editor-button--text" onClick={() => setRetry(n => n + 1)}>다시 조회</button>}
    {safe && choice.fields.map((field,i) => <ArgumentField key={selection.name + i} id={id + "-" + i}
      field={field} input={inputs[i]} initial={i === fieldIndex}
      error={attempted ? fieldError(field,i) : undefined} onChange={input => update(i, input)}/>)}
    {advanced && groupEditable && !data.deviceList && otherRooms.length > 0 &&
      <label className="editor-edit-field command-add-target"><ApiLabel label="함께 제어할 기기" term="device"/>
        <select value="" disabled={!safe} onChange={event => {
          const next = event.target.value;
          if (next && !ids.includes(next)) updateTargets([...ids, next]);
        }}>
          <option value="" disabled>기기 추가</option>
          {otherRooms.map(([room, devices]) => <optgroup key={room} label={room}>{devices.map(device =>
            <option key={device.deviceId} value={device.deviceId}>{deviceDisplayName(device, data.devices)}</option>)}</optgroup>)}
        </select>
      </label>}
    {advanced && details}
    {error && <p className="editor-validate" role="alert">{error}</p>}
    <EditActions onCancel={cancel} disabled={!safe} hideConfirm={!advanced && !safe}/>
  </form>;
  return <AnchoredEditor key={anchorId} anchorId={anchorId} label={advanced ? "기기 제어하기" : entry === "command" ? "동작 선택" : "설정값 편집"}
    list={list} focusKey={advanced ? "details" : focusKey} dirty={dirty} cancel={cancel}>
    {actionMenu ? <ChoiceMenu id={anchorId + "-panel"} label="동작 선택" value={selection.name}
      options={choices.map(c => ({ value: c.name, label: c.label, disabled: !!c.reason, reason: c.reason }))} onSelect={chooseAction}/>
    : valueMenu ? <ChoiceMenu id={anchorId + "-panel"} label={fieldName(choice!.fields[fieldIndex])}
      value={JSON.stringify(inputs[fieldIndex].value)} options={options!}
      onSelect={value => {
        const input = { used: true, value: JSON.parse(value) };
        if (singleChoice) commit(choice, [input], keep);
        else { update(fieldIndex, input); setFieldsAt(quickEntry); }
      }}/> : fieldForm}
    {list && error && <p className="editor-validate" role="alert">{error}</p>}
  </AnchoredEditor>;
}
