import { useId, useState } from "react";
import { AnchoredEditor } from "./AnchoredEditor";
import { DURATION_UNIT_LABELS, type RuleJson } from "./draft-model";
import { CLOCK_UNITS, WEEKDAYS, replaceSchedule, type ScheduleInput, type ScheduleSource } from "./schedule-edit";
import { EditActions } from "./ui";
import { scheduleLabels } from "./command-labels";
import "./styles/schedule.css";

const DAY_NAMES = ["월", "화", "수", "목", "금", "토", "일"];
const PRESETS = [
  { name: "매일", days: [...WEEKDAYS] },
  { name: "평일", days: WEEKDAYS.slice(0, 5) },
  { name: "주말", days: WEEKDAYS.slice(5) },
];

export function ScheduleForm({ source, draft, openedDraft, anchorId, savedInput, onInput, apply, cancel }: {
  source: ScheduleSource; draft: RuleJson; openedDraft: RuleJson; anchorId: string;
  savedInput?: ScheduleInput; onInput: (input: ScheduleInput, dirty: boolean) => void;
  apply: (draft: RuleJson) => void; cancel: () => void;
}) {
  const errorId = useId();
  const [error, setError] = useState("");
  const input = savedInput ?? source.input;
  const changed = (next: ScheduleInput) => JSON.stringify(next) !== JSON.stringify(source.input);
  function update(next: ScheduleInput) {
    setError("");
    onInput(next, changed(next));
  }
  const title = input.kind === "interval" ? scheduleLabels.interval : scheduleLabels.specific;
  return <AnchoredEditor anchorId={anchorId} label={title} dirty={changed(input)} cancel={cancel}>
    <form className="editor-routine-form editor-schedule-form" noValidate aria-describedby={error ? errorId : undefined}
      onSubmit={event => {
        event.preventDefault();
        try { apply(replaceSchedule(draft, openedDraft, source.path, input)); }
        catch (e) { setError(e instanceof Error ? e.message : "일정을 확인하세요."); }
      }}>
      <strong className="editor-form-heading">{title}</strong>
      {input.kind === "clock" ? <label className="editor-edit-field">
        시각
        <input data-initial-focus type="time" step={source.input.kind === "clock" && source.input.time.length > 5 ? 1 : 60}
          value={input.time} onChange={event => update({ ...input, time: event.target.value })} />
      </label> : <div className={`editor-schedule-offset editor-schedule-offset--${input.kind}`}>
        {input.kind === "solar" ? <select aria-label="일출 또는 일몰" value={input.reference}
          onChange={event => update({ ...input, reference: event.target.value === "Sunrise" ? "Sunrise" : "Sunset" })}>
          <option value="Sunrise">일출</option><option value="Sunset">일몰</option>
        </select> : <label htmlFor={errorId + "-amount"}>간격</label>}
        <input type="text" id={errorId + "-amount"} aria-label={input.kind === "solar" ? "간격" : undefined}
          inputMode={source.integer ? "numeric" : "decimal"} data-initial-focus value={input.amount}
          onChange={event => update({ ...input, amount: event.target.value })} />
        <select aria-label="단위" value={input.unit} onChange={event => update({ ...input, unit: event.target.value })}>
          {Object.entries(DURATION_UNIT_LABELS).filter(([key]) => input.kind === "interval" || Object.hasOwn(CLOCK_UNITS, key))
            .map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
        </select>
        {input.kind === "solar" ? <select aria-label="전후" value={input.before ? "before" : "after"}
          onChange={event => update({ ...input, before: event.target.value === "before" })}>
          <option value="before">전</option><option value="after">후</option>
        </select> : <span>마다</span>}
      </div>}
      {input.kind !== "interval" && <fieldset className="editor-schedule-days">
        <legend>반복</legend>
        <div className="editor-schedule-presets">
          {PRESETS.map(({ name, days }) => <button key={name} type="button" aria-pressed={input.days.join() === days.join()}
            onClick={() => update({ ...input, days })}>{name}</button>)}
        </div>
        <div className="editor-schedule-week">
          {WEEKDAYS.map((day, i) => <button key={day} type="button" aria-label={DAY_NAMES[i] + "요일"}
            aria-pressed={input.days.includes(day)}
            onClick={() => {
              const selected = new Set(input.days);
              if (selected.has(day)) selected.delete(day);
              else selected.add(day);
              update({ ...input, days: WEEKDAYS.filter(key => selected.has(key)) });
            }}>
            {DAY_NAMES[i]}
          </button>)}
        </div>
      </fieldset>}
      {error && <p id={errorId} role="alert" className="editor-validate">{error}</p>}
      <EditActions onCancel={cancel} />
    </form>
  </AnchoredEditor>;
}
