import { useId, useState, type ReactNode } from "react";
import { ChevronDown, Columns2, Layers3, ListChecks, Rows2 } from "lucide-react";
import { anchorAttributes, AnchoredEditor } from "./AnchoredEditor";
import { actionLabel, argumentPreview, editButtonId, executePayloadPath, nodeId, schedulePresentation } from "./editor-presentation";
import { ApiLabel, DeviceIcon, EditActions, IconWell } from "./ui";
import { SemanticIcon } from "./SemanticIcon";
import {
  DURATION_UNIT_LABELS, editDraft, formatPath, getRuleValue,
  type JsonValue, type RuleCard, type RuleCondition, type RuleDuration, type RuleJson,
  type RuleProjection, type ExecuteInput, type RecognitionIssue, type ConditionLiteral, type RuleCommandDisplay
} from "./draft-model";
import { asJson } from "./RuleChanges";
import { comparisonLabel, componentLabel, reverseComparison, scheduleLabels, triggerLabel } from "./command-labels";
import { durationText } from "./duration-display";
import { decodeOperand } from "./operand";
import { timeConditionSource, timeValuesText, type TimeConditionSource } from "./time-condition-edit";
import { modeSource } from "./location-mode";
import { quickCondition } from "./quick-condition";

export type DurationEdit = { kind: "duration"; key: string; value: string; unit: string; dirty: boolean; error?: string };
export type DurationControls = {
  edit: DurationEdit | null;
  onStartEdit: (value: DurationEdit) => void;
  onEditChange: (value: DurationEdit | null) => void;
  onDraftChange: (rule: RuleJson) => void;
  notice?: ReactNode;
};

export type CommandRowProps = {
  card: RuleCard; command: RuleCommandDisplay; prefix?: ReactNode; extra?: ReactNode;
};

/** Capabilities are supplied by the parent. A reader does not mount web forms or loaders. */
export type FlowControls = {
  idPrefix?: string;
  splitDecision: string | null;
  toggleDecision?: (id: string) => void;
  original: RuleJson;
  draft: RuleJson;
  changedPaths: ReadonlySet<string>;
  onReview: () => void;
  duration?: DurationControls;
  commandRow?: (row: CommandRowProps) => ReactNode;
  conditionValue?: (literal: ConditionLiteral, text: string, condition?: RuleCondition) => ReactNode;
  conditionDetail?: (entry: RuleCondition, condition: RuleCondition) => ReactNode;
  timeConditionForm?: (condition: RuleCondition, text: string) => ReactNode;
  modeControl?: (item: RuleCondition | RuleCard) => ReactNode;
  scheduleForm?: (card: RuleCard, text: string) => ReactNode;
  executeForm?: (input: ExecuteInput) => ReactNode;
};

type CardControls = FlowControls & { rootCardCount: number; issues: RecognitionIssue[] };
type ShownCommand = RuleCommandDisplay;
type CommandEntry = "command" | "details" | number;

export function commandAnchor(key: string, entry: CommandEntry) {
  return typeof entry === "number" ? editButtonId("command-value", key + ":" + entry)
    : editButtonId(entry === "details" ? "command-detail" : "command", key);
}

export function RuleFlow({ projection, controls, deviceError }: {
  projection: RuleProjection;
  controls: FlowControls;
  deviceError?: boolean;
}) {
  const cardControls: CardControls = { ...controls, rootCardCount: projection.cards.length, issues: projection.issues };
  return (
    <section className="editor-flow" aria-label="실행 흐름">
      {projection.timeZone && <p className="flow-calendar-detail">시간대 {typeof controls.draft.timeZoneId === "string" && controls.draft.timeZoneId || projection.timeZone}</p>}
      {deviceError ? <p className="editor-device-note" role="status">기기 이름을 불러오지 못해 기기 ID를 표시합니다.</p> : null}
      {projection.cards.length > 0 ? (
        <FlowList cards={projection.cards} controls={cardControls} sequence={projection.sequence} />
      ) : (
        <p className="editor-flow-empty">표시할 동작이 없습니다. 원본 JSON을 확인할 수 있습니다.</p>
      )}
      <RecognitionReport issues={projection.issues} draft={controls.draft} />
    </section>
  );
}

