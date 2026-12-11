import type { Field, InputValue, Scalar } from "./command-input";
import type { ChoiceOption } from "./ChoiceMenu";

// Keep incomplete numeric text (including a sign or decimal point) until validation.
export type FieldInput = InputValue & { text?: string };

export function scalarOptions(field: Field, current: Scalar | undefined): ChoiceOption[] | undefined {
  const values = field.options ?? (field.kind === "boolean" ? [true, false] : undefined);
  if (!values) return;
  const options: ChoiceOption[] = values.map(value => ({
    value: JSON.stringify(value), label: field.alternatives.get(value) ??
      (value === true ? "참" : value === false ? "거짓" : value === "" ? "빈 문자열" : String(value))
  }));
  if (current !== undefined && !values.includes(current)) {
    options.unshift({ value: JSON.stringify(current), label: String(current) + " · 현재 값", disabled: true, reason: "지원 정보 확인 불가" });
  }
  return options;
}

export function ArgumentField({ field, input, id, error, onChange, initial }: {
  field: Field; input: FieldInput; id: string; error?: string; onChange: (v: FieldInput) => void; initial: boolean;
}) {
  const options = scalarOptions(field, input.value);
  const attrs = { id, "data-initial-focus": initial && input.used || undefined, "aria-invalid": error ? true as const : undefined,
    "aria-describedby": [field.hint && id + "-hint", error && id + "-error"].filter(Boolean).join(" ") || undefined };
  const numeric = field.kind === "number" || field.kind === "integer";
  return <div className="editor-edit-field">
    <label htmlFor={id}>{field.label}</label>
    {field.optional && <label className="command-optional"><input type="checkbox" checked={input.used}
      data-initial-focus={initial && !input.used || undefined}
      onChange={event => onChange({ ...input, used: event.target.checked })}/>{field.label} 입력 (선택)</label>}
    {input.used && (options ? <select {...attrs} value={JSON.stringify(input.value) ?? ""}
      onChange={event => onChange({ used: true, value: JSON.parse(event.target.value) })}>
      <option value="" disabled>값 선택</option>
      {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select> : <input {...attrs} type="text" inputMode={numeric ? "decimal" : undefined}
      value={input.text ?? (input.value === undefined ? "" : String(input.value))}
      onChange={event => {
        const text = event.target.value;
        if (!numeric) { onChange({ used: true, value: text }); return; }
        const parsed = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : undefined;
        onChange({ used: true, value: parsed, text });
      }}/>)}
    {input.used && field.kind === "string" && !options && input.value === undefined && field.validate("") &&
      <button type="button" className="editor-button editor-button--text editor-button--compact" onClick={() => onChange({ used: true, value: "" })}>빈 문자열 사용</button>}
    {field.hint && input.used && <small id={id + "-hint"}>{field.hint}</small>}
    {error && <small className="editor-validate" id={id + "-error"} role="alert">{error}</small>}
  </div>;
}
