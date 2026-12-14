import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Pencil } from "lucide-react";
import { anchorAttributes, SettingsButton } from "./AnchoredEditor";
import { editButtonId, executeMessage, nodeId } from "./editor-presentation";
import { conditionValueLabel } from "./command-labels";
import { decodeOperand } from "./operand";
import { CommandForm, type CommandData, type CommandEntry, type CommandFormData, type CommandFormSnapshot } from "./CommandForm";
import type { CompileSchema } from "./command-fields";
import { ConditionForm, type QuickConditionInput } from "./ConditionForm";
import { ScheduleForm } from "./ScheduleForm";
import { scheduleSource, type ScheduleInput } from "./schedule-edit";
import { conditionDetail, type DetailEdit } from "./ConditionDetail";
import { TimeConditionForm } from "./TimeConditionForm";
import { timeConditionSource, type TimeConditionInput } from "./time-condition-edit";
import { LocationModeForm, type ModeInput } from "./LocationModeForm";
import { modeSource } from "./location-mode";
import { EditActions } from "./ui";
import {
  CommandDetails, CommandLine, commandAnchor, editError,
  type FlowControls, type DurationEdit, type CommandRowProps
} from "./RuleFlow";
import {
  commandSources, editDraft, formatPath, getRuleValue,
  type JsonValue, type RuleDifference, type RuleJson, type RuleProjection, type ExecuteInput, type ConditionLiteral, type RuleCondition
} from "./draft-model";

type SettingsInput = {
  timeCondition: TimeConditionInput; locationMode: ModeInput;
};
type SettingsEdit = { [K in keyof SettingsInput]: {
  kind: K; key: string; dirty: boolean; openedDraft: RuleJson; input?: SettingsInput[K];
} }[keyof SettingsInput];
export type DraftEdit = SettingsEdit | DetailEdit
  | { kind: "condition"; key: string; dirty: boolean; openedDraft: RuleJson; input?: QuickConditionInput }
  | { kind: "command"; key: string; singleCommand: boolean; dirty: boolean; openedDraft: RuleJson; entry: CommandEntry; returnEntry?: CommandEntry; input?: CommandFormSnapshot }
  | { kind: "schedule"; key: string; dirty: boolean; openedDraft: RuleJson; input?: ScheduleInput }
  | { kind: "name"; value: string; dirty: boolean; error?: string }
  | { kind: "execute"; key: string; value: string; dirty: boolean; error?: string }
  | DurationEdit;

type ExecuteEditor = {
  label: string;
  field: string;
  current: string;
  rows: number;
  description: string;
  hint: string;
  parse: (value: string) => JsonValue;
};

type DraftEditorOptions = {
  original: RuleJson;
  baseline?: RuleJson;
  draft: RuleJson;
  projection: RuleProjection;
  changes: RuleDifference[];
  edit: DraftEdit | null;
  onEditChange: (edit: DraftEdit | null) => void;
  onDraftChange: (draft: RuleJson) => void;
  commandData: CommandData;
  compileSchema: CompileSchema;
  onReview: () => void;
  idPrefix?: string;
  allowSplit?: boolean;
  allowDeviceFields?: boolean;
  enabled?: boolean;
  embedded?: boolean;
  onLoadError?: (error: unknown) => void;
  confirmDiscard?: () => boolean;
  executeEditor?: (input: ExecuteInput, args: JsonValue | undefined) => ExecuteEditor | undefined;
};

type CardControls = FlowControls & {
  idPrefix: string;
  sources: ReturnType<typeof commandSources>;
  commandData: CommandFormData;
  commandReviewed: (command: RuleJson, limited: boolean) => void;
  edit: DraftEdit | null;
  onEditChange: (edit: DraftEdit | null) => void;
  onStartEdit: (edit: DraftEdit) => void;
  onDraftChange: (draft: RuleJson) => void;
};