function FlowList({ cards, controls, sequence, depth = 0 }: { cards: RuleCard[]; controls: CardControls; sequence?: string; depth?: number }) {
  return <>
    {sequence && <p className="flow-order">{sequence}</p>}
    <ul className="flow-stream">
      {cards.map(card => <FlowNode key={formatPath(card.path)} card={card} controls={controls} depth={depth} />)}
    </ul>
  </>;
}

function RoutineActions({ actions, controls, sequence, conditional }: { conditional?: boolean; actions: RuleCard[]; controls: CardControls; sequence?: string }) {
  return <div className="flow-single-path">
    <h3 className="flow-routine-title">{conditional ? <ApiLabel label="무엇을 할까요?" term="then"/> : "무엇을 할까요?"}</h3>
    <FlowList cards={actions} controls={controls} sequence={sequence} depth={1}/>
  </div>;
}

function foldedStatus(cards: RuleCard[], controls: CardControls) {
  const contains = (path: readonly (string | number)[]) => cards.some(card => card.path.every((v,i) => path[i] === v));
  const changed = [...controls.changedPaths].some(key => cards.some(card => {
    const prefix = formatPath(card.path);
    return key === prefix || key.startsWith(prefix + ".") || key.startsWith(prefix + "[");
  }));
  return { changed, needsReview: controls.issues.some(i => contains(i.path)) };
}

