import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { AnchoredEditor } from "./AnchoredEditor";
import { DURATION_UNIT_LABELS, type RuleJson, type RulePath } from "./draft-model";
import { replaceTracking, replaceAggregation, type TrackingInput, type TrackingSource, type Aggregation } from "./condition-settings";
import { EditActions } from "./ui";

export type ConditionOptions = { tracking?: TrackingInput; aggregation?: Aggregation };
export type DetailSettings = {
  tracking?: TrackingSource; aggregation?: Aggregation; path: RulePath; baseline: RuleJson;
  input: ConditionOptions; onInput: (next: ConditionOptions) => void;
};

export function optionsChanged(settings: Pick<DetailSettings, "tracking" | "aggregation" | "input">) {
  const { input, tracking, aggregation } = settings;
  const value = input.tracking;
  return (input.aggregation !== undefined && input.aggregation !== aggregation) ||
    (!!value && (value.mode !== tracking?.input.mode || value.mode === "remains" &&
      (value.amount !== tracking.input.amount || value.unit !== tracking.input.unit)));
}

function TrackingFields({ settings, source }: { settings: DetailSettings; source: TrackingSource }) {
  const name = useId();
  const input = settings.input.tracking ?? source.input;
  function update(patch: Partial<TrackingInput>) {
    settings.onInput({ ...settings.input, tracking: { ...input, ...patch } });
  }
  const choices = [
    ["plain", "일반 조건"],
    ["changes", source.operand ? "값이 바뀔 때" : "해당 상태로 바뀔 때만"],
    ["remains", source.operand ? "값이 유지될 때" : "해당 상태가 유지될 때"],
  ] as const;
  return <fieldset className="condition-tracking">
    <legend>판단 방식</legend>
    {choices.map(([mode, label]) => (source.canRemove || mode !== "plain") &&
      <label key={mode}><input type="radio" name={name} value={mode} checked={mode === input.mode}
        data-initial-focus={mode === input.mode || undefined}
        onChange={() => update({ mode })}/>{label}</label>)}
    {input.mode === "remains" && <div className="condition-hold">
      <label className="editor-edit-field">유지 시간
        <input type="text" value={input.amount} inputMode={source.integer ? "numeric" : "decimal"}
          onChange={event => update({ amount: event.target.value })}/>
      </label>
      <select aria-label="단위" value={input.unit} onChange={event => update({ unit: event.target.value })}>
        {Object.entries(DURATION_UNIT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>}
  </fieldset>;
}

export type PanelProps = {
  draft: RuleJson; openedDraft: RuleJson; anchorId: string; settings?: DetailSettings;
  apply: (draft: RuleJson) => void; cancel: () => void;
};

// Detail fields and the optional evaluation settings share a single commit.
// Quick time and mode pickers reuse the same fields without the extra sections.
export function ConditionPanel({ draft, openedDraft, anchorId, settings, apply, cancel, title, children,
  advanced, className = "", dirty, ready = true, build, operator }: PanelProps & {
  title: string; children: ReactNode; advanced?: ReactNode; className?: string;
  dirty: boolean; ready?: boolean; build?: () => RuleJson; operator?: string;
}) {
  const [error, setError] = useState("");
  const extraDirty = !!settings && optionsChanged(settings);
  // The unchanged target doesn't require a capability lookup to change only its tracking.
  const disabled = !ready && (dirty || !extraDirty);
  function commit() {
    if (disabled) return;
    try {
      if (draft !== openedDraft) throw new Error("초안이 변경되었습니다. 설정을 다시 여세요.");
      let next = dirty && build ? build() : draft;
      if (settings && extraDirty) {
        const { input, path, tracking, baseline } = settings;
        // A comparison may have changed its operator key in the same form.
        const inner = operator ? [...path.slice(0, -1), operator] : path;
        if (input.aggregation !== undefined && input.aggregation !== settings.aggregation)
          next = replaceAggregation(next, next, inner, input.aggregation);
        if (tracking && input.tracking) {
          const outer = tracking.input.mode === "plain" ? inner : tracking.path;
          next = replaceTracking(next, next, outer, input.tracking, baseline);
        }
      }
      apply(next);
    } catch (e) { setError(e instanceof Error ? e.message : "조건을 확인하세요."); }
  }
  return <AnchoredEditor anchorId={anchorId} label={title} dirty={dirty || extraDirty} cancel={cancel}>
    <form className={"command-editor editor-routine-form editor-settings-panel " + className} noValidate
      onChange={() => setError("")} onSubmit={event => { event.preventDefault(); commit(); }}>
      <strong className="editor-form-heading">{title}</strong>
      {children}
      {settings?.tracking && <TrackingFields settings={settings} source={settings.tracking}/>}
      {(advanced || settings?.aggregation) && <details className="condition-advanced"
        onToggle={event => {
          const section = event.currentTarget;
          if (section.open) requestAnimationFrame(() => {
            const popup = section.closest(".editor-form-popup");
            const footer = popup?.querySelector(".editor-edit-buttons");
            if (!popup || !footer) return;
            const overflow = section.getBoundingClientRect().bottom - footer.getBoundingClientRect().top;
            if (overflow > 0) popup.scrollTop += overflow + 8;
          });
        }}>
        <summary>고급 설정<ChevronDown size={16} aria-hidden="true"/></summary>
        {advanced}
        {settings?.aggregation && <label className="editor-edit-field">여러 값 처리 방식
          <select aria-label="충족 기준" value={settings.input.aggregation ?? settings.aggregation}
            onChange={event => settings.onInput({ ...settings.input, aggregation: event.target.value as Aggregation })}>
            <option value="default">기본값</option>
            <option value="All">모두 충족</option>
            <option value="Any">하나 이상 충족</option>
          </select>
        </label>}
      </details>}
      {error && <small className="editor-validate" role="alert">{error}</small>}
      <EditActions onCancel={cancel} disabled={disabled}/>
    </form>
  </AnchoredEditor>;
}
