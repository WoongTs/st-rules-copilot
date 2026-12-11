import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnchoredEditor } from "./AnchoredEditor";
import type { DeviceSummary } from "../types";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import { isConnectionError } from "./api";
import type { ContextTarget } from "./command-context";
import { commandChoices, decodeOperand, encodeInputs, type CommandChoice, type Field } from "./command-input";
import { ArgumentField, scalarOptions, type FieldInput } from "./ArgumentField";
import { deviceDisplayName } from "./display-model";
import { replaceCommand, type CommandSource, type RuleJson } from "./draft-model";
import { EditActions } from "./ui";

import { ChoiceMenu } from "./ChoiceMenu";
import type { createContextPool } from "./command-context";

export interface CommandData {
  locationId: string; devices: DeviceSummary[];
  load: (target: ContextTarget, signal: AbortSignal) => Promise<CapabilityContext>;
  onConnectionError?: () => void;
  display?: Pick<ReturnType<typeof createContextPool>, "peek" | "subscribe" | "getSnapshot">;
}
type Result = { choices: CommandChoice[] } | { error: string };
type Component = NonNullable<DeviceSummary["components"]>[number] & { capabilityVersions?: Record<string,number> };

function joinChoices(contexts: CapabilityContext[]): CommandChoice[] {
  const [first,...others] = contexts.map(commandChoices);
  return (first ?? []).map(choice => {
    for (const choices of others) {
      const other = choices.find(c => c.name === choice.name && c.version === choice.version);
      if (!other || other.reason || choice.schemaKey !== other.schemaKey) {
        return { ...choice, reason: "모든 대상 기기에서 같은 명령 정의를 확인할 수 없습니다." };
      }
      choice.limited ||= other.limited;
      choice.fields.forEach((field,i) => {
        const values = other.fields[i].options;
        if (values) field.options = (field.options ?? values).filter(v => values.includes(v));
        if (field.options && !field.options.length) choice.reason = "대상 기기에 공통으로 지원되는 값이 없습니다.";
      });
    }
    return choice;
  });
}

function useChoices(data: CommandData, ids: string[], componentId: string, capabilities: string[], first: string, retry: number) {
  const scope = JSON.stringify([data.locationId,ids,componentId,retry]);
  const [results,setResults] = useState<{scope:string;data:Record<string,Result>}>({scope,data:{}});
  const batch = useRef<{ controller: AbortController; requested: Set<string> } | null>(null);
  useEffect(() => {
    const current = { controller: new AbortController(), requested: new Set<string>() };
    batch.current = current;
    setResults({scope,data:{}});
    return () => current.controller.abort();
  }, [ids, componentId, data.load, retry]);
  useEffect(() => {
    const current = batch.current!;
    const signal = current.controller.signal;
    const candidates = capabilities.filter(c => c === first);
    for (const capabilityId of candidates) {
      if (current.requested.has(capabilityId)) continue;
      current.requested.add(capabilityId);
      const reads = ids.map(deviceId => {
        const component: Component | undefined = data.devices.find(d => d.deviceId === deviceId)?.components?.find(c => c.componentId === componentId);
        return data.load({ locationId: data.locationId, deviceId, componentId, capabilityId, version: component?.capabilityVersions?.[capabilityId] }, signal);
      });
      Promise.all(reads).then(contexts => {
        if (signal.aborted) return;
        if (contexts.some(c => !c.definition || !c.definition.commands)) throw new Error("명령 정의를 읽지 못했습니다.");
        const choices = joinChoices(contexts);
        setResults(previous => previous.scope === scope ? { scope, data:{ ...previous.data,[capabilityId]:{ choices } } } : previous);
      }).catch(error => {
        if (signal.aborted) return;
        if (isConnectionError(error)) data.onConnectionError?.();
        setResults(previous => previous.scope === scope ? { scope,data:{ ...previous.data,[capabilityId]:{ error:error instanceof Error ? error.message : "조회하지 못했습니다." } } } : previous);
      });
    }
  }, [ids, componentId, capabilities, first, data.load, data.locationId, data.devices, data.onConnectionError, retry]);
  return results.scope === scope ? results.data : {};
}

export type CommandEntry = "command" | "details" | number;
export type CommandFormSnapshot = {
  ids: string[]; componentId: string; selection: {capability:string;name:string;original:boolean};
  overrides: Record<number,FieldInput>; carry: {version:number;schema:string;inputs:FieldInput[]} | null;
  fieldsAt: CommandEntry | null; protectedOriginal: boolean;
};