function FlowNode({ card, controls, depth }: { card: RuleCard; controls: CardControls; depth: number }) {
  const [conditionSourceOpen, setConditionSourceOpen] = useState(false);
  const children = [...(card.cards ?? []), ...(card.then ?? []), ...(card.else ?? [])];
  const localIssues = controls.issues.filter(issue => card.path.every((v, i) => issue.path[i] === v)
    && !children.some(child => child.path.every((v, i) => issue.path[i] === v)));
  const localReport = localIssues.length > 0 && card.kind !== "unknown"
    ? <RecognitionReport issues={localIssues} draft={controls.draft} local /> : null;
  const node = { id: (controls.idPrefix ?? "") + nodeId(card.path), tabIndex: -1 };
  // A single root with a straight run of actions can use the two routine headings.
  // Sibling schedules, groups, nested decisions and alternate paths keep their scope.
  const actions = card.kind === "if" ? card.then ?? [] : card.cards ?? [];
  const singlePath = controls.rootCardCount === 1 && depth === 0 && !card.else?.length && actions.length > 0
    && actions.every(action => action.kind === "command" || action.kind === "sleep" || action.kind === "location");
  if (card.kind === "every") {
    const schedule = schedulePresentation(card.summary);
    const child = actions.length === 1 ? actions[0] : undefined;
    const command = child?.kind === "command" && child.commands?.length === 1 ? child.commands[0] : undefined;
    const { changed, needsReview } = foldedStatus([card], controls);
    const status = [changed && "변경됨", needsReview && "원문 확인"].filter(Boolean).join(" · ");
    const showType = localIssues.length > 0 || (card.title !== scheduleLabels.specific && card.title !== scheduleLabels.interval);
    const clock = <span className="flow-clock"><SemanticIcon kind="time"/><span className="flow-schedule-time">
      {showType && <small>{card.title}</small>}
      {controls.scheduleForm?.(card, schedule.title) ?? <strong>{schedule.title}</strong>}
    </span></span>;
    if (singlePath) return <li {...node}>
      <h3 className="flow-routine-title">언제 실행할까요?</h3>
      <div className="flow-schedule flow-routine-time">
        {clock}
        {schedule.detail && <details className="editor-node-json">
          <summary><ChevronDown size={14} aria-hidden="true"/>시간 상세</summary>
          <span className="flow-calendar-detail">{schedule.detail}</span>
        </details>}
        {localReport}
      </div>
      <RoutineActions actions={actions} controls={controls} sequence={card.sequence}/>
    </li>;
    const order = [card.sequence, command && child?.sequence].filter(Boolean).join(" · ");
    const row = child && command && controls.commandRow?.({
      card: child, command,
      prefix: clock,
      extra: <>
        {schedule.detail && <small className="flow-calendar-detail">{schedule.detail}</small>}
        <RecognitionReport issues={controls.issues.filter(issue => child.path.every((v,i) => issue.path[i] === v))} draft={controls.draft} local/>
      </>
    });
    if (row) return <li {...node} className="flow-schedule">{order && <p className="flow-order">{order}</p>}{row}{localReport}</li>;
    // Simple schedules compare at a glance. Complex schedules expose their complete subtree on entry.
    return <li {...node} className="flow-schedule">
      <details open={command ? undefined : true}>
        <summary className="flow-schedule-summary">
          {clock}
          {child && command ? <CommandLine card={child} command={command} draft={controls.draft} />
            : <span className="flow-schedule-count">일정 안의 동작 {actions.length}개</span>}
          <span className="flow-disclosure">상세<ChevronDown className="flow-chevron" size={16} aria-hidden="true" /></span>
          {order && <small className="flow-order">{order}</small>}
          {status && <small className="flow-status">{status}</small>}
        </summary>
        <div className="flow-schedule-body">
          {schedule.detail && <small className="flow-calendar-detail">{schedule.detail}</small>}
          {child && command ? <div id={(controls.idPrefix ?? "") + nodeId(child.path)} tabIndex={-1} className="flow-command-details">
            <CommandDetails card={child} command={command} controls={controls} />
            {controls.issues.some(issue => child.path.every((v, i) => issue.path[i] === v)) &&
              <RecognitionReport issues={controls.issues.filter(issue => child.path.every((v, i) => issue.path[i] === v))} draft={controls.draft} local />}
          </div> : <FlowList cards={actions} controls={controls} depth={depth + 1} />}
          {localReport}
        </div>
      </details>
    </li>;
  }
  if (card.kind === "if") {
    const label = `조건 ${card.decision}`;
    const canSplit = !!controls.toggleDecision && !!card.then?.length && !!card.else?.length;
    const split = canSplit && controls.splitDecision === node.id;
    return <li {...node} className="flow-decision" data-split={split} data-depth={depth}>
      <div className="flow-decision-heading">
        <h3 className="flow-routine-title"><ApiLabel label={singlePath ? "언제 실행할까요?" : label} term="if"/></h3>
        {canSplit && <div className="flow-layout-toggle" role="group" aria-label={`${label} 보기 방식`}>
          <button type="button" className={!split ? "selected" : undefined} aria-label={`${label} 세로 보기`}
            aria-pressed={!split} onClick={() => { if (split) controls.toggleDecision?.(node.id); }}>
            <Rows2 size={16} aria-hidden="true" />세로</button>
          <button type="button" className={split ? "selected" : undefined} aria-label={`${label} 좌우 보기`}
            aria-pressed={split} onClick={() => { if (!split) controls.toggleDecision?.(node.id); }}>
            <Columns2 size={16} aria-hidden="true" />좌우</button>
        </div>}
        <button type="button" className="flow-condition-source" aria-expanded={conditionSourceOpen}
          aria-controls={`${node.id}-condition-source`} onClick={() => setConditionSourceOpen(open => !open)}>
          <ChevronDown size={12} aria-hidden="true" />원문 보기
        </button>
      </div>
      <div className="flow-decision-head" data-root={depth === 0}>
        <ConditionList conditions={card.conditions ?? []} controls={controls} />
      </div>
      {conditionSourceOpen && <pre id={`${node.id}-condition-source`} className="flow-condition-json" tabIndex={0}
        aria-label={`${label} 상세 JSON`}>{asJson(Object.fromEntries((card.conditions ?? []).map(condition => [String(condition.path.at(-1)), getRuleValue(controls.draft, condition.path) ?? null])))}</pre>}
      {singlePath ? <RoutineActions conditional actions={actions} controls={controls} sequence={card.thenSequence}/> : <div className="flow-branches">
        <Branch label={label} side="then" cards={card.then ?? []} sequence={card.thenSequence} controls={controls} depth={depth} />
        <Branch label={label} side="else" cards={card.else ?? []} sequence={card.elseSequence} controls={controls} depth={depth} />
      </div>}
      {localReport}
      <div className="flow-boundary" aria-label={`${label} 영역 끝`} />
    </li>;
  }
  if (card.kind === "group") return <li {...node} className="flow-group">
    <strong className="flow-group-title"><Layers3 size={15} aria-hidden="true" />동작 묶음</strong>
    <FlowList cards={children} controls={controls} sequence={card.sequence} depth={depth + 1} />
    {localReport}
    <div className="flow-boundary" aria-label="묶음 영역 끝" />
  </li>;
  const { changed } = foldedStatus([card], controls);
  const mode = card.kind === "location" && controls.modeControl?.(card);
  const locationId = mode ? modeSource(controls.draft, card)?.locationId : undefined;
  return <li {...node} className={`flow-leaf flow-leaf--${card.kind}`}>
    {card.kind === "command" ? <>
      {card.sequence && <p className="flow-order">{card.sequence}</p>}
      {card.commands?.map(command => {
        const row = controls.commandRow?.({ card, command });
        if (row) return row;
        const editor = commandEditor(card, command, controls);
        return <div className="command-row" key={formatPath(command.path)}><details className="flow-command">
          <summary><CommandLine card={card} command={command} draft={controls.draft} />
            <span className="flow-disclosure">{editor && "상세 설정"}
              <ChevronDown className="flow-chevron" size={15} aria-hidden="true" /></span></summary>
          <div id={(controls.idPrefix ?? "") + nodeId(command.path)} tabIndex={-1} className="flow-command-details">
            <CommandDetails card={card} command={command} controls={controls} editor={editor}/>
          </div>
        </details></div>;
      })}
    </> : card.kind === "sleep" ? <>
      <div className="flow-delay"><IconWell kind="time"/>
        <strong>대기</strong>
        <DurationValue item={card} controls={controls} label="대기 시간" changed={changed} />
      </div>
    </> : mode ? <div className="flow-delay">
      <IconWell kind="automation"/><strong>{card.title}</strong>
      {locationId && <small>{locationId}</small>}
      {mode}
      {changed && <ReviewLink controls={controls}/>}
    </div> : <div className="flow-other"><strong>{card.title}</strong> <span>{card.summary}</span>
      {card.kind === "unknown" && <NodeJson value={getRuleValue(controls.draft, card.path)} />}</div>}
    {localReport}
  </li>;
}