function messageEditor(_input: ExecuteInput, args: JsonValue | undefined): ExecuteEditor | undefined {
  const message = executeMessage(args);
  if (!message) return;
  return {
    label: "실행할 문구 편집", field: "실행할 문구", current: message.text, rows: 3,
    description: "문구만 바꿀 수 있습니다. 기기로 전송하지 않습니다.",
    hint: "경로와 다른 설정값은 그대로 유지합니다.",
    parse: message.replace
  };
}

function editAnchorId(edit: DraftEdit, prefix: string) {
  return prefix + (edit.kind === "command" ? commandAnchor(edit.key, edit.entry)
    : editButtonId(edit.kind, edit.kind === "name" ? "" : edit.key));
}

/** Edit an immutable in-memory draft. The parent owns reviews and external actions. */
export function useRuleDraftEditor({
  original, baseline = original, draft, projection, changes, edit, onEditChange, onDraftChange, commandData, compileSchema, onReview,
  idPrefix = "", allowSplit = true, allowDeviceFields = true, enabled = true, embedded = false, onLoadError, confirmDiscard, executeEditor = messageEditor
}: DraftEditorOptions) {
  // Undo can restore a different command at the same path. Attach validation
  // evidence to the immutable command rather than the index of its row.
  const checks = useRef(new WeakMap<RuleJson, boolean>());
  const sources = useMemo(() => commandSources(draft, projection.cards), [draft, projection]);
  const evidence = useMemo(() => {
    const results: Record<string, boolean> = {};
    for (const [key, source] of sources) {
      const checked = checks.current.get(getRuleValue(draft, source.path) as RuleJson);
      if (checked !== undefined) results[key] = checked;
    }
    return results;
  }, [draft, sources]);
  const changedPaths = useMemo(() => new Set(changes.map(({ path }) => formatPath(path))), [changes]);
  const [splitDecision, setSplitDecision] = useState<string | null>(null);
  useEffect(() => { if (!allowSplit) setSplitDecision(null); }, [allowSplit]);
  const nameEdit = edit?.kind === "name" ? edit : null;
  const namePath = projection.namePath;
  const nameErrorId = useId();
  const nameFormId = useId();
  const lastEdit = useRef<DraftEdit | null>(null);
  function focusLastEdit() {
    const last = lastEdit.current;
    if (!last) return;
    const button = last.kind === "command"
      ? document.getElementById(idPrefix + commandAnchor(last.key, last.returnEntry ?? last.entry)) ??
        document.getElementById(idPrefix + commandAnchor(last.key, "command")) ??
        document.getElementById(idPrefix + commandAnchor(last.key, "details"))
      : document.getElementById(editAnchorId(last, idPrefix));
    const folded = button?.closest("details:not([open])");
    (folded?.querySelector("summary") ?? button)?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (edit) lastEdit.current = edit;
    else if (document.activeElement === document.body) focusLastEdit();
  }, [edit]);

  function focusInput(active: DraftEdit) {
    const id = editAnchorId(active, idPrefix);
    const panel = active.kind === "name" ? document.getElementById(nameFormId)
      : document.getElementById(id + "-panel");
    if (!panel) return;
    for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    const target = panel.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)") ??
      panel.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled), textarea, button:not(:disabled)") ?? panel;
    target.focus();
  }

  function allowReplacingInput() {
    if (!edit?.dirty) return true;
    if (confirmDiscard) return confirmDiscard();
    focusInput(edit);
    return false;
  }

  const readOnly: FlowControls = {
    idPrefix, original, draft, changedPaths, onReview,
    splitDecision: allowSplit ? splitDecision : null,
    toggleDecision: allowSplit ? id => setSplitDecision(current => current === id ? null : id) : undefined
  };
  // Keep popup state in the draft session, including Labs reconnection.
  function setting<K extends keyof SettingsInput>(kind: K, key: string, label: string, text: string) {
    const anchorId = idPrefix + editButtonId(kind, key);
    const active = edit?.kind === kind && "key" in edit && edit.key === key ? edit as SettingsEdit : undefined;
    const button = <button type="button" {...anchorAttributes(anchorId, !!active)}
      className="editor-direct-value" data-setting={kind}
      title={label} aria-label={label}
      onClick={() => controls.onStartEdit({ kind, key, dirty: false, openedDraft: draft } as SettingsEdit)}>
      {text}{kind === "locationMode" && <ChevronDown size={14} aria-hidden="true"/>}
    </button>;
    return { button, form: active && {
      draft, openedDraft: active.openedDraft, anchorId, savedInput: active.input as SettingsInput[K] | undefined,
      onInput: (input: SettingsInput[K], dirty: boolean) => onEditChange({ ...active, input, dirty } as SettingsEdit),
      apply: onDraftChange, cancel: () => onEditChange(null)
    } };
  }
  const controls: CardControls = {
    ...readOnly, idPrefix, sources, edit, onEditChange, onDraftChange,
    commandData: { ...commandData, compileSchema, onLoadError, confirmDiscard },
    commandReviewed: (command, limited) => { checks.current.set(command, limited); },
    duration: {
      edit: edit?.kind === "duration" ? edit : null, onEditChange, onDraftChange,
      onStartEdit: next => controls.onStartEdit(next)
    },
    commandRow: row => {
      const key = formatPath(row.command.path);
      return sources.has(key) ? <EditableCommandRow key={key} {...row} controls={controls} /> : null;
    },
    conditionValue: (literal, text, condition) =>
      <ConditionValue literal={literal} text={text} condition={condition} controls={controls} />,
    conditionDetail: (entry, condition) => conditionDetail(entry, condition, {
      draft, baseline, idPrefix, data: controls.commandData, allowDeviceFields,
      edit: edit?.kind === "detail" ? edit : null, start: controls.onStartEdit, change: onEditChange, apply: onDraftChange,
    }),
    modeControl: item => {
      const source = modeSource(draft, item);
      if (!source) return null;
      const label = source.action ? "장소 모드 변경 편집" : "장소 모드 값 편집";
      const { button, form } = setting("locationMode", formatPath(source.path), label, item.modeName ?? source.mode);
      return <>{button}{form && <LocationModeForm {...form} source={source} data={controls.commandData}/>}</>;
    },
    timeConditionForm: (condition, text) => {
      const source = timeConditionSource(draft, condition);
      if (!source) return null;
      const { button, form } = setting("timeCondition", formatPath(source.path), "시간 값 편집", text);
      return <>{button}{form && <TimeConditionForm {...form} source={source}/>}</>;
    },
    scheduleForm: (card, text) => {
      const source = scheduleSource(draft, card);
      if (!source) return null;
      const key = formatPath(source.path);
      const id = idPrefix + editButtonId("schedule", key);
      const active = edit?.kind === "schedule" && edit.key === key ? edit : null;
      return <>
        <button type="button" {...anchorAttributes(id, !!active)} className="editor-direct-value editor-schedule-value"
          title="일정 편집" aria-label="일정 편집"
          onClick={() => controls.onStartEdit({ kind: "schedule", key, openedDraft: draft, dirty: false })}>
          {text}
        </button>
        {active && <ScheduleForm source={source} draft={draft} openedDraft={active.openedDraft} anchorId={id}
          savedInput={active.input} onInput={(input, dirty) => onEditChange({ ...active, input, dirty })}
          apply={onDraftChange} cancel={() => onEditChange(null)}/>}
      </>;
    },
    executeForm: input => {
      const editor = executeEditor(input, getRuleValue(draft, input.path));
      return editor ? <ExecuteForm input={input} editor={editor} controls={controls} /> : null;
    },
    onStartEdit: (next) => {
      if (edit?.kind === "command" && next.kind === "command" && edit.key === next.key && edit.entry !== next.entry) {
        onEditChange({ ...edit, entry: next.entry, returnEntry: next.entry === "details" ? edit.entry : undefined });
        return;
      }
      if (edit && next.kind === edit.kind && "key" in next && "key" in edit && edit.key === next.key) {
        if (!edit.dirty) onEditChange(null);
        else focusInput(edit);
        return;
      }
      if (allowReplacingInput()) onEditChange(next);
    }
  };

  const nameButton = enabled && namePath ? (
    <button type="button" id={idPrefix + editButtonId("name")}
      className="editor-icon-button editor-title-edit" aria-label="이름 편집" title="이름 편집"
      aria-expanded={!!nameEdit} aria-controls={nameEdit ? nameFormId : undefined}
      onClick={() => {
        if (nameEdit) focusInput(nameEdit);
        else controls.onStartEdit({ kind: "name", dirty: false, value: projection.name });
      }}><Pencil size={16} aria-hidden="true" /></button>
  ) : null;
  const nameForm = enabled && namePath && nameEdit ? (
    <form id={nameFormId} className="editor-name-form"
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onEditChange(null); } }}
      onSubmit={event => {
        event.preventDefault();
        try {
          const next = editDraft(draft, namePath, nameEdit.value);
          if (embedded && nameEdit.value !== nameEdit.value.trim()) {
            onEditChange({ ...nameEdit, error: "룰 이름 앞뒤의 공백을 지워 주세요." });
            return;
          }
          onDraftChange(next);
        } catch (error) {
          onEditChange({ ...nameEdit, error: editError(error) });
        }
      }}>
      <label className="editor-edit-field">
        룰 이름
        <input type="text" autoFocus value={nameEdit.value} aria-invalid={nameEdit.error ? true : undefined}
          aria-describedby={nameEdit.error ? nameErrorId : undefined}
          onChange={(event) => onEditChange({
            ...nameEdit, value: event.target.value, dirty: event.target.value !== projection.name, error: undefined
          })} />
      </label>
      <EditActions onCancel={() => onEditChange(null)} />
      {nameEdit.error ? <p id={nameErrorId} className="editor-validate" role="alert">{nameEdit.error}</p> : null}
    </form>
  ) : null;
  return { flowControls: enabled ? controls : readOnly, nameButton, nameForm, evidence, focusLastEdit, allowReplacingInput };
}

