import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { deviceNamesFor, displayProjection } from "./display-model";
import { anchorAttributes, AnchoredEditor } from "./AnchoredEditor";
import { actionLabel, argumentPreview, describeChange, editButtonId, executePayloadPath, nodeId, schedulePresentation } from "./editor-presentation";
import {
  ChevronDown, Layers3, ListChecks,
  Columns2, Pencil, RefreshCw, RotateCcw, Rows2
} from "lucide-react";
import type { ListedRule } from "./api";
import { CommandForm, type CommandData, type CommandEntry, type CommandFormSnapshot } from "./CommandForm";
import type { FieldInput } from "./ArgumentField";
import { ConditionForm } from "./ConditionForm";
import { RuleApply } from "./RuleApply";
import { DeviceIcon, EditActions, IconWell } from "./ui";
import { SemanticIcon } from "./SemanticIcon";
import { commandIconTargets } from "./device-icons";
import {
  DURATION_UNIT_LABELS, commandSources, editDraft, formatPath, getRuleValue, revertDraftValue, projectRule,
  type JsonValue, type RuleCard, type RuleCondition, type RuleDifference,
  type RuleDuration, type RuleJson, type RuleProjection, type ExecuteInput, type RecognitionIssue, type ConditionLiteral
} from "./draft-model";

export type DraftEdit =
  | { kind: "condition"; key: string; dirty: boolean; openedDraft: RuleJson; input?: FieldInput }
  | { kind: "command"; key: string; dirty: boolean; openedDraft: RuleJson; entry: CommandEntry; returnEntry?: CommandEntry; input?: CommandFormSnapshot }
  | { kind: "name"; value: string; dirty: boolean; error?: string }
  | { kind: "execute"; key: string; value: string; dirty: boolean; error?: string }
  | { kind: "duration"; key: string; value: string; unit: string; dirty: boolean; error?: string };

type CardControls = {
  rootCardCount: number;
  sources: ReturnType<typeof commandSources>;
  commandData: CommandData;
  commandReviewed: (key: string, limited: boolean) => void;
  splitDecision: string | null;
  toggleDecision: (id: string) => void;
  issues: RecognitionIssue[];
  original: RuleJson;
  draft: RuleJson;
  edit: DraftEdit | null;
  changedPaths: ReadonlySet<string>;
  onEditChange: (edit: DraftEdit | null) => void;
  onStartEdit: (edit: DraftEdit) => void;
  onDraftChange: (draft: RuleJson) => void;
  onReview: () => void;
};

function commandAnchor(key: string, entry: CommandEntry) {
  return typeof entry === "number" ? editButtonId("command-value", key + ":" + entry)
    : editButtonId(entry === "details" ? "command-detail" : "command", key);
}