export function ReviewLink({ controls, label = "변경됨", title = "변경 내용 보기", compact = false }: {
  controls: Pick<FlowControls, "onReview">; label?: string; title?: string; compact?: boolean
}) {
  return <button type="button" className="editor-change-meta editor-change-badge" title={title}
    aria-label={`${label} · 변경 내용 보기`} onClick={controls.onReview}>
    {compact ? <><ListChecks size={15} aria-hidden="true"/><span>{label}</span></> : label}
  </button>;
}

function commandIconTargets(devices: unknown, componentId = "main") {
  return Array.isArray(devices) ? devices.filter((id): id is string => typeof id === "string" && !!id)
    .map(deviceId => ({ deviceId, componentId })) : [];
}

export function CommandLine({ card, command, draft, editor }: {
  card: RuleCard; command: ShownCommand; draft: RuleJson;
  editor?: { idPrefix: string; single: boolean; active: CommandEntry | null; start: (entry: "command" | number) => void };
}) {
  const targetId = useId();
  const args = command.argumentsPath ? getRuleValue(draft, command.argumentsPath) : undefined;
  const values = [...(command.displayArguments ?? argumentPreview(args, command.code))];
  const key = formatPath(command.path);
  if (executePayloadPath(command.code, args)) values.shift();
  return <span className="flow-command-line">
    <DeviceIcon targets={commandIconTargets(getRuleValue(draft, [...card.path, "command", "devices"]), command.component)}/>
    <span className="flow-target" id={targetId}>{card.commandDevices}
      {command.component && command.component !== "main" && componentLabel(command.component) !== card.commandDevices &&
        ` · ${componentLabel(command.component)}`}</span>
    <span className="flow-operation">{editor?.single ? <button type="button" data-edit-owner={editor.idPrefix + key}
      {...anchorAttributes(editor.idPrefix + commandAnchor(key,"command"), editor.active === "command", "listbox")}
      className="editor-direct-value" aria-label={`${command.name} 편집`} aria-describedby={targetId} onClick={()=>editor.start("command")}>
      {command.name}<ChevronDown size={15} aria-hidden="true"/></button> : <strong>{command.name}</strong>}
      {values.map((arg, index) => <span key={index} className={arg.raw ? "flow-raw-hint" : "flow-argument"}>
        {arg.key !== undefined && <span className="flow-map-key">{arg.key} = </span>}
        {editor && !arg.raw && arg.key === undefined ? <button type="button" className="editor-direct-value"
          data-edit-owner={editor.idPrefix + key} {...anchorAttributes(editor.idPrefix + commandAnchor(key,index), editor.active === index, arg.choice ? "listbox" : "dialog")}
          aria-label={`${command.name} 값 ${index+1} 편집`} aria-describedby={targetId} onClick={()=>editor.start(index)}>
          {arg.value}{arg.choice && <ChevronDown size={15} aria-hidden="true"/>}</button> : <code>{arg.value}</code>}
      </span>)}
    </span>
  </span>;
}