function EditableCommandRow({ card, command, controls, prefix, extra }: CommandRowProps & { controls: CardControls }) {
  const key = formatPath(command.path);
  const source = controls.sources.get(key)!;
  const edit = controls.edit?.kind === "command" && controls.edit.key === key ? controls.edit : null;
  function start(entry: CommandEntry) {
    controls.onStartEdit({ kind: "command", key, singleCommand: source.singleCommand, openedDraft: controls.draft, dirty: false, entry });
  }
  return <div className="command-inline-row" id={controls.idPrefix + nodeId(command.path)} tabIndex={-1}>
    <div className="command-readline">
      {prefix && <div className="command-row-prefix">{prefix}</div>}
      <CommandLine card={card} command={command} draft={controls.draft} editor={{
        idPrefix: controls.idPrefix, single: source.single, active: edit?.entry ?? null,
        start
      }}/>
      <SettingsButton anchorId={controls.idPrefix + commandAnchor(key, "details")} open={edit?.entry === "details"}
        owner={controls.idPrefix + key} label={command.name + " 상세"} onClick={() => start("details")}/>
    </div>
    {edit && <CommandForm source={source} draft={controls.draft} openedDraft={edit.openedDraft} data={controls.commandData}
      entry={edit.entry} quickEntry={edit.returnEntry ?? edit.entry}
      details={<>{extra}<CommandDetails card={card} command={command} controls={controls} editor={null}/></>}
      anchorId={controls.idPrefix + commandAnchor(key, edit.entry)} pending={edit.dirty}
      onDirty={dirty => controls.onEditChange({ ...edit, dirty })}
      savedInput={edit.input} onInput={(input,dirty)=>controls.onEditChange({...edit,input,dirty})}
      apply={(draft,limited) => {
        controls.commandReviewed(getRuleValue(draft, source.path) as RuleJson, limited);
        controls.onDraftChange(draft);
      }}
      cancel={() => controls.onEditChange(null)}/>}
  </div>;
}

