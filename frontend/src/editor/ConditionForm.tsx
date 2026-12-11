import { useEffect, useId, useState } from "react";
import { isConnectionError } from "./api";
import type { CommandData } from "./CommandForm";
import { ArgumentField, scalarOptions, type FieldInput } from "./ArgumentField";
import { AnchoredEditor } from "./AnchoredEditor";
import { ChoiceMenu } from "./ChoiceMenu";
import { decodeOperand, encodeInputs, fieldFor, type Field, type InputValue } from "./command-input";
import { getRuleValue, replaceConditionLiteral, type ConditionLiteral, type RuleJson } from "./draft-model";
import { EditActions } from "./ui";
import { conditionValueLabel } from "./command-labels";

export function ConditionForm({ literal, data, draft, openedDraft, anchorId, onDirty, apply, cancel, savedInput, onInput }: {
  literal: ConditionLiteral; data: CommandData; draft: RuleJson; openedDraft: RuleJson;
  anchorId: string; onDirty: (dirty: boolean) => void; apply: (draft: RuleJson) => void; cancel: () => void;
  savedInput?:FieldInput;onInput?:(input:FieldInput,dirty:boolean)=>void;
}) {
  const id = useId();
  const original = getRuleValue(openedDraft,literal.path);
  const [input,setInput] = useState<FieldInput>(savedInput ?? { used: true, value: decodeOperand(original) });
  const [result,setResult] = useState<Field | string | null>(null);
  const [error,setError] = useState("");
  const [retry,setRetry] = useState(0);

  const targetKey = JSON.stringify([literal.deviceIds,literal.component,literal.capability,literal.attribute]);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    const contexts = literal.deviceIds.map(deviceId => {
      const device = data.devices.find(d => d.deviceId === deviceId);
      const component = device?.components?.find(c => c.componentId === literal.component) as { capabilityVersions?: Record<string,number> } | undefined;
      return data.load({ locationId:data.locationId,deviceId,componentId:literal.component,capabilityId:literal.capability,
        version:component?.capabilityVersions?.[literal.capability], purpose:"condition" },controller.signal);
    });
    Promise.all(contexts).then(contexts => {
      if (controller.signal.aborted) return;
      const schemas = contexts.map(c => c.normalized.attributeValueSchemas.find(a => a.attribute === literal.attribute)?.valueSchema);
      if (!schemas[0] || schemas.some(schema => JSON.stringify(schema) !== JSON.stringify(schemas[0]))) {
        throw new Error("선택한 기기에서 같은 속성 값 정의를 확인하지 못했습니다.");
      }
      try {
        const field = fieldFor(literal.label,false,schemas[0],"");
        for (const value of field.options ?? []) {
          const label=conditionValueLabel(literal.capability,literal.attribute,value);
          if(label) field.alternatives.set(value,label);
        }
        setResult(field);
      } catch { throw new Error("이 속성의 형식 또는 제약은 간편 편집을 지원하지 않습니다."); }
    }).catch(err => {
      if (controller.signal.aborted) return;
      if (isConnectionError(err)) data.onConnectionError?.();
      setResult(err instanceof Error ? err.message : "속성 정의를 불러오지 못했습니다.");
    });
    return () => controller.abort();
  },[data.load,data.locationId,data.devices,data.onConnectionError,targetKey,retry]);
  const field = typeof result === "object" ? result : null;
  const options = field && scalarOptions(field, input.value);
  const originalValue = decodeOperand(original);
  const dirty = input.value !== originalValue || (input.text !== undefined && input.text !== String(originalValue ?? ""));
  function commit(value: InputValue) {
    if (!field) return;
    try {
      const [operand] = encodeInputs([field], [value], original === undefined ? [] : [original]);
      apply(replaceConditionLiteral(draft, openedDraft, literal.path, operand));
    } catch (err) {
      setError(err instanceof Error && err.message.includes("다시 여세요") ? err.message : "허용 범위 또는 형식에 맞는 값을 입력하세요.");
      document.getElementById(id)?.focus({ preventScroll: true });
    }
  }
  return <AnchoredEditor anchorId={anchorId} label="조건 값 편집" dirty={dirty} list={!!options}
    focusKey={result === null ? "loading" : typeof result === "string" ? "error" : "ready"} cancel={cancel}>
    {options ? <ChoiceMenu id={anchorId + "-panel"} label={literal.label} options={options} value={JSON.stringify(input.value)}
      onSelect={value => commit({ used: true, value: JSON.parse(value) })}/> :
      <form className="command-editor" aria-label="조건 값 편집" noValidate onSubmit={event => { event.preventDefault(); commit(input); }}>
        {result === null ? <p role="status">속성 값 확인 중…</p> :
          typeof result === "string" ? <><p role="status">{result}</p>
            <button type="button" data-initial-focus className="editor-button editor-button--text" onClick={() => setRetry(n => n + 1)}>다시 조회</button></> :
          <ArgumentField field={result} input={input} id={id} error={error} initial onChange={next => {
            setInput(next); setError("");
            const dirty=next.value !== originalValue || (next.text !== undefined && next.text !== String(originalValue ?? ""));
            if(onInput)onInput(next,dirty);else onDirty(dirty);
          }}/>}
        <EditActions onCancel={cancel} hideConfirm={!field}/>
      </form>}
    {options && error && <p role="alert" className="editor-validate">{error}</p>}
  </AnchoredEditor>;
}