function commandEditor(card: RuleCard, command: ShownCommand, controls: Pick<FlowControls, "executeForm">) {
  const path = command.argumentsPath;
  const input = path && card.executeInputs?.find(candidate => formatPath(candidate.path) === formatPath(path));
  return input && controls.executeForm?.(input);
}

export function CommandDetails({ card, command, controls, editor = commandEditor(card, command, controls) }: {
  card: RuleCard; command: ShownCommand; controls: Pick<FlowControls, "draft" | "executeForm">; editor?: ReactNode;
}) {
  const path = command.argumentsPath;
  const uri = executePayloadPath(command.code, path ? getRuleValue(controls.draft, path) : undefined);
  return <>
    {editor}
    <details className="editor-node-json">
      <summary><ChevronDown size={14} aria-hidden="true" /> 원문 보기</summary>
      <p className="flow-identity">동작 <code>{command.code}</code>{command.component && <> · <ApiLabel label="구성 요소" term="component"/> <code>{command.component}</code></>}</p>
      {uri && <p className="flow-identity">경로 <code>{uri}</code></p>}
      <pre tabIndex={0} aria-label="동작 상세">{asJson(getRuleValue(controls.draft, command.path))}</pre>
    </details>
  </>;
}

function RecognitionReport({ issues, draft, local = false }: { issues: RecognitionIssue[]; draft: RuleJson; local?: boolean }) {
  if (!issues.length) return null;
  return <details className="editor-recognition">
    <summary>{local ? "이 카드" : "일부 항목 확인 필요"} · {issues.length}개</summary>
    <p>아래 항목은 원문을 확인하세요. SmartThings에서 실행할 수 있는지는 별도 확인이 필요합니다.</p>
    {!local && <p>실행 순서는 목록마다 다를 수 있습니다. 별도 설정이 없으면 원문 순서대로 표시합니다.</p>}
    <ul>{issues.map((issue, index) => <li key={`${formatPath(issue.path)}-${index}`}>
      <strong>{issue.message}</strong><code>{formatPath(issue.path)}</code>
      <NodeJson value={getRuleValue(draft, issue.path)} />
    </li>)}</ul>
  </details>;
}