function ExecuteForm({ input, editor, controls }: { input: ExecuteInput; editor: ExecuteEditor; controls: CardControls }) {
  const errorId = useId();
  const key = formatPath(input.path);
  const edit = controls.edit?.kind === "execute" && controls.edit.key === key ? controls.edit : null;
  const id = controls.idPrefix + editButtonId("execute", key);
  if (!edit) return <div className="editor-execute">
    <button type="button" id={id} className="editor-button editor-button--outline editor-button--compact"
      onClick={() => controls.onStartEdit({ kind: "execute", key, value: editor.current, dirty: false })}>
      <Pencil size={14} aria-hidden="true" /> {editor.label}
    </button>
    <p>{editor.description}</p>
  </div>;
  return <form id={id + "-panel"} className="editor-execute"
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); controls.onEditChange(null); } }}
    onSubmit={event => {
      event.preventDefault();
      try {
        controls.onDraftChange(editDraft(controls.draft, input.path, editor.parse(edit.value)));
      } catch (error) { controls.onEditChange({ ...edit, error: editError(error) }); }
    }}>
    <label className="editor-edit-field">{editor.field}
      <textarea autoFocus rows={editor.rows} spellCheck={false} maxLength={20000} value={edit.value}
        aria-invalid={edit.error ? true : undefined} aria-describedby={edit.error ? errorId : undefined}
        onChange={event => controls.onEditChange({ ...edit, value: event.target.value, dirty: event.target.value !== editor.current, error: undefined })} />
    </label>
    <p>{editor.hint}</p>
    <EditActions onCancel={() => controls.onEditChange(null)} />
    {edit.error ? <p id={errorId} className="editor-validate" role="alert">{edit.error}</p> : null}
  </form>;
}

