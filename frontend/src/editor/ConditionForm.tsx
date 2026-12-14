import { useEffect, useId, useState } from "react";
import type { CapabilityContext } from "../../../worker/src/capability-context";
import type { CommandFormData } from "./CommandForm";
import { ArgumentField, scalarOptions } from "./ArgumentField";
import { AnchoredEditor } from "./AnchoredEditor";
import { ChoiceMenu } from "./ChoiceMenu";
import { encodeInputs, fieldFor, type Field } from "./command-fields";
import { getRuleValue, replaceConditionLiteral, type ConditionLiteral, type RuleCondition, type RuleJson } from "./draft-model";
import { EditActions } from "./ui";
import { attributeLabel, conditionValueLabel } from "./command-labels";
import { operators } from "./comparison-edit";
import { quickCondition, quickConditionDirty, type QuickConditionInput } from "./quick-condition";

export type { QuickConditionInput } from "./quick-condition";

export function ConditionForm({ literal, condition, data, draft, openedDraft, anchorId, onDirty, apply, cancel, savedInput, onInput }: {
  literal: ConditionLiteral; condition?: RuleCondition; data: CommandFormData; draft: RuleJson; openedDraft: RuleJson;
  anchorId: string; onDirty: (dirty: boolean) => void; apply: (draft: RuleJson) => void; cancel: () => void;
  savedInput?: QuickConditionInput; onInput?: (input: QuickConditionInput, dirty: boolean) => void;
}) {
  const id = useId();
  const quick = quickCondition(openedDraft, literal, condition);
  const [input,setInput] = useState<QuickConditionInput>(savedInput ?? quick.initial);
  const [result,setResult] = useState<{ field: Field; context: CapabilityContext } | string | null>(null);
  const [error, setError] = useState<{ target: string; message: string }>();
  const [retry,setRetry] = useState(0);

  const targetKey = JSON.stringify([literal.deviceIds,literal.component,literal.capability,literal.attribute]);
  const bound = literal.path.at(-1);
  const item = bound === "start" || bound === "end" ? literal.label : attributeLabel(literal.capability, literal.attribute) ?? literal.label;
  const withUnit = (name: string) => literal.unit ? `${name} (${literal.unit})` : name;
  const label = withUnit(item);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    const contexts = literal.deviceIds.map(async deviceId => {
      const device = data.devices.find(d => d.deviceId === deviceId);
      const component = device?.components?.find(c => c.componentId === literal.component) as { capabilityVersions?: Record<string,number> } | undefined;
      const version = component?.capabilityVersions?.[literal.capability];
      const context = await data.load({ locationId:data.locationId,deviceId,componentId:literal.component,capabilityId:literal.capability,
        version, purpose:"condition" },controller.signal);
      if (context.deviceId !== deviceId || context.componentId !== literal.component ||
          context.capabilityId !== literal.capability || version !== undefined && context.capabilityVersion !== version)
        throw new Error("선택한 기기와 조회 결과가 다릅니다.");
      return context;
    });
    Promise.all(contexts).then(contexts => {
      if (controller.signal.aborted) return;
      const schemas = contexts.map(c => c.normalized.attributeValueSchemas.find(a => a.attribute === literal.attribute)?.valueSchema);
      if (!schemas[0] || schemas.some(schema => JSON.stringify(schema) !== JSON.stringify(schemas[0]))) {
        throw new Error("선택한 기기에서 같은 항목을 확인하지 못했습니다.");
      }
      try {
        const field = fieldFor(label,false,schemas[0],"",data.compileSchema);
        for (const value of field.options ?? []) {
          const option=conditionValueLabel(literal.capability,literal.attribute,value);
          if(option) field.alternatives.set(value,option);
        }
        setResult({ field, context: contexts[0] });
      } catch { throw new Error("이 항목은 간편 편집을 지원하지 않습니다."); }
    }).catch(err => {
      if (controller.signal.aborted) return;
      data.onLoadError?.(err);
      setResult(err instanceof Error ? err.message : "항목을 불러오지 못했습니다.");
    });
    return () => controller.abort();
  },[data.load,data.locationId,data.devices,data.onLoadError,data.compileSchema,targetKey,label,retry]);
  const ready = typeof result === "object" ? result : null;
  const options = ready && !quick.save && scalarOptions(ready.field, input.value);
  const dirty = quickConditionDirty(input, quick.initial);
  const title = input.end ? "범위 편집" : label + " 편집";
  function update(next: QuickConditionInput) {
    setInput(next);
    setError(undefined);
    const changed = quickConditionDirty(next, quick.initial);
    if (onInput) onInput(next, changed);
    else onDirty(changed);
  }
  function commit(value: QuickConditionInput) {
    if (!ready) return;
    try {
      if (quick.save) {
        apply(quick.save(draft, value, ready.context, data.compileSchema));
        return;
      }
      const original = getRuleValue(openedDraft, literal.path);
      const [operand] = encodeInputs([ready.field], [value], original === undefined ? [] : [original]);
      apply(replaceConditionLiteral(draft, openedDraft, literal.path, operand));
    } catch (err) {
      const message = err instanceof Error && (quick.save || err instanceof RangeError || err.message.includes("다시 여세요"))
        ? err.message : "허용 범위 또는 형식에 맞는 값을 입력하세요.";
      const target = value.end && ready.field.validate(value.value) && !ready.field.validate(value.end.value) ? id + "-end" : id;
      setError({ target, message });
      document.getElementById(target)?.focus({ preventScroll: true });
    }
  }
  return <AnchoredEditor anchorId={anchorId} label={title} dirty={dirty} list={!!options}
    focusKey={result === null ? "loading" : typeof result === "string" ? "error" : "ready"} cancel={cancel}>
    {options ? <ChoiceMenu id={anchorId + "-panel"} label={label} options={options} value={JSON.stringify(input.value)}
      onSelect={value => commit({ used: true, value: JSON.parse(value) })}/> :
      <form className={quick.save ? "command-editor editor-routine-form" : "command-editor"} aria-label={title}
        noValidate onSubmit={event => { event.preventDefault(); commit(input); }}>
        {result === null ? <p role="status">불러오는 중…</p> :
          typeof result === "string" ? <><p role="status">{result}</p>
            <button type="button" data-initial-focus className="editor-button editor-button--text" onClick={() => setRetry(n => n + 1)}>다시 시도</button></> :
          <>
            <ArgumentField field={result.field} input={input} id={id} initial
              error={error?.target === id ? error.message : undefined}
              onChange={next => update({ ...next, operator: input.operator, end: input.end })}/>
            {input.end && <ArgumentField field={{ ...result.field, label: withUnit("끝값") }} input={input.end}
              id={id + "-end"} initial={false} error={error?.target === id + "-end" ? error.message : undefined}
              onChange={end => update({ ...input, end })}/>}
            {input.operator && <label className="editor-edit-field">비교 방식
              <select value={input.operator} onChange={e => update({ ...input, operator: e.target.value as keyof typeof operators })}>
                {Object.entries(operators).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
            </label>}
          </>}
        <EditActions onCancel={cancel} hideConfirm={!ready}/>
      </form>}
    {options && error && <p role="alert" className="editor-validate">{error.message}</p>}
  </AnchoredEditor>;
}