function Branch({ label, side, cards, sequence, controls, depth }: {
  label: string; side: "then" | "else"; cards: RuleCard[]; sequence?: string; controls: CardControls; depth: number;
}) {
  if (!cards.length) return <div className={`flow-branch-empty flow-branch-empty--${side}`}>
    <ChevronDown size={15} aria-hidden="true"/><span><ApiLabel label={side === "then" ? "맞으면" : "아니면"} term={side}/> · 동작 없음</span>
  </div>;
  const { changed, needsReview } = foldedStatus(cards, controls);
  return <details className={`flow-branch flow-branch--${side}`} open aria-label={`${label} (if) ${side === "then" ? "맞으면" : "아니면"} (${side})`}>
    <summary>
      <span className="flow-side"><ApiLabel label={side === "then" ? "맞으면" : "아니면"} term={side}/></span>
      <small className="flow-folded-count">동작 {cards.length}개</small>{sequence && <small>{sequence}</small>}
      {changed && <small className="flow-status flow-folded-change">변경됨</small>}
      {needsReview && <small className="flow-status">원문 확인</small>}
      <ChevronDown size={15} className="flow-chevron" aria-hidden="true" />
      <span className="flow-folded-preview">{cards.map(card => actionLabel(card, controls.draft)).join(" / ")}</span>
    </summary>
    <FlowList cards={cards} controls={controls} depth={depth + 1} />
  </details>;
}

type Term = NonNullable<RuleCondition["terms"]>[number];

function Trigger({ term }: { term: Term }) {
  return term.trigger && term.trigger !== "Auto"
    ? <small className="flow-trigger" data-trigger={term.trigger}>{triggerLabel(term.trigger)}</small> : null;
}

function ConditionTerms({ condition, controls, time }: { condition: RuleCondition; controls: CardControls; time?: TimeConditionSource }) {
  const { terms = [], literals = [], operator } = condition;
  if (time) return <>
    <span className="flow-device-name"><strong>{time.now}</strong></span>
    <div className="flow-condition-value">{controls.timeConditionForm?.(condition, timeValuesText(time)) ?? timeValuesText(time)}</div>
  </>;
  const mode = modeSource(controls.draft, condition);
  if (mode) return <>
    <span className="flow-device-name"><strong>장소 모드</strong>
      {mode.locationId && <small>{mode.locationId}</small>}<Trigger term={{ text: mode.mode, trigger: mode.trigger }}/>
    </span>
    <div className="flow-condition-value">{controls.modeControl?.(condition) ?? condition.modeName ?? mode.mode}</div>
  </>;
  const renderTerm = (index: number) => {
    const term = terms[index];
    const literal = literals.find(l => l.term === index);
    return <span className="flow-term">
      {literal && controls.conditionValue ? controls.conditionValue(literal, term.text) : <strong>{term.text}</strong>}
      <Trigger term={term}/>
    </span>;
  };

  // Present 30 < brightness as "밝기 30 초과". The value button stays bound
  // to the original literal path, including when the device is on the right.
  const index = terms.findIndex(t => t.deviceName && t.attributeName);
  const device = terms[index];
  const value = literals.find(l => l.term === 1 - index);
  const range = terms.length === 3 && index === 0 && literals.length === 2;
  if (terms.length === 2 && index === 0 && terms[1].deviceName && operator) {
    return <>
      <span className="flow-device-name"><strong>{device.text}</strong><Trigger term={device}/></span>
      <div className="flow-condition-value">
        <span>{terms[1].text} {comparisonLabel(operator)}</span>
        <Trigger term={terms[1]}/>
      </div>
    </>;
  }
  if (device && (terms.length === 1 || range || (terms.length === 2 && value))) {
    const state = value && operator === "=" && typeof decodeOperand(getRuleValue(controls.draft, value.path)) !== "number";
    const literal = range ? literals.find(l => l.term === 1) : value;
    const combined = controls.conditionValue && literal && quickCondition(controls.draft, literal, condition).save;
    const relation = operator && !range && !state ? comparisonLabel(index === 1 ? reverseComparison(operator) : operator) : "";
    const text = range ? terms[1].text + " ~ " + terms[2].text : [terms[1 - index]?.text, relation].filter(Boolean).join(" ");
    return <>
      <span className="flow-device-name"><strong>{device.deviceName}</strong><Trigger term={device}/></span>
      <div className="flow-condition-value">
        <span>{device.attributeName}</span>
        {combined ? controls.conditionValue!(literal, text, condition) : range ? <span className="flow-range">{renderTerm(1)}<span>~</span>{renderTerm(2)}</span>
          : terms.length === 2 && renderTerm(1 - index)}
        {!combined && relation && <span className="flow-operator">{relation}</span>}
      </div>
    </>;
  }
  // Calendar expressions, aggregations and unfamiliar shapes retain the
  // original operand order and infix notation, including every editable end.
  return <div className="flow-condition-value">
    {terms.map((_, index) => <span className="flow-term-part" key={index}>
      {index > 0 && <span className="flow-operator">{index === 2 ? "~" : operator}</span>}
      {renderTerm(index)}
    </span>)}
  </div>;
}

