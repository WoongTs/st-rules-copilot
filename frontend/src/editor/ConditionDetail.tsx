import { SettingsButton } from "./AnchoredEditor";
import type { CommandFormData } from "./CommandForm";
import { ComparisonForm } from "./ComparisonForm";
import { comparisonSource, type ComparisonInput } from "./comparison-edit";
import { DeviceConditionForm } from "./DeviceConditionForm";
import { deviceConditionSource, type DeviceConditionInput } from "./device-condition-edit";
import { TimeConditionForm } from "./TimeConditionForm";
import { timeConditionSource, timeValuesText, type TimeConditionInput } from "./time-condition-edit";
import { LocationModeForm, type ModeInput } from "./LocationModeForm";
import { modeSource } from "./location-mode";
import { aggregationSource, trackingSource } from "./condition-settings";
import { ConditionPanel, optionsChanged, type ConditionOptions, type DetailSettings } from "./ConditionSettingsForm";
import { formatPath, type RuleCondition, type RuleJson } from "./draft-model";
import { durationText } from "./duration-display";
import { comparisonLabel, reverseComparison } from "./command-labels";
import { editButtonId } from "./editor-presentation";

type Fields = {
  comparison: ComparisonInput; device: DeviceConditionInput; time: TimeConditionInput; mode: ModeInput;
};
export type DetailEdit = {
  kind: "detail"; key: string; openedDraft: RuleJson; deviceFields: boolean;
  fields?: Partial<Fields>; fieldsDirty?: boolean; options?: ConditionOptions; dirty: boolean;
};

function summary(draft: RuleJson, condition: RuleCondition): string {
  const { children, terms, duration, operator } = condition;
  const key = condition.path.at(-1);
  if (key === "changes" || key === "remains") {
    const subject = children?.length ? summary(draft, children[0]) : terms?.[0]?.text;
    const amount = duration && durationText(duration.value, duration.unit);
    const mode = amount ? (children ? amount + " 유지" : "값이 " + amount + " 유지될 때") : condition.title;
    return [subject, mode].filter(Boolean).join(" · ");
  }
  const time = timeConditionSource(draft, condition);
  if (time) return time.now + " " + timeValuesText(time);
  const mode = modeSource(draft, condition);
  if (mode) return "장소 모드 · " + (condition.modeName ?? mode.mode);
  if (children) return condition.title + " · 조건 " + children.length + "개";
  if (terms && operator) {
    if (key === "between" && terms.length === 3)
      return terms[0].text + " · " + terms[1].text + " ~ " + terms[2].text;
    const i = terms.findIndex(term => term.deviceName);
    if (i >= 0 && terms.length === 2) {
      const relation = comparisonLabel(i === 1 ? reverseComparison(operator) : operator);
      return terms[i].text + " · " + terms[1 - i].text + " " + relation;
    }
  }
  return condition.summary ?? condition.title;
}

// A wrapper and its expression share the same entry point, even when the
// operator changes or the wrapper is added/removed while submitting.
export function conditionDetail(entry: RuleCondition, condition: RuleCondition, {
  draft, baseline, idPrefix, data, allowDeviceFields, edit, start, change, apply,
}: {
  draft: RuleJson; baseline: RuleJson; idPrefix: string; data: CommandFormData; allowDeviceFields: boolean;
  edit: DetailEdit | null; start: (next: DetailEdit) => void; change: (next: DetailEdit | null) => void;
  apply: (next: RuleJson) => void;
}) {
  const tracking = trackingSource(draft, entry, baseline);
  const aggregation = aggregationSource(draft, condition);
  const comparison = allowDeviceFields && comparisonSource(draft, condition);
  const device = allowDeviceFields && deviceConditionSource(draft, condition);
  const time = timeConditionSource(draft, condition);
  const mode = modeSource(draft, condition);
  if (!tracking && !aggregation && !comparison && !device && !time && !mode) return null;

  const key = formatPath(entry.path.slice(0, -1));
  const anchorId = idPrefix + editButtonId("detail", key);
  const active = edit?.key === key ? edit : undefined;
  const label = comparison ? "기기 상태 편집" : device ? (device.input.kind === "between" ? "범위 비교 편집" : "감지 대상 편집")
    : time ? "시간 조건 편집" : mode ? "장소 모드 조건 편집"
    : condition.children ? condition.title + " 상세 설정" : "조건 상세 설정";

  function form(session: DetailEdit) {
    const settings: DetailSettings = {
      tracking, aggregation, path: condition.path, baseline, input: session.options ?? {},
      onInput: input => change({ ...session, options: input,
        dirty: !!session.fieldsDirty || optionsChanged({ input, tracking, aggregation }) }),
    };
    const panel = { draft, openedDraft: session.openedDraft, anchorId, settings, apply, cancel: () => change(null) };
    function fields<K extends keyof Fields>(kind: K) {
      return { savedInput: session.fields?.[kind], onInput: (input: Fields[K], fieldsDirty: boolean) =>
        change({ ...session, fields: { [kind]: input }, fieldsDirty, dirty: fieldsDirty || optionsChanged(settings) }) };
    }
    if (comparison) return <ComparisonForm {...panel} {...fields("comparison")} source={comparison} data={data}/>;
    if (device) return <DeviceConditionForm {...panel} {...fields("device")} source={device} data={data}/>;
    if (time) return <TimeConditionForm {...panel} {...fields("time")} source={time}/>;
    if (mode) return <LocationModeForm {...panel} {...fields("mode")} source={mode} data={data}/>;
    return <ConditionPanel {...panel} dirty={false} title={condition.children ? "조건 묶음 설정" : "조건 설정"}>
      {condition.children ? <div className="condition-group-summary">
        <strong>{condition.title}</strong>
        <ul>{condition.children.map(child => <li key={formatPath(child.path)}>{summary(draft, child)}</li>)}</ul>
      </div> : <div className="condition-group-summary">{summary(draft, condition)}</div>}
    </ConditionPanel>;
  }
  return <>
    <SettingsButton anchorId={anchorId} open={!!active} label={label} onClick={() => start({
        kind: "detail", key, openedDraft: draft, dirty: false, deviceFields: !!(comparison || device),
      })}/>
    {active && form(active)}
  </>;
}