function ConditionValue({ literal, text, condition, controls }: {
  literal: ConditionLiteral; text: string; condition?: RuleCondition; controls: CardControls;
}) {
  // Keep focus on the same value even after changing the comparison operator.
  const key = condition ? formatPath(condition.path.slice(0, -1)) : formatPath(literal.path);
  const range = condition?.path.at(-1) === "between";
  const id = controls.idPrefix + editButtonId("condition", key);
  const edit = controls.edit?.kind === "condition" && controls.edit.key === key ? controls.edit : null;
  const choice = !!conditionValueLabel(literal.capability, literal.attribute,
    decodeOperand(getRuleValue(controls.draft, literal.path)));
  return <>
    <button type="button" {...anchorAttributes(id, !!edit, choice ? "listbox" : "dialog")} className="editor-direct-value"
      aria-label={literal.subject + " " + (range ? "범위 값" : literal.label) + " 편집"}
      onClick={() => controls.onStartEdit({ kind: "condition", key, openedDraft: controls.draft, dirty: false })}>
      {text}{choice && <ChevronDown size={15} aria-hidden="true"/>}
    </button>
    {edit && <ConditionForm literal={literal} condition={condition} data={controls.commandData} draft={controls.draft} openedDraft={edit.openedDraft}
      anchorId={id} onDirty={dirty => { if (edit.dirty !== dirty) controls.onEditChange({ ...edit, dirty }); }}
      savedInput={edit.input} onInput={(input,dirty)=>controls.onEditChange({...edit,input,dirty})}
      apply={controls.onDraftChange} cancel={() => controls.onEditChange(null)}/>}
  </>;
}