function ConditionList({ conditions, controls }: { conditions: RuleCondition[]; controls: CardControls }) {
  const { draft } = controls;
  return <ul className="flow-conditions">
    {conditions.map(entry => {
      // A state wrapper qualifies one expression. Only logical groups indent
      // their members. Keep both real paths as focus targets for review.
      const state = entry.path.at(-1) === "changes" || entry.path.at(-1) === "remains";
      const child = state && entry.children?.length === 1 ? entry.children[0] : undefined;
      const condition = child && !["changes", "remains"].includes(String(child.path.at(-1))) ? child : entry;
      const path = formatPath(condition.path);
      const owner = formatPath(entry.path.slice(0, -1));
      const detail = controls.conditionDetail?.(entry, condition);
      const tracking = state ? entry.title : null;
      const changed = controls.changedPaths.has(formatPath(entry.path)) || [...controls.changedPaths].some(p =>
        p === path || (condition.operator && p.startsWith(path + ".")) || (state && p.startsWith(path + ".operand")));
      const duration = entry.duration;
      const holdChanged = duration && [duration.valuePath, duration.unitPath].some(path => controls.changedPaths.has(formatPath(path)));
      const hold = duration ? <DurationValue item={entry} controls={controls} label="유지 시간"
        changed={false}/>
        : state && (entry.children ? entry.summary : entry.qualifier);
      const title = !condition.terms && (condition !== entry || !state) ? condition.title : null;
      const time = condition.terms && timeConditionSource(draft, condition);
      const note = (tracking || hold || changed || holdChanged) && <div className="flow-condition-note">
        {state && duration ? <span className="flow-hold">
          {!entry.children && "값이 "}{hold} 유지{!entry.children && "될 때"}
        </span> : <>{tracking && <span>{tracking}</span>}{hold}</>}
        {(changed || holdChanged) && <ReviewLink controls={controls} compact
          title={duration && holdChanged ? `원본 ${originalDuration(controls.original, duration)} · 변경 내용 보기` : undefined}/>}
      </div>;
      return <li key={owner} id={(controls.idPrefix ?? "") + nodeId(entry.path)} tabIndex={-1}>
        {!condition.terms && (title || note || detail) && <div className="flow-condition-label">
          <div>{title && <strong>{title}</strong>}{note}</div>
          {detail}
        </div>}
        <div className="flow-condition-body" id={condition !== entry ? (controls.idPrefix ?? "") + nodeId(condition.path) : undefined}
          tabIndex={condition !== entry ? -1 : undefined}>
          {condition.terms ? <div className="flow-expression">
            {time ? <IconWell kind="time"/> :
              <DeviceIcon targets={condition.terms.flatMap(term => term.iconTargets ?? [])} fallback="condition"/>}
            <div className="flow-condition-content">
              <ConditionTerms condition={condition} controls={controls} time={time}/>
              {condition.operator && condition.qualifier && <small className="flow-aggregation">{condition.qualifier}</small>}
              {note}
            </div>
            {detail}
          </div> : !condition.children && condition.summary && <span>{condition.summary}</span>}
          {condition.children && <ConditionList conditions={condition.children} controls={controls} />}
          {condition.kind === "unknown" && <NodeJson value={getRuleValue(draft, condition.path)} />}
        </div>
      </li>;
    })}
  </ul>;
}

