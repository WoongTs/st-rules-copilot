import { ConditionPanel, type PanelProps } from "./ConditionSettingsForm";
import { DURATION_UNIT_LABELS } from "./draft-model";
import { CLOCK_UNITS, type TimePointInput } from "./schedule-edit";
import { replaceTimeCondition, type TimeConditionInput, type TimeConditionSource } from "./time-condition-edit";
import "./styles/schedule.css";

export function TimeConditionForm({ source, savedInput, onInput, ...panel }: PanelProps & {
  source: TimeConditionSource; savedInput?: TimeConditionInput;
  onInput: (input: TimeConditionInput, dirty: boolean) => void;
}) {
  const { draft, openedDraft } = panel;
  const input = savedInput ?? source.input;
  const title = input.length === 2 ? "시간 구간" : "시간 조건";
  const changed = (next: TimeConditionInput) => JSON.stringify(next) !== JSON.stringify(source.input);
  function update(index: number, value: TimePointInput) {
    const next = input.map((point, i) => i === index ? value : point);
    onInput(next, changed(next));
  }

  return <ConditionPanel {...panel} title={title} className="editor-schedule-form" dirty={changed(input)}
    build={() => replaceTimeCondition(draft, openedDraft, source.path, input)}>
      {input.map((point, i) => {
        const { key, label, integer, context } = source.fields[i];
        const initial = source.input[i];
        return point.kind === "clock" ? <label key={key} className="editor-edit-field">
          {label}
          <input data-initial-focus={i === 0 || undefined} type="time" step={initial.kind === "clock" && initial.time.length > 5 ? 1 : 60}
            value={point.time} onChange={event => update(i, { kind: "clock", time: event.target.value })} />
          {context && <small>{context}</small>}
        </label> : <fieldset key={key} className="editor-schedule-days">
          <legend>{label}{context}</legend>
          <div className="editor-schedule-offset editor-schedule-offset--solar">
            <select aria-label={label + " 일출 또는 일몰"} value={point.reference}
              onChange={event => update(i, { ...point, reference: event.target.value === "Sunrise" ? "Sunrise" : "Sunset" })}>
              <option value="Sunrise">일출</option><option value="Sunset">일몰</option>
            </select>
            <input type="text" aria-label={label + " 간격"} inputMode={integer ? "numeric" : "decimal"}
              data-initial-focus={i === 0 || undefined} value={point.amount}
              onChange={event => update(i, { ...point, amount: event.target.value })} />
            <select aria-label={label + " 단위"} value={point.unit}
              onChange={event => update(i, { ...point, unit: event.target.value })}>
              {Object.keys(CLOCK_UNITS).map(unit => <option key={unit} value={unit}>{DURATION_UNIT_LABELS[unit]}</option>)}
            </select>
            <select aria-label={label + " 전후"} value={point.before ? "before" : "after"}
              onChange={event => update(i, { ...point, before: event.target.value === "before" })}>
              <option value="before">전</option><option value="after">후</option>
            </select>
          </div>
        </fieldset>;
      })}
  </ConditionPanel>;
}
