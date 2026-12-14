import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ListChecks, Redo2, RefreshCw, RotateCcw, Undo2 } from "lucide-react";
import { deviceNamesFor, displayProjection } from "./display-model";
import { describeChange } from "./editor-presentation";
import { isConnectionError, type ListedRule } from "./api";
import { compileSchema } from "./command-input";
import type { CommandData } from "./CommandForm";
import { RuleApply } from "./RuleApply";
import { DemoRuleInfo } from "./DemoRuleInfo";
import { ChangeRows, RuleJsonBody, asJson } from "./RuleChanges";
import { RuleFlow, ReviewLink } from "./RuleFlow";
import { useRuleDraftEditor, type DraftEdit } from "./RuleDraftEditor";
import { formatPath, projectRule, type RuleDifference, type RuleJson, type RuleProjection } from "./draft-model";
import { reviewChanges, revertReviewChange, type ReviewChange } from "./review-changes";
import { useDraftHistory } from "./useDraftHistory";
import { flowNodes } from "./condition-path";
import { modeSource, type ReadModes } from "./location-mode";

export type { DraftEdit } from "./RuleDraftEditor";

export function RuleDetail({
  rule, demo, original, draft, projection: rawProjection, changes, edit, onEditChange,
  onDraftChange, onRefresh, onReset, deviceError, commandData, allowApply, onSaved, locationName, applyBlocked
}: {
  rule: ListedRule;
  demo?: boolean;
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
  commandData: CommandData & { onConnectionError?: () => void };
  allowApply?: boolean;
  applyBlocked?: boolean;
  onSaved?: () => void;
  locationName?: string;
}) {
  // Sample display-only metadata on entry and actual draft changes. A lookup in an
  // open or cancelled editor must never relabel that button or its neighbours.
  const modeNames = useMemo(() => new Map<string, Map<string, string>>(), [original, commandData.locationId, commandData.modes]);
  const readModes = commandData.modes;
  const modes = useMemo<ReadModes | undefined>(() => readModes && (async (locationId, signal) => {
    const list = await readModes(locationId, signal);
    if (!signal.aborted) modeNames.set(locationId, new Map(list.map(({ id, name }) => [
      id, list.some(other => other.id !== id && other.name === name) ? name + " · " + id : name
    ])));
    return list;
  }), [readModes, modeNames]);
  function display(view: RuleProjection, rule: RuleJson) {
    const result = displayProjection(view, rule, commandData);
    if (modeNames.size) for (const node of flowNodes(result.cards)) {
      const source = modeSource(rule, node);
      if (source) node.modeName = modeNames.get(source.locationId ?? commandData.locationId)?.get(source.mode);
    }
    return result;
  }
  const projection = useMemo(() => display(rawProjection,draft),[rawProjection,draft,commandData.devices,commandData.display,modeNames]);
  const originalProjection = useMemo(() => display(projectRule(original, { deviceNames: deviceNamesFor(commandData.devices) }), original),
    [original,draft,commandData.devices,commandData.display,modeNames]);
  const onLoadError = useCallback((error: unknown) => {
    if (isConnectionError(error)) commandData.onConnectionError?.();
  }, [commandData.onConnectionError]);
  const history = useDraftHistory(original, draft, onDraftChange);
  const review = useMemo(() => reviewChanges(changes, original, draft, originalProjection, projection),
    [changes, original, draft, originalProjection, projection]);
  const { flowControls, nameButton, nameForm, evidence, allowReplacingInput } = useRuleDraftEditor({
    original, draft, projection, changes, edit, onEditChange, onDraftChange: history.commit, commandData: { ...commandData, modes }, compileSchema, onLoadError,
    confirmDiscard: () => window.confirm("입력 중인 값을 지우고 계속할까요?"),
    executeEditor: (input, args) => ({
      label: input.label, field: input.label + " (JSON 배열)", current: asJson(args), rows: 10,
      description: "설정값을 초안에만 반영합니다. 기기로 전송하지 않습니다.",
      hint: "JSON 형식만 확인합니다. 경로와 설정값의 기기 지원 여부는 검증하지 않습니다.",
      parse(value) {
        try { return JSON.parse(value); } catch { throw new Error("올바른 JSON 배열을 입력하세요."); }
      }
    }),
    onReview() {
      const inspector = document.getElementById("editor-inspector-title");
      const disclosure = inspector?.closest("details");
      if (disclosure) disclosure.open = true;
      inspector?.focus({ preventScroll: true });
      inspector?.scrollIntoView({ block: "start" });
    },
  });
  const nameChanged = projection.namePath && flowControls.changedPaths.has(formatPath(projection.namePath));
  const status = typeof original.status === "string" ? original.status : rule.status;
  const moreDetails = useRef<HTMLDetailsElement>(null);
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

  return (
    <div className="editor-workbench">
      <header className="editor-rule-header">
        <div className="editor-rule-title">
          <div className="editor-rule-badges">
            <span className="editor-badge-base" data-covered={!!edit?.dirty} inert={!!edit?.dirty}>
              {review.length ? <ReviewLink controls={flowControls} label={`변경됨 · ${review.length}개`}/> : <RuleStatus status={status} />}
            </span>
            {edit?.dirty && <span className="editor-change-badge">입력 중</span>}
          </div>
          <div className="editor-rule-name">
            <h2 id="editor-rule-title" tabIndex={-1}>{projection.name}</h2>
            {demo && <DemoRuleInfo ruleId={rule.id} />}
            {nameButton}
          </div>
        </div>
        <div className="editor-rule-header-actions">
          <button type="button" className="editor-icon-button" disabled={!!edit || !history.steps}
            title="실행 취소" aria-label="실행 취소" onClick={history.undo}><Undo2 size={17} aria-hidden="true"/></button>
          <button type="button" className="editor-icon-button" disabled={!!edit || !history.canRedo}
            title="다시 실행" aria-label="다시 실행" onClick={history.redo}><Redo2 size={17} aria-hidden="true"/></button>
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
        {nameForm}
      </header>

      <div className="editor-detail-grid">
        <RuleFlow projection={projection} controls={flowControls} deviceError={deviceError} />
        <ChangeInspector original={original} draft={draft} changes={review} projection={projection} originalProjection={originalProjection}
          evidence={evidence} pendingInput={!!edit?.dirty}
          onReset={onReset}
          onRevert={(change) => {
            if (allowReplacingInput()) history.commit(revertReviewChange(original, draft, change));
          }}
        />
        <RuleJsonDetails original={original} draft={draft} />
        {allowApply && onSaved && <RuleApply locationId={commandData.locationId} ruleId={rule.id}
          locationName={locationName} blocked={applyBlocked}
          original={original} draft={draft} pendingInput={!!edit?.dirty} onSaved={onSaved}
          summaries={review.map(change=>describeChange(change,original,draft,projection,originalProjection))}/>}
      </div>
    </div>
  );
}

function RuleJsonDetails({ original, draft }: { original: RuleJson; draft: RuleJson }) {
  const [view, setView] = useState("original");
  return <details className="editor-json-details">
    <summary>JSON 보기</summary>
    <label>표시할 JSON <select value={view} onChange={event => setView(event.target.value)}>
      <option value="original">원본</option><option value="draft">초안</option>
    </select></label>
    <RuleJsonBody value={view === "original" ? original : draft} label={view === "original" ? "원본 JSON" : "초안 JSON"} />
  </details>;
}

function ChangeInspector({ original, draft, changes, projection, originalProjection, evidence, pendingInput, onRevert, onReset }: {
  original: RuleJson;
  draft: RuleJson;
  changes: ReviewChange[];
  projection: RuleProjection;
  originalProjection: RuleProjection;
  evidence: Record<string,boolean>;
  pendingInput: boolean;
  onRevert: (change: ReviewChange) => void;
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
      <ChangeRows original={original} draft={draft} changes={changes} projection={projection}
        originalProjection={originalProjection} evidence={evidence} onRevert={onRevert} />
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