function NodeJson({ value, label = "원문 보기" }: { value: JsonValue | undefined; label?: string }) {
  return (
    <details className="editor-node-json">
      <summary><ChevronDown size={14} aria-hidden="true" /> {label}</summary>
      <pre tabIndex={0} aria-label="원문 JSON">{asJson(value)}</pre>
    </details>
  );
}

function DurationValue({ item, controls, label, changed }: {
  item: RuleCard | RuleCondition; controls: FlowControls; label: string; changed: boolean;
}) {
  const duration = item.duration;
  const text = duration ? durationText(duration.value, duration.unit)
    : "qualifier" in item && item.qualifier ? item.qualifier : item.summary;
  const key = formatPath(item.path);
  const edit = controls.duration?.edit?.key === key ? controls.duration.edit : null;
  const anchorId = (controls.idPrefix ?? "") + editButtonId("duration", key);
  return <>
    {duration && controls.duration ? <button type="button" {...anchorAttributes(anchorId, !!edit)} className="editor-value-control editor-direct-value"
      aria-label={item.kind === "sleep" ? "시간 편집" : "유지 시간 편집"}
      onClick={() => controls.duration?.onStartEdit({ kind: "duration", key, value: String(duration.value), unit: duration.unit, dirty: false })}>
      {text}</button> : <span>{text}</span>}
    {changed && <ReviewLink controls={controls}
      title={duration ? `원본 ${originalDuration(controls.original, duration)} · 변경 내용 보기` : undefined}/>}
    {duration && edit && controls.duration &&
      <DurationForm label={label} duration={duration} edit={edit} controls={controls.duration} draft={controls.draft} anchorId={anchorId} />}
  </>;
}

function DurationForm({ label, duration, edit, controls, draft, anchorId }: {
  label: string;
  duration: RuleDuration;
  edit: DurationEdit;
  controls: DurationControls;
  draft: RuleJson;
  anchorId: string;
}) {
  const errorId = useId();
  function changeInput(value: string, unit: string) {
    controls.onEditChange({
      ...edit, value, unit, dirty: value !== String(duration.value) || unit !== duration.unit, error: undefined
    });
  }

  return (
    <AnchoredEditor anchorId={anchorId} label={label + " 편집"} dirty={edit.dirty} cancel={() => controls.onEditChange(null)}>
    <form className="editor-duration-form" onSubmit={(event) => {
      event.preventDefault();
      try {
        const text = edit.value.trim();
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
          throw new Error(label + "에 0 이상의 숫자를 입력하세요.");
        }
        const next = editDraft(draft, duration.valuePath, Number(text));
        controls.onDraftChange(editDraft(next, duration.unitPath, edit.unit));
      } catch (error) {
        controls.onEditChange({ ...edit, error: editError(error) });
      }
    }}>
      <label className="editor-edit-field">
        {label}
        <input type="text" inputMode={duration.integer ? "numeric" : "decimal"} data-initial-focus
          value={edit.value} aria-invalid={edit.error ? true : undefined} aria-describedby={edit.error ? errorId : undefined}
          onChange={(event) => changeInput(event.target.value, edit.unit)} />
      </label>
      <label className="editor-edit-field">
        단위
        <select value={edit.unit} onChange={(event) => changeInput(edit.value, event.target.value)}>
          {Object.entries(DURATION_UNIT_LABELS).map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
        </select>
      </label>
      {controls.notice}
      <EditActions onCancel={() => controls.onEditChange(null)} />
      {edit.error ? <p id={errorId} className="editor-validate" role="alert">{edit.error}</p> : null}
    </form></AnchoredEditor>
  );
}

function originalDuration(original: RuleJson, duration: RuleDuration): string {
  const originalValue = getRuleValue(original, duration.valuePath);
  const originalUnit = getRuleValue(original, duration.unitPath);
  if (typeof originalValue === "number" && typeof originalUnit === "string") return durationText(originalValue, originalUnit);
  return `${String(originalValue)}${typeof originalUnit === "string" ? DURATION_UNIT_LABELS[originalUnit] ?? originalUnit : ""}`;
}

export function editError(error: unknown): string {
  return error instanceof Error ? error.message : "입력한 값을 초안에 반영하지 못했습니다.";
}