export function RuleDetail({
  rule, original, draft, projection: rawProjection, changes, edit, onEditChange,
  onDraftChange, onRefresh, onReset, deviceError, commandData, allowApply, onSaved, locationName, applyBlocked
}: {
  rule: ListedRule;
  original: RuleJson;
  draft: RuleJson;
  projection: RuleProjection;
  changes: RuleDifference[];
  edit: DraftEdit | null;
  onEditChange: (edit: DraftEdit | null) => void;
  onDraftChange: (draft: RuleJson) => void;
  onRefresh: () => void;
  onReset: () => void;
  deviceError: boolean;
  commandData: CommandData;
  allowApply?: boolean;
  applyBlocked?: boolean;
  onSaved?: () => void;
  locationName?: string;
}) {
  const [evidence,setEvidence] = useState<Record<string,boolean>>({});
  // Sample display-only metadata on entry and actual draft changes. A lookup in an
  // open or cancelled editor must never relabel that button or its neighbours.
  const projection = useMemo(() => displayProjection(rawProjection,draft,commandData),[rawProjection,draft,commandData.devices,commandData.display]);
  const originalProjection = useMemo(() => displayProjection(projectRule(original, { deviceNames: deviceNamesFor(commandData.devices) }), original, commandData),
    [original,draft,commandData.devices,commandData.display]);
  const sources = useMemo(() => commandSources(draft,projection.cards),[draft,projection]);
  const changedPaths = new Set(changes.map(({ path }) => formatPath(path)));
  const [splitDecision, setSplitDecision] = useState<string | null>(null);
  const nameEdit = edit?.kind === "name" ? edit : null;
  const namePath = projection.namePath;
  const nameChanged = namePath && changedPaths.has(formatPath(namePath));
  const status = typeof original.status === "string" ? original.status : rule.status;
  const previousEdit = useRef<DraftEdit | null>(null);
  const moreDetails = useRef<HTMLDetailsElement>(null);
  const nameErrorId = useId();
  const nameFormId = useId();
  useEffect(() => {
    const details = moreDetails.current;
    function outside(event: Event) {
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open) return;
      details.open = false;
      details.querySelector("summary")?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    const previous = previousEdit.current;
    previousEdit.current = edit;
    if (previous && !edit) {
      const button = previous.kind === "command"
        ? document.getElementById(commandAnchor(previous.key,previous.returnEntry ?? previous.entry)) ??
          document.getElementById(commandAnchor(previous.key,"command")) ?? document.getElementById(commandAnchor(previous.key,"details"))
        : document.getElementById(editButtonId(previous.kind, previous.kind === "name" ? "" : previous.key));
      const disclosure = button?.closest("details");
      if (document.activeElement === document.body || document.activeElement === button) {
        (disclosure && !disclosure.open ? disclosure.querySelector("summary") : button)?.focus({ preventScroll: true });
      }
    }
  }, [edit]);

  function allowReplacingInput() {
    return !edit?.dirty || window.confirm("입력 중인 값을 지우고 계속할까요?");
  }

  const controls: CardControls = {
    rootCardCount: projection.cards.length,
    sources,commandData, commandReviewed: (key,limited) => setEvidence(previous => ({ ...previous,[key]: limited })),
    splitDecision,
    toggleDecision: id => setSplitDecision(current => current === id ? null : id),
    original, draft, edit, changedPaths, onEditChange, onDraftChange, issues: projection.issues,
    onReview: () => {
      const inspector = document.getElementById("editor-inspector-title");
      const disclosure = inspector?.closest("details");
      if (disclosure) disclosure.open = true;
      inspector?.focus({ preventScroll: true });
      inspector?.scrollIntoView({ block: "start" });
    },
    onStartEdit: (next) => {
      if (edit?.kind === "command" && next.kind === "command" && edit.key === next.key && edit.entry !== next.entry) {
        onEditChange({ ...edit, entry: next.entry, returnEntry: next.entry === "details" ? edit.entry : undefined });
        return;
      }
      if (edit && next.kind === edit.kind && "key" in next && "key" in edit && edit.key === next.key) {
        if (!edit.dirty) onEditChange(null);
        else document.querySelector<HTMLElement>(".editor-choice-popup [data-initial-focus]")?.focus({ preventScroll: true });
        return;
      }
      if (allowReplacingInput()) onEditChange(next);
    }
  };

  return (
    <div className="editor-workbench">
      <header className="editor-rule-header">
        <div className="editor-rule-title">
          <div className="editor-rule-badges">
            <span className="editor-badge-base" data-covered={!!edit?.dirty} inert={!!edit?.dirty}>
              {changes.length ? <ReviewLink controls={controls} label={`초안 변경 ${changes.length}개`}/> : <RuleStatus status={status} />}
            </span>
            {edit?.dirty && <span className="editor-change-badge">입력 중</span>}
          </div>
          <div className="editor-rule-name">
            <h2 id="editor-rule-title" tabIndex={-1}>{projection.name}</h2>
            {namePath && <button type="button" id={editButtonId("name")}
              className="editor-icon-button editor-title-edit" aria-label="이름 편집" title="이름 편집"
              aria-expanded={!!nameEdit} aria-controls={nameEdit ? nameFormId : undefined}
              onClick={() => {
                if (nameEdit) document.getElementById(nameFormId)?.querySelector("input")?.focus();
                else controls.onStartEdit({ kind: "name", dirty: false, value: projection.name });
              }}><Pencil size={16} aria-hidden="true" /></button>}
          </div>
        </div>
        <div className="editor-rule-header-actions">
          <details className="editor-detail-id" ref={moreDetails}><summary>더보기</summary>
            <div className="editor-rule-tools">
              <button type="button" className="editor-button editor-button--text" aria-label="원본 다시 조회" onClick={event => {
                onRefresh(); event.currentTarget.closest("details")?.removeAttribute("open");
              }}><RefreshCw size={15} aria-hidden="true" />원본 다시 조회</button>
              {nameChanged && <p className="editor-source-value">원본 이름 {String(original.name)}</p>}
              <span>Rule ID</span><code>{rule.id}</code><p>상태 {status ?? "미제공"}</p>
            </div>
          </details>
        </div>
        {namePath && nameEdit ? (
          <form id={nameFormId} className="editor-name-form" onSubmit={(event) => {
            event.preventDefault();
            try {
              onDraftChange(editDraft(draft, namePath, nameEdit.value));
            } catch (error) {
              onEditChange({ ...nameEdit, error: editError(error) });
            }
          }}>
            <label className="editor-edit-field">
              초안 이름
              <input type="text" autoFocus value={nameEdit.value} aria-invalid={nameEdit.error ? true : undefined}
                aria-describedby={nameEdit.error ? nameErrorId : undefined}
                onChange={(event) => onEditChange({
                  ...nameEdit, value: event.target.value, dirty: event.target.value !== projection.name, error: undefined
                })} />
            </label>
            <EditActions onCancel={() => onEditChange(null)} />
            {nameEdit.error ? <p id={nameErrorId} className="editor-validate" role="alert">{nameEdit.error}</p> : null}
          </form>
        ) : null}
      </header>

      <div className="editor-detail-grid">
        <section className="editor-flow" aria-label="실행 흐름">
          {projection.timeZone && <p className="flow-calendar-detail">시간대 {projection.timeZone}</p>}
          {deviceError ? <p className="editor-device-note" role="status">기기 이름을 불러오지 못해 기기 ID를 표시합니다.</p> : null}
          {projection.cards.length > 0 ? (
            <FlowList cards={projection.cards} controls={controls} sequence={projection.sequence} />
          ) : (
            <p className="editor-flow-empty">표시할 동작이 없습니다. 원본 JSON을 확인할 수 있습니다.</p>
          )}
          <RecognitionReport issues={projection.issues} draft={draft} />
        </section>
        <ChangeInspector original={original} draft={draft} changes={changes} projection={projection} originalProjection={originalProjection}
          evidence={evidence} pendingInput={!!edit?.dirty}
          onReset={onReset}
          onRevert={(change) => {
            if (allowReplacingInput()) onDraftChange(revertDraftValue(original, draft, change.path));
          }}
        />
        <RuleJsonDetails original={original} draft={draft} />
        {allowApply && onSaved && <RuleApply locationId={commandData.locationId} ruleId={rule.id}
          locationName={locationName} blocked={applyBlocked}
          original={original} draft={draft} pendingInput={!!edit?.dirty} onSaved={onSaved}
          summaries={changes.map(change=>describeChange(change,original,draft,projection,originalProjection))}/>}
      </div>
    </div>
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

function foldedStatus(cards: RuleCard[], controls: CardControls): string {
  const contains = (path: readonly (string | number)[]) => cards.some(card => card.path.every((v,i) => path[i] === v));
  const changed = [...controls.changedPaths].some(key => cards.some(card => {
    const prefix = formatPath(card.path);
    return key === prefix || key.startsWith(prefix + ".") || key.startsWith(prefix + "[");
  }));
  return [changed && "초안 변경", controls.issues.some(i => contains(i.path)) && "원문 확인"].filter(Boolean).join(" · ");
}

function FlowNode({ card, controls, depth }: { card: RuleCard; controls: CardControls; depth: number }) {
  const [conditionSourceOpen, setConditionSourceOpen] = useState(false);
  const children = [...(card.cards ?? []), ...(card.then ?? []), ...(card.else ?? [])];
  const localIssues = controls.issues.filter(issue => card.path.every((v, i) => issue.path[i] === v)
    && !children.some(child => child.path.every((v, i) => issue.path[i] === v)));
  const localReport = localIssues.length > 0 && card.kind !== "unknown"
    ? <RecognitionReport issues={localIssues} draft={controls.draft} local /> : null;
  const node = { id: nodeId(card.path), tabIndex: -1 };
  if (card.kind === "every") {
    const schedule = schedulePresentation(card.summary);
    const actions = card.cards ?? [];
    const child = actions.length === 1 ? actions[0] : undefined;
    const command = child?.kind === "command" && child.commands?.length === 1 ? child.commands[0] : undefined;
    const status = foldedStatus([card], controls);
    if (child && command && controls.sources.has(formatPath(command.path))) return <li {...node} className="flow-schedule">
      <EditableCommandRow card={child} command={command} controls={controls}
        prefix={<span className="flow-clock"><SemanticIcon kind="time"/><strong>{schedule.title}</strong></span>}
        extra={<>{schedule.detail && <small className="flow-calendar-detail">{schedule.detail}</small>}
          {card.sequence && <p className="flow-order">{card.sequence}</p>}
          {child.sequence && <p className="flow-order">{child.sequence}</p>}
          <RecognitionReport issues={controls.issues.filter(issue => child.path.every((v,i) => issue.path[i] === v))} draft={controls.draft} local/></>}/>
      {localReport}
    </li>;
    // Simple schedules compare at a glance. Complex schedules expose their complete subtree on entry.
    return <li {...node} className="flow-schedule">
      <details open={command ? undefined : true}>
        <summary className="flow-schedule-summary">
          <span className="flow-clock"><SemanticIcon kind="time"/><strong>{schedule.title}</strong></span>
          {child && command ? <CommandLine card={child} command={command} draft={controls.draft} />
            : <span className="flow-schedule-count">일정 안의 동작 {actions.length}개</span>}
          <span className="flow-disclosure">상세<ChevronDown className="flow-chevron" size={16} aria-hidden="true" /></span>
          {status && <small className="flow-status">{status}</small>}
        </summary>
        <div className="flow-schedule-body">
          {schedule.detail && <small className="flow-calendar-detail">{schedule.detail}</small>}
          {child && command ? <div id={nodeId(child.path)} tabIndex={-1} className="flow-command-details">
            {card.sequence && <p className="flow-order">{card.sequence}</p>}
            {child.sequence && <p className="flow-order">{child.sequence}</p>}
            <CommandDetails card={child} command={command} controls={controls} />
            {controls.issues.some(issue => child.path.every((v, i) => issue.path[i] === v)) &&
              <RecognitionReport issues={controls.issues.filter(issue => child.path.every((v, i) => issue.path[i] === v))} draft={controls.draft} local />}
          </div> : <FlowList cards={actions} controls={controls} sequence={card.sequence} depth={depth + 1} />}
          {localReport}
        </div>
      </details>
    </li>;
  }
  if (card.kind === "if") {
    const label = `조건 ${card.decision}`;
    const canSplit = Boolean(card.then?.length && card.else?.length);
    // A single condition with a straight run of actions uses the same cards without
    // an extra branch frame. Nested decisions and alternate paths retain full groups.
    const singlePath = controls.rootCardCount === 1 && depth === 0 && !card.else?.length && !!card.then?.length
      && card.then.every(action => action.kind === "command" || action.kind === "sleep");
    const split = canSplit && controls.splitDecision === node.id;
    return <li {...node} className="flow-decision" data-split={split} data-depth={depth}>
      <div className="flow-decision-head" data-root={depth === 0}>
        <strong className="flow-decision-name">{depth === 0 ? "시작 조건" : <span className="command-visually-hidden">{label}</span>}</strong>
        {(card.conditions?.length === 1 && card.conditions[0].kind === "comparison")
          ? <DeviceIcon targets={card.conditions[0].terms?.flatMap(term => term.iconTargets ?? [])} fallback="condition"/>
          : <IconWell kind="condition"/>}
        <ConditionList conditions={card.conditions ?? []} controls={controls} />
        {canSplit && <div className="flow-layout-toggle" role="group" aria-label={`${label} 보기 방식`}>
          <button type="button" className={!split ? "selected" : undefined} aria-label={`${label} 세로 보기`}
            aria-pressed={!split} onClick={() => { if (split) controls.toggleDecision(node.id); }}>
            <Rows2 size={16} aria-hidden="true" />세로</button>
          <button type="button" className={split ? "selected" : undefined} aria-label={`${label} 좌우 보기`}
            aria-pressed={split} onClick={() => { if (!split) controls.toggleDecision(node.id); }}>
            <Columns2 size={16} aria-hidden="true" />좌우</button>
        </div>}
        <button type="button" className="flow-condition-source" aria-expanded={conditionSourceOpen}
          aria-controls={`${node.id}-condition-source`} onClick={() => setConditionSourceOpen(open => !open)}>
          <ChevronDown size={12} aria-hidden="true" />조건 상세
        </button>
      </div>
      {conditionSourceOpen && <pre id={`${node.id}-condition-source`} className="flow-condition-json" tabIndex={0}
        aria-label={`${label} 상세 JSON`}>{asJson(Object.fromEntries((card.conditions ?? []).map(condition => [String(condition.path.at(-1)), getRuleValue(controls.draft, condition.path) ?? null])))}</pre>}
      {singlePath ? <div className="flow-single-path" role="group" aria-label={`${label} 맞으면`}>
        <FlowList cards={card.then ?? []} controls={controls} sequence={card.thenSequence} depth={depth + 1}/>
      </div> : <div className="flow-branches">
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
  const status = foldedStatus([card], controls);
  const duration = card.duration;
  const key = formatPath(card.path);
  const edit = controls.edit?.kind === "duration" && controls.edit.key === key ? controls.edit : null;
  return <li {...node} className={`flow-leaf flow-leaf--${card.kind}`}>
    {card.kind === "command" ? <>
      {card.sequence && <p className="flow-order">{card.sequence}</p>}
      {card.commands?.map(command => controls.sources.has(formatPath(command.path))
        ? <EditableCommandRow key={formatPath(command.path)} card={card} command={command} controls={controls}/>
        : <div className="command-row" key={formatPath(command.path)}><details className="flow-command">
        <summary><CommandLine card={card} command={command} draft={controls.draft} />
          <span className="flow-disclosure">{card.executeInputs?.some(input => formatPath(input.path) === formatPath(command.argumentsPath ?? [])) && "상세·편집"}
            <ChevronDown className="flow-chevron" size={15} aria-hidden="true" /></span></summary>
        <div id={nodeId(command.path)} tabIndex={-1} className="flow-command-details"><CommandDetails card={card} command={command} controls={controls} /></div>
      </details></div>)}
    </> : card.kind === "sleep" ? <>
      <div className="flow-delay"><IconWell kind="time"/>
        <strong>기다리기</strong>
        {duration ? <button type="button" {...anchorAttributes(editButtonId("duration", key), !!edit)} className="editor-value-control editor-direct-value"
          aria-label="시간 편집"
          onClick={() => controls.onStartEdit({ kind: "duration", key, value: String(duration.value), unit: duration.unit, dirty: false })}>
          {card.summary}<Pencil size={15} aria-hidden="true" /></button> : <span>{card.summary}</span>}
        {status.includes("초안 변경") && <ReviewLink controls={controls}
          title={duration ? `원본 ${originalDuration(controls.original, duration)} · 변경 내용 보기` : undefined}/>}
        {duration && edit && <DurationForm duration={duration} edit={edit} controls={controls} />}
      </div>
    </> : <div className="flow-other"><strong>{card.title}</strong> <span>{card.summary}</span>
      {card.kind === "unknown" && <NodeJson value={getRuleValue(controls.draft, card.path)} />}</div>}
    {localReport}
  </li>;
}

type ShownCommand = NonNullable<RuleCard["commands"]>[number];

function EditableCommandRow({ card, command, controls, prefix, extra }: {
  card: RuleCard; command: ShownCommand; controls: CardControls; prefix?: ReactNode; extra?: ReactNode;
}) {
  const [detailsOpen, setDetailsOpen] = useState(controls.edit?.kind==='command' && controls.edit.key===formatPath(command.path) && controls.edit.entry==='details');
  const detailsId = useId();
  const key = formatPath(command.path);
  const source = controls.sources.get(key)!;
  const edit = controls.edit?.kind === "command" && controls.edit.key === key ? controls.edit : null;
  const lastQuickEntry = useRef<CommandEntry>(source.single ? "command" : 0);
  if (edit && edit.entry !== "details") lastQuickEntry.current = edit.entry;
  function toggleDetails() {
    if (detailsOpen && edit?.entry === "details" && !document.getElementById(commandAnchor(key, lastQuickEntry.current))) {
      if (edit.dirty && !window.confirm("입력 중인 값을 지우고 계속할까요?")) return;
      controls.onEditChange(null);
      setDetailsOpen(false);
      return;
    }
    if (edit) controls.onEditChange({ ...edit, entry: detailsOpen ? lastQuickEntry.current : "details",
      returnEntry: detailsOpen ? undefined : lastQuickEntry.current });
    setDetailsOpen(!detailsOpen);
  }
  return <div className="command-inline-row" id={nodeId(command.path)} tabIndex={-1}>
    <div className="command-readline">
      {prefix && <div className="command-row-prefix">{prefix}</div>}
      <CommandLine card={card} command={command} draft={controls.draft} controls={controls}/>
      <button type="button" id={commandAnchor(key, "details")} className="command-detail-toggle" aria-label={command.name + " 상세"}
        data-edit-details={key} aria-expanded={detailsOpen} aria-controls={detailsId} onClick={toggleDetails}>
        <ChevronDown size={15} aria-hidden="true"/>
      </button>
    </div>
    <div id={detailsId} hidden={!detailsOpen} className="flow-command-details">
      {extra}<CommandDetails card={card} command={command} controls={controls}/>
      {edit?.entry !== "details" && <button type="button" data-edit-details={key}
        className="editor-button editor-button--text editor-button--compact"
        onClick={() => controls.onStartEdit({ kind: "command", key, entry: "details", dirty: false, openedDraft: controls.draft })}>
        <Pencil size={15} aria-hidden="true"/>상세 편집
      </button>}
    </div>
    {edit && <CommandForm source={source} draft={controls.draft} openedDraft={edit.openedDraft} data={controls.commandData}
      entry={edit.entry} quickEntry={lastQuickEntry.current} anchorId={commandAnchor(key, edit.entry)} pending={edit.dirty}
      onDirty={dirty => controls.onEditChange({ ...edit, dirty })}
      savedInput={edit.input} onInput={(input,dirty)=>controls.onEditChange({...edit,input,dirty})}
      apply={(draft,limited) => { controls.commandReviewed(key,limited); controls.onDraftChange(draft); }}
      cancel={() => controls.onEditChange(null)}/>}
  </div>;
}
function ReviewLink({ controls, label = "변경됨", title = "변경 내용 보기" }: { controls: CardControls; label?: string; title?: string }) {
  return <button type="button" className="editor-change-meta editor-change-badge" title={title}
    aria-label={`${label} · 변경 내용 보기`} onClick={controls.onReview}>{label}</button>;
}

function CommandLine({ card, command, draft, controls }: { card: RuleCard; command: ShownCommand; draft: RuleJson; controls?: CardControls }) {
  const args = command.argumentsPath ? getRuleValue(draft, command.argumentsPath) : undefined;
  const values = [...(command.displayArguments ?? argumentPreview(args))];
  const source = controls?.sources.get(formatPath(command.path));
  const editable = !!source && !!controls;
  const key = formatPath(command.path);
  const active = controls?.edit?.kind === "command" && controls.edit.key === key ? controls.edit.entry : null;
  const start = (entry: "command" | number) => controls?.onStartEdit({kind:"command",key:formatPath(command.path),openedDraft:draft,dirty:false,entry});
  if (executePayloadPath(command.code, args)) values.shift();
  return <span className="flow-command-line">
    <DeviceIcon targets={commandIconTargets(getRuleValue(draft, [...card.path, "command", "devices"]), command.component)}/>
    <span className="flow-target">{card.commandDevices}
      {command.component && command.component !== "main" && command.component !== card.commandDevices && <small>·&nbsp;{command.component}</small>}</span>
    <span className="flow-operation">{editable && source.single ? <button type="button" data-edit-owner={key}
      {...anchorAttributes(commandAnchor(key,"command"), active === "command", "listbox")}
      className="editor-direct-value" aria-label={`${command.name} 편집`} onClick={()=>start("command")}>
      {command.name}<ChevronDown size={15} aria-hidden="true"/></button> : <strong>{command.name}</strong>}
      {values.map((arg, index) => <span key={index} className={arg.raw ? "flow-raw-hint" : "flow-argument"}>
        {arg.key !== undefined && <span className="flow-map-key">{arg.key} = </span>}
        {editable && !arg.raw && arg.key === undefined ? <button type="button" className="editor-direct-value"
          data-edit-owner={key} {...anchorAttributes(commandAnchor(key,index), active === index, arg.choice ? "listbox" : "dialog")}
          aria-label={`${command.name} 값 ${index+1} 편집`} onClick={()=>start(index)}>
          {arg.value}{arg.choice ? <ChevronDown size={15} aria-hidden="true"/> : <Pencil size={15} aria-hidden="true"/>}</button> : <code>{arg.value}</code>}
      </span>)}
    </span>
  </span>;
}

function CommandDetails({ card, command, controls }: { card: RuleCard; command: ShownCommand; controls: CardControls }) {
  const path = command.argumentsPath;
  const uri = executePayloadPath(command.code, path ? getRuleValue(controls.draft, path) : undefined);
  const input = path ? card.executeInputs?.find(candidate => formatPath(candidate.path) === formatPath(path)) : undefined;
  return <>
    <p className="flow-identity">명령 <code>{command.code}</code>{command.component && <> · 컴포넌트 <code>{command.component}</code></>}</p>
    {uri && <p className="flow-identity">경로 <code>{uri}</code></p>}
    {path && <NodeJson label={`인수 원문${command.argumentCount === undefined ? "" : ` · ${command.argumentCount}개`}`} value={getRuleValue(controls.draft, path)} />}
    {input && <ExecuteForm input={input} controls={controls} />}
  </>;
}

function RecognitionReport({ issues, draft, local = false }: { issues: RecognitionIssue[]; draft: RuleJson; local?: boolean }) {
  if (!issues.length) return null;
  return <details className="editor-recognition">
    <summary>{issues.length ? `${local ? "이 카드" : "일부만 인식"} · 확인할 부분 ${issues.length}개` : "표시 범위 · 미해석 필드 없음"}</summary>
    <p>화면에서 해석한 구문을 점검합니다. SmartThings 실행 가능성은 별도 확인이 필요합니다.</p>
    {!local && <p>순차·병렬 표시는 해당 목록의 설정입니다. 설정이 없는 목록은 원본 배열에 담긴 위치로 표시합니다.</p>}
    {issues.length ? <ul>{issues.map((issue, index) => <li key={`${formatPath(issue.path)}-${index}`}>
      <strong>{issue.message}</strong><code>{formatPath(issue.path)}</code>
      <NodeJson value={getRuleValue(draft, issue.path)} />
    </li>)}</ul> : null}
  </details>;
}

function ExecuteForm({ input, controls }: { input: ExecuteInput; controls: CardControls }) {
  const errorId = useId();
  const key = formatPath(input.path);
  const edit = controls.edit?.kind === "execute" && controls.edit.key === key ? controls.edit : null;
  const current = asJson(getRuleValue(controls.draft, input.path));
  if (!edit) return <div className="editor-execute">
    <button type="button" id={editButtonId("execute", key)} className="editor-button editor-button--outline editor-button--compact"
      onClick={() => controls.onStartEdit({ kind: "execute", key, value: current, dirty: false })}>
      <Pencil size={14} aria-hidden="true" /> {input.label} 편집
    </button>
    <p>인수 텍스트를 초안에만 반영합니다. 기기로 전송하지 않습니다.</p>
  </div>;
  return <form className="editor-execute" onSubmit={event => {
    event.preventDefault();
    try {
      let value: JsonValue;
      try { value = JSON.parse(edit.value); } catch { throw new Error("올바른 JSON 배열을 입력하세요."); }
      controls.onDraftChange(editDraft(controls.draft, input.path, value));
    } catch (error) { controls.onEditChange({ ...edit, error: editError(error) }); }
  }}>
    <label className="editor-edit-field">{input.label} (JSON 배열)
      <textarea autoFocus rows={10} spellCheck={false} maxLength={20000} value={edit.value}
        aria-invalid={edit.error ? true : undefined} aria-describedby={edit.error ? errorId : undefined}
        onChange={event => controls.onEditChange({ ...edit, value: event.target.value, dirty: event.target.value !== current, error: undefined })} />
    </label>
    <p>JSON 형식만 확인합니다. 경로·인수의 기기 지원 여부는 검증하지 않습니다.</p>
    <EditActions onCancel={() => controls.onEditChange(null)} />
    {edit.error ? <p id={errorId} className="editor-validate" role="alert">{edit.error}</p> : null}
  </form>;
}

function Branch({ label, side, cards, sequence, controls, depth }: {
  label: string; side: "then" | "else"; cards: RuleCard[]; sequence?: string; controls: CardControls; depth: number;
}) {
  if (!cards.length) return <div className={`flow-branch-empty flow-branch-empty--${side}`}>
    <ChevronDown size={15} aria-hidden="true"/><span>{side === "then" ? "조건이 맞으면" : "조건이 아니면"} · 동작 없음</span>
  </div>;
  const status = foldedStatus(cards, controls);
  return <details className={`flow-branch flow-branch--${side}`} open aria-label={`${label} ${side === "then" ? "맞으면" : "아니면"}`}>
    <summary>
      <span className="flow-side">{depth === 0 ? "이 조건이 " : ""}{side === "then" ? "맞으면" : "아니면"}</span>
      <small className="flow-folded-count">동작 {cards.length}개</small>{status && <small className="flow-status">{status}</small>}
      <ChevronDown size={15} className="flow-chevron" aria-hidden="true" />
      <span className="flow-folded-preview">{cards.map(card => actionLabel(card, controls.draft)).join(" / ")}</span>
    </summary>
    <FlowList cards={cards} controls={controls} sequence={sequence} depth={depth + 1} />
  </details>;
}

function ConditionList({ conditions, controls }: { conditions: RuleCondition[]; controls: CardControls }) {
  const { draft } = controls;
  return <ul className="flow-conditions">
    {conditions.map(condition => {
      const key = condition.path.at(-1);
      const named = key === "and" || key === "or" || key === "not" || key === "changes" || key === "remains";
      const changed = condition.literals?.some(l => controls.changedPaths.has(formatPath(l.path)));
      return <li key={formatPath(condition.path)} id={nodeId(condition.path)} tabIndex={-1}>
        {(named || !condition.terms) && <strong className="flow-condition-label">{condition.title}
          {condition.children && condition.summary && <span>{condition.summary}</span>}</strong>}
        {condition.terms ? <div className="flow-expression">
          {condition.terms.map((term, index) => { const literal = condition.literals?.find(l=>l.term===index);
            return <div className="flow-term-part" key={index}>
            {index > 0 && <b className="flow-operator">{index === 2 ? "~" : condition.operator}</b>}
            <span className="flow-term">
              {literal ? <ConditionValue literal={literal} text={term.text} controls={controls}/> : <strong>{term.text}</strong>}
              {term.trigger && <small>{term.trigger === "Always" ? "실행 계기" : term.trigger === "Never" ? "추가 조건" : term.trigger === "Auto" ? "실행 계기 자동 판단" : `trigger ${term.trigger}`}</small>}
            </span>
          </div>;})}
          {condition.qualifier && <span>{condition.qualifier}</span>}
          {condition.literals?.filter(l=>!condition.terms?.[l.term]).map(l =>
            <ConditionValue key={formatPath(l.path)} literal={l} text={l.label} controls={controls}/>)}
          {changed && <ReviewLink controls={controls}/>}
        </div> : !condition.children && condition.summary && <span>{condition.summary}</span>}
        {condition.children && <ConditionList conditions={condition.children} controls={controls} />}
        {condition.kind === "unknown" && <NodeJson value={getRuleValue(draft, condition.path)} />}
      </li>;
    })}
  </ul>;
}

function ConditionValue({ literal, text, controls }: { literal: ConditionLiteral; text: string; controls: CardControls }) {
  const key = formatPath(literal.path);
  const id = editButtonId("condition", key);
  const edit = controls.edit?.kind === "condition" && controls.edit.key === key ? controls.edit : null;
  const switchState = literal.capability === "switch" && literal.attribute === "switch";
  return <>
    <button type="button" {...anchorAttributes(id, !!edit, switchState ? "listbox" : "dialog")} className="editor-direct-value"
      aria-label={literal.subject + " " + literal.label + " 편집"}
      onClick={() => controls.onStartEdit({ kind: "condition", key, openedDraft: controls.draft, dirty: false })}>
      {text}{switchState ? <ChevronDown size={15} aria-hidden="true"/> : <Pencil size={15} aria-hidden="true"/>}
    </button>
    {edit && <ConditionForm literal={literal} data={controls.commandData} draft={controls.draft} openedDraft={edit.openedDraft}
      anchorId={id} onDirty={dirty => { if (edit.dirty !== dirty) controls.onEditChange({ ...edit, dirty }); }}
      savedInput={edit.input} onInput={(input,dirty)=>controls.onEditChange({...edit,input,dirty})}
      apply={controls.onDraftChange} cancel={() => controls.onEditChange(null)}/>}
  </>;
}

function NodeJson({ value, label = "구문 JSON 보기" }: { value: JsonValue | undefined; label?: string }) {
  return (
    <details className="editor-node-json">
      <summary><ChevronDown size={14} aria-hidden="true" /> {label}</summary>
      <pre tabIndex={0} aria-label="구문 JSON">{asJson(value)}</pre>
    </details>
  );
}

function DurationForm({ duration, edit, controls }: {
  duration: RuleDuration;
  edit: Extract<DraftEdit, { kind: "duration" }>;
  controls: CardControls;
}) {
  const errorId = useId();
  function changeInput(value: string, unit: string) {
    controls.onEditChange({
      ...edit, value, unit, dirty: value !== String(duration.value) || unit !== duration.unit, error: undefined
    });
  }

  return (
    <AnchoredEditor anchorId={editButtonId("duration", edit.key)} label="대기 시간 편집" dirty={edit.dirty} cancel={() => controls.onEditChange(null)}>
    <form className="editor-duration-form" onSubmit={(event) => {
      event.preventDefault();
      try {
        const text = edit.value.trim();
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
          throw new Error("대기 시간에 0 이상의 숫자를 입력하세요.");
        }
        const draft = editDraft(controls.draft, duration.valuePath, Number(text));
        controls.onDraftChange(editDraft(draft, duration.unitPath, edit.unit));
      } catch (error) {
        controls.onEditChange({ ...edit, error: editError(error) });
      }
    }}>
      <label className="editor-edit-field">
        대기 시간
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
      <EditActions onCancel={() => controls.onEditChange(null)} />
      {edit.error ? <p id={errorId} className="editor-validate" role="alert">{edit.error}</p> : null}
    </form></AnchoredEditor>
  );
}

function RuleJsonDetails({ original, draft }: { original: RuleJson; draft: RuleJson }) {
  const [view, setView] = useState("original");
  return <details className="editor-json-details">
    <summary>JSON 보기</summary>
    <label>표시할 JSON <select value={view} onChange={event => setView(event.target.value)}>
      <option value="original">원본</option><option value="draft">초안</option>
    </select></label>
    <pre className="editor-json" tabIndex={0} aria-label={view === "original" ? "원본 JSON" : "초안 JSON"}>
      {asJson(view === "original" ? original : draft)}
    </pre>
  </details>;
}

function ChangeInspector({ original, draft, changes, projection, originalProjection, evidence, pendingInput, onRevert, onReset }: {
  original: RuleJson;
  draft: RuleJson;
  changes: RuleDifference[];
  projection: RuleProjection;
  originalProjection: RuleProjection;
  evidence: Record<string,boolean>;
  pendingInput: boolean;
  onRevert: (change: RuleDifference) => void;
  onReset: () => void;
}) {
  const previousCount = useRef(changes.length);
  useEffect(() => {
    if (previousCount.current > 0 && changes.length === 0) {
      document.getElementById("editor-rule-title")?.focus({ preventScroll: true });
    }
    previousCount.current = changes.length;
  }, [changes.length]);
  if (!changes.length) return null;
  return (
    <details className="editor-inspector" aria-labelledby="editor-inspector-title" onToggle={event => {
      if (!event.currentTarget.open) {
        const target = document.querySelector<HTMLElement>(".editor-rule-badges .editor-change-meta")
          ?? document.getElementById("editor-rule-title");
        target?.focus({ preventScroll: true });
      }
    }}>
      <summary className="editor-section-heading">
        <span className="editor-section-mark"><ListChecks size={19} aria-hidden="true" /></span>
        <div>
          <h3 id="editor-inspector-title" tabIndex={-1}>초안 변경 {changes.length}개</h3>
        </div>
        <ChevronDown size={18} className="flow-chevron" aria-hidden="true"/>
      </summary>
      {pendingInput ? <p className="editor-review-pending" role="status">입력 중인 값은 아직 이 검토에 포함되지 않았습니다.</p> : null}
        <ul className="editor-diff">
          {changes.map((change) => {
            const description = describeChange(change, original, draft, projection, originalProjection);
            return (
            <li key={formatPath(change.path)}>
              <strong>{description.title}</strong>
              {description.context ? <p className="editor-change-context">{description.context}</p> : null}
              <div className="editor-diff-values">
                <del aria-label={`원본 ${description.before}`}>{description.before}</del>
                <span aria-hidden="true">→</span>
                <ins aria-label={`초안 ${description.after}`}>{description.after}</ins>
              </div>
              <details className="editor-change-raw"><summary>정확한 변경 JSON</summary>
                {description.commandPath && <p>{evidence[formatPath(description.commandPath)] ? "명령 정의의 입력 형식을 확인했습니다. 기기별 지원 정보는 일부만 확인했습니다." :
                  "명령 정의와 조회 가능한 기기 지원 값으로 입력을 확인했습니다."} 실제 기기 동작은 확인하지 않았습니다.</p>}
                <code>{formatPath(change.path)}</code>
                <p>원본</p><pre tabIndex={0}>{asJson(change.before)}</pre>
                <p>초안</p><pre tabIndex={0}>{asJson(change.after)}</pre>
              </details>
              {description.nodePath ? <button type="button" className="editor-button editor-button--text editor-button--compact" onClick={() => {
                const element = document.getElementById(nodeId(description.nodePath!));
                for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
                  if (parent instanceof HTMLDetailsElement) parent.open = true;
                }
                element?.focus({ preventScroll: true }); element?.scrollIntoView({ block: "center" });
              }}>해당 동작 보기</button> : null}
              <button type="button" className="editor-button editor-button--text editor-button--compact"
                aria-label={`${description.title} 되돌리기`} onClick={() => onRevert(change)}>
                <RotateCcw size={14} aria-hidden="true" /> 되돌리기
              </button>
            </li>
          );})}
        </ul>
      <div className="editor-inspector-foot">
        <span aria-live="polite">{changes.length ? `변경된 값 ${changes.length}개` : "변경 없음"}</span>
        <button type="button" className="editor-button editor-button--text editor-button--compact"
          onClick={onReset} disabled={!changes.length}>
          <RotateCcw size={14} aria-hidden="true" /> 초안 초기화
        </button>
      </div>
    </details>
  );
}

export function RuleStatus({ status }: { status?: string }) {
  if (!status) return null;
  const isEnabled = status === "Enabled";
  const isDisabled = status === "Disabled";
  return (
    <span className={`editor-status${isEnabled ? " editor-status--enabled" : ""}`}>
      {isEnabled ? "활성" : isDisabled ? "비활성" : status ? `상태 ${status}` : "상태 미제공"}
    </span>
  );
}

function originalDuration(original: RuleJson, duration: RuleDuration): string {
  const originalValue = getRuleValue(original, duration.valuePath);
  const originalUnit = getRuleValue(original, duration.unitPath);
  return `${String(originalValue)}${typeof originalUnit === "string" ? DURATION_UNIT_LABELS[originalUnit] ?? originalUnit : ""}`;
}

function asJson(value: JsonValue | undefined): string {
  return value === undefined ? "없음" : JSON.stringify(value, null, 2);
}

function editError(error: unknown): string {
  return error instanceof Error ? error.message : "입력한 값을 초안에 반영하지 못했습니다.";
}