export function CommandForm({ source, draft, openedDraft, data, entry, quickEntry, anchorId, pending, onDirty, apply, cancel, savedInput, onInput }: {
  source: CommandSource; draft: RuleJson; openedDraft: RuleJson; data: CommandData;
  entry: CommandEntry; quickEntry: CommandEntry; anchorId: string; pending: boolean;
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
  const [attempted, setAttempted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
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
  const active = results[selection.capability];
  const choices = active && "choices" in active ? active.choices : [];
  const choice = choices.find(c => c.name === selection.name);
  const loading = capabilities.includes(selection.capability) && !active;
  const sameTarget = componentId === source.component && ids.length === source.deviceIds.length && ids.every((v,i) => v === source.deviceIds[i]);
  const inspectingOriginal = selection.original && sameTarget && !carry;
  const overflow = !!choice && selection.original && source.args.length > choice.fields.length;
  const originalUnknown = inspectingOriginal && source.args.length > 0 &&
    (!choice || !!choice.reason || overflow);
  useEffect(() => {
    if (inspectingOriginal && active && "choices" in active) setProtectedOriginal(originalUnknown);
  }, [inspectingOriginal, active, originalUnknown]);
  const safe = !!choice && !choice.reason && !overflow && !originalUnknown && !protectedOriginal;
  const keep = !!choice && sameTarget && selection.original && selection.name === source.name &&
    selection.capability === source.capability && (!carry || (carry.version === choice.version && carry.schema === choice.schemaKey));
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
  const allowDiscard = () => !dirty || window.confirm("입력 중인 값을 지우고 계속할까요?");
  const clearFields = () => { setOverrides({}); setError(""); setAttempted(false); };
  function chooseTarget(deviceId: string, component: string) {
    if (!allowDiscard()) return;
    setCarry(choice && !choice.reason ? { version: choice.version, schema: choice.schemaKey, inputs } : null);
    setIds([deviceId]); setComponent(component); clearFields();
  }
  function commit(action: CommandChoice, values: FieldInput[], preserve: boolean) {
    try {
      const args = encodeInputs(action.fields, values, preserve ? source.args : []);
      apply(replaceCommand(draft, openedDraft, source.path, {
        deviceIds: ids, component: componentId, capability: action.capability, command: action.name, args
      }), action.limited);
    } catch (err) { setError(err instanceof Error ? err.message : "입력한 값을 확인하세요."); }
  }
  function chooseAction(name: string) {
    const action = choices.find(candidate => candidate.name === name);
    if (!action || action.reason || protectedOriginal || originalUnknown) return;
    const changed = action.name !== selection.name || action.capability !== selection.capability;
    if (changed && !allowDiscard()) return;
    if (safe && !advanced && !action.fields.length && source.single && sameTarget && !carry) { commit(action, [], false); return; }
    if (!changed && !advanced && !dirty && action.fields.every((field,i) => !fieldError(field,i))) { cancel(); return; }
    if (changed) {
      setCarry(null); clearFields();
      setSelection({ capability: action.capability, name: action.name,
        original: sameTarget && action.capability === source.capability && action.name === source.name });
    }
    setFieldsAt(quickEntry);
  }
  function update(i: number, input: FieldInput) {
    setError(""); setOverrides(previous => ({ ...previous, [i]: input }));
  }
  function fieldError(field: Field, i: number) {
    const input = inputs[i];
    if (!input.used && field.optional) return "";
    if (inputs.slice(0,i).some(v => !v.used)) return "앞의 선택 인수를 먼저 입력하세요.";
    if (input.value === undefined) return "값을 입력하세요.";
    if (!field.validate(input.value) || field.options && !field.options.includes(input.value) ||
      typeof input.value === "number" && Math.abs(input.value) > Number.MAX_SAFE_INTEGER) return "허용 범위 또는 형식에 맞는 값을 입력하세요.";
    return "";
  }
  const singleChoice = safe && sameTarget && !carry && choice.fields.length === 1 && !choice.fields[0].optional &&
    (!!choice.fields[0].options || choice.fields[0].kind === "boolean");
  const fieldIndex = typeof entry === "number" ? entry : 0;
  const options = safe && choice.fields[fieldIndex] ? scalarOptions(choice.fields[fieldIndex], inputs[fieldIndex].value) : undefined;
  const actionMenu = !advanced && entry === "command" && !showFields && !!choices.length && !originalUnknown && !protectedOriginal;
  const valueMenu = !advanced && !actionMenu && !!options && (singleChoice || !showFields);
  const list = actionMenu || valueMenu;
  const message = loading ? "지원 정보 확인 중…" : active && "error" in active ? active.error :
    protectedOriginal || originalUnknown || overflow ? "기존 인수의 전체 구조를 확인할 수 없어 원문을 유지합니다." :
    choice?.reason ?? (!choice ? (selection.name ? "현재 동작의 지원 정보를 확인할 수 없습니다." : "동작을 선택하세요.") : "");
  const focusKey = [entry, selection.capability, selection.name, loading, list, !!choice, retry].join("/");
  useLayoutEffect(() => {
    if (advanced) form.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus({ preventScroll: true });
  }, [advanced]);
  const fieldForm = <form ref={form} className="command-editor" aria-label={advanced ? "명령 상세 편집" : "명령 값 편집"}
    noValidate onKeyDown={event => { if (advanced && event.key === "Escape") { event.preventDefault(); cancel(); } }}
    onSubmit={event => {
      event.preventDefault(); setAttempted(true);
      if (!safe) return;
      const invalid = choice.fields.findIndex((field,i) => fieldError(field,i));
      if (invalid >= 0) { document.getElementById(id + "-" + invalid)?.focus({ preventScroll: true }); return; }
      commit(choice, inputs, keep);
    }}>
    {advanced && source.single && <div className="command-target-fields">
      <label className="editor-edit-field">기기
        <select value={ids[0]} disabled={originalUnknown} onChange={event => {
          const next = data.devices.find(device => device.deviceId === event.target.value);
          const components = next?.components ?? [];
          chooseTarget(event.target.value, components.some(c => c.componentId === componentId) ? componentId : components.length === 1 ? components[0].componentId : "");
        }}>
          {!targets[0] && <option value={ids[0]}>{ids[0]} · 지원 정보 확인 불가</option>}
          {rooms.map(([room, devices]) => <optgroup label={room} key={room}>{devices.map(device =>
            <option key={device.deviceId} value={device.deviceId}>{deviceDisplayName(device, data.devices)}</option>)}</optgroup>)}
        </select>
      </label>
      {(targets[0]?.components?.length ?? 0) > 0 && <label className="editor-edit-field">컴포넌트
        <select value={componentId} disabled={originalUnknown} onChange={event => chooseTarget(ids[0], event.target.value)}>
          {!targets[0]?.components?.some(c => c.componentId === componentId) && <option value={componentId}>{componentId || "컴포넌트 선택"}</option>}
          {targets[0]?.components?.map(c => <option key={c.componentId}>{c.componentId}</option>)}
        </select>
      </label>}
      <label className="editor-edit-field">기능
        <select value={selection.capability} disabled={originalUnknown || protectedOriginal} onChange={event => {
          if (!allowDiscard()) return;
          setSelection({ capability: event.target.value, name: "", original: false }); setCarry(null); clearFields();
        }}>
          {!capabilities.includes(selection.capability) && <option value={selection.capability}>{selection.capability || "기능 선택"}</option>}
          {capabilities.map(cap => <option key={cap}>{cap}</option>)}
        </select>
      </label>
      <label className="editor-edit-field">동작
        <select data-initial-focus value={selection.name} disabled={originalUnknown || protectedOriginal || !choices.length} onChange={event => chooseAction(event.target.value)}>
          {!choice && <option value={selection.name}>{selection.name || "동작 선택"}</option>}
          {choices.map(c => <option key={c.name} value={c.name} disabled={!!c.reason}>{c.label}</option>)}
        </select>
      </label>
    </div>}
    {message && <p role="status" className="command-hint">{message}</p>}
    {!advanced && choice && !selection.original && <strong>{choice.label}</strong>}
    {active && "error" in active && <button data-initial-focus type="button" className="editor-button editor-button--text" onClick={() => setRetry(n => n + 1)}>다시 조회</button>}
    {safe && choice.fields.map((field,i) => <ArgumentField key={selection.name + i} id={id + "-" + i}
      field={field} input={inputs[i]} initial={i === fieldIndex}
      error={attempted ? fieldError(field,i) : undefined} onChange={input => update(i, input)}/>)}
    {error && <p className="editor-validate" role="alert">{error}</p>}
    <EditActions onCancel={cancel} disabled={!safe} hideConfirm={!safe}/>
  </form>;
  if (advanced) return <div className="command-advanced">{fieldForm}</div>;
  return <AnchoredEditor anchorId={anchorId} label={entry === "command" ? "기기 명령 편집" : "명령 값 편집"}
    list={list} focusKey={focusKey} dirty={dirty} cancel={cancel}>
    {actionMenu ? <ChoiceMenu id={anchorId + "-panel"} label="동작 선택" value={selection.name}
      options={choices.map(c => ({ value: c.name, label: c.label, disabled: !!c.reason, reason: c.reason }))} onSelect={chooseAction}/>
    : valueMenu ? <ChoiceMenu id={anchorId + "-panel"} label={choice!.fields[fieldIndex].label}
      value={JSON.stringify(inputs[fieldIndex].value)} options={options!}
      onSelect={value => {
        const input = { used: true, value: JSON.parse(value) };
        if (singleChoice) commit(choice, [input], keep);
        else { update(fieldIndex, input); setFieldsAt(quickEntry); }
      }}/> : fieldForm}
    {list && error && <p className="editor-validate" role="alert">{error}</p>}
  </AnchoredEditor>;
}
