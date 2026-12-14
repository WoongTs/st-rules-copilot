import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, Check, ChevronDown, Copy, Redo2, Undo2 } from "lucide-react";
import { diffRule } from "../editor/draft-model";
import { reviewChanges, revertReviewChange, type ReviewChange } from "../editor/review-changes";
import { useDraftHistory } from "../editor/useDraftHistory";
import { previewProjection } from "./preview-projection";
import { describeChange, type ReviewDescription } from "../editor/editor-presentation";
import { RuleFlow } from "../editor/RuleFlow";
import { DeviceIcons, DeviceImage } from "../editor/ui";
import { cardIconUrl } from "../../../worker/src/card-icons";
import { useRuleDraftEditor, type DraftEdit } from "../editor/RuleDraftEditor";
import { compileScalar } from "./scalar-compiler";
import { useEditorData, type ReadOptions } from "./editor-options";
import { ChangeRows, RuleJsonBody } from "../editor/RuleChanges";

import { failureMessage, failureReason, previewEdit, type PreviewIssue as Issue, type PreviewResult } from "../../../worker/src/mcp-beta/contract";
import { durationEdit, singleWait } from "./handoff";
import {
  checkedEdit, MAX_MESSAGE_LENGTH, uncheckedRequest, verifiedResult, type CheckAgain, type CheckedEdit, type DeliveryResult, type ShareResult
} from "./checked-edit";

type Delivery = "editing" | "checking" | "failed" | "manual" | "sharing" | "oversize" | DeliveryResult;
type Verified = { change: string; payload: CheckedEdit; result: PreviewResult };

// The compact card uses the same labels before and after sending. Keep the
// detailed schedule type in the editor and the chat payload unchanged.
function cardSummary(change: ReviewChange, detail: ReviewDescription) {
  return {
    title: change.grouped === "schedule" ? "일정" : detail.summary?.title ?? detail.title,
    before: detail.summary?.before ?? detail.before,
    after: detail.summary?.after ?? detail.after,
    raw: detail.raw
  };
}

function CopyRequest({ text, checked = false }: { text: string; checked?: boolean }) {
  const message = useRef<HTMLParagraphElement>(null);
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("복사했습니다. 같은 채팅에 붙여 넣으세요.");
    } catch {
      // The embedding host may disable the clipboard in its sandbox.
      if (message.current) window.getSelection()?.selectAllChildren(message.current);
      setStatus("자동 복사가 차단됐습니다. 위 문장을 직접 복사하세요.");
    }
  }

  return <>
    <p ref={message} className="editor-handoff-text">{text}</p>
    <div className="editor-handoff-actions">
      <span role="status">{status}</span>
      <button type="button" className="editor-button editor-button--outline" onClick={copy}>
        <Copy size={15} aria-hidden="true" />{checked ? "결과 복사" : "요청문 복사"}
      </button>
    </div>
  </>;
}

function CheckNotes({ label, issues }: { label: string; issues: Issue[] }) {
  if (!issues.length) return null;
  return <div className="editor-preview-check" role="status">
    <details>
      <summary>{label} {issues.length}건 · {issues[0].message}</summary>
      <ul>{issues.map(({ path, message, suggestedPath }, index) =>
        <li key={index}>{message} <code>{path}</code>
          {suggestedPath && <> → <code>{suggestedPath}</code></>}</li>
      )}</ul>
    </details>
  </div>;
}

/** One mounted card represents one complete result. The host remounts it on a new result. */
export function RulePreviewCard({ result: initial, allowEdit = false, readOptions, checkAgain, share, current }: {
  result: PreviewResult;
  allowEdit?: boolean;
  readOptions?: ReadOptions;
  checkAgain?: CheckAgain;
  share: ShareResult;
  current: () => boolean;
}) {
  const [result, setResult] = useState(initial);
  const { checked, target, check } = result;
  const creating = initial.original === null;
  // For a new Rule, show the changes since the card opened without implying a saved original.
  const original = initial.original ?? initial.checked;
  const beforeLabel = creating ? "처음 초안" : "원본";
  const root = useRef<HTMLElement>(null);
  const changesPanel = useRef<HTMLDetailsElement>(null);
  const handoff = useRef<HTMLDivElement>(null);
  const prefix = useId() + "-";
  const [wide, setWide] = useState(false);
  const [edit, setEdit] = useState<DraftEdit | null>(null);
  const commandData = useEditorData(result, readOptions, (edit?.kind === "detail" && edit.deviceFields) ||
    (edit?.kind === "command" && edit.singleCommand && edit.entry === "details"));
  const renderIcon = useMemo<React.ContextType<typeof DeviceIcons>>(() => {
    const devices = new Map(commandData.devices.map(d => [d.deviceId, d]));
    return (targets, fallback) => {
      const urls = targets.map(({ deviceId, componentId }) => cardIconUrl(
        devices.get(deviceId)?.components?.find(part => part.componentId === componentId)?.iconKey));
      const src = urls[0];
      return src && urls.every(url => url === src) ? <DeviceImage key={src} src={src} fallback={fallback}/> : null;
    };
  }, [commandData.devices]);
  const [draft, setDraft] = useState(checked);
  const directChanges = useMemo(() => draft === checked ? [] : diffRule(checked, draft), [checked, draft]);
  const edited = directChanges.length > 0;
  const [delivery, setDelivery] = useState<Delivery>("editing");
  const busy = useRef(false);
  const [verified, setVerified] = useState<Verified>();
  const [error, setError] = useState("");
  const [revertError, setRevertError] = useState(false);
  // Like the web editor, only refresh display labels when a draft changes.
  // Loading options in an open form must not move its anchor.
  const project = useMemo(() => previewProjection(commandData.devices, commandData),
    [commandData.devices, commandData.locationId, commandData.display, draft]);
  const baseline = useMemo(() => project(checked), [checked, project]);
  const projection = useMemo(() => edited ? project(draft) : baseline, [draft, project, edited, baseline]);
  const directReview = useMemo(() => reviewChanges(directChanges, checked, draft, baseline, projection),
    [checked, draft, directChanges, baseline, projection]);
  // The familiar one-wait wording is a convenience, never an eligibility test.
  const single = useMemo(() => {
    if (!edited || creating) return;
    const wait = singleWait(baseline.cards);
    return wait && durationEdit(result, wait, directChanges);
  }, [edited, creating, baseline, result, directChanges]);
  const locked = delivery === "checking" || delivery === "sharing";
  const showingReceipt = verified && !["editing", "checking", "failed", "manual"].includes(delivery);
  const originalProjection = useMemo(() => project(original), [original, project]);
  const changes = useMemo(() => diffRule(original, draft), [original, draft]);
  const review = useMemo(() => reviewChanges(changes, original, draft, originalProjection, projection),
    [original, draft, changes, originalProjection, projection]);
  const sharedBaseline = useMemo(() => original === checked || !diffRule(original, checked).length, [original, checked]);
  const combinedReview = sharedBaseline && edited && !showingReceipt;
  const showEditJump = edited && !locked && !showingReceipt;
  const showSummary = review.length === 1 || (review.length > 1 && !combinedReview) || (creating && edited);
  const first = review.length === 1
    ? cardSummary(review[0], describeChange(review[0], original, draft, projection, originalProjection))
    : null;

  // Capture the changes since the last checked draft before advancing it.
  // The header compares against the original, which can include earlier edits.
  function receiptSummary() {
    const count = `이번 편집 ${directReview.length}건`;
    if (directReview.length !== 1) return count;
    const item = directReview[0];
    const detail = cardSummary(item, describeChange(item, checked, draft, projection, baseline));
    if (detail.raw) return count;
    const label = `${detail.title} ${detail.before} → ${detail.after}`;
    return label.length > 160 || /[\p{Cc}\p{Cf}]/u.test(label) ? count : label;
  }

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      // A host can briefly collapse its iframe while measuring or moving it.
      // Only a usable layout should change the user's branch selection.
      if (entry.contentRect.width <= 0) return;
      const fits = entry.contentRect.width >= 640;
      setWide(fits);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function receipt(status: Delivery, value: Verified) {
    if (!current()) return;
    // Only an accepted message advances the baseline of the next delta. On
    // rejection or uncertainty, the next explicit edit still includes every
    // unsent field. No automatic retry runs in the background.
    if (status === "accepted" || status === "messageOnly") {
      setResult(value.result);
      setDraft(value.result.checked);
    }
    setDelivery(status);
  }

  async function publish(value: Verified) {
    if (value.payload.text.length > MAX_MESSAGE_LENGTH) return receipt("oversize", value);
    setDelivery("sharing");
    try {
      const outcome = await share.deliver(value.payload);
      receipt(outcome, value);
    } catch {
      receipt("unconfirmed", value);
    }
  }

  async function complete() {
    if (!edited || edit || busy.current || !current()) return;
    if (!checkAgain) return setDelivery("manual");
    busy.current = true;
    setDelivery("checking");
    try {
      const response = await checkAgain(previewEdit(target, draft));
      if (!current()) return;
      const match = verifiedResult(result, draft, response);
      if (match.state === "stale") {
        setError("편집 중 원본 룰이 바뀌었습니다. 최신 룰을 다시 열고 이번 편집과 비교해 주세요.");
        setDelivery("failed");
        return;
      }
      const next = match.result;
      if (!next || !next.check.referencesOk || next.check.notices.length) {
        const reason = failureReason(response);
        setError(reason ? failureMessage[reason] : next?.check.errors[0]?.message ?? next?.check.notices[0]?.message ??
          "수정본과 일치하는 검사 결과를 받지 못했습니다.");
        setDelivery("failed");
        return;
      }
      const payload = checkedEdit(result, next, single?.summary, project);
      const value = { change: receiptSummary(), payload, result: next };
      setVerified(value);
      await publish(value);
    } catch {
      if (!current()) return;
      setError("검사에 실패했습니다. 입력한 값은 이 카드에 남아 있습니다.");
      setDelivery("failed");
    } finally {
      busy.current = false;
    }
  }

  async function retryDelivery() {
    if (!current() || !verified || busy.current) return;
    busy.current = true;
    try { await publish(verified); }
    finally { busy.current = false; }
  }

  const history = useDraftHistory(checked, draft, next => {
    if (busy.current || !current()) return;
    setRevertError(false);
    if (next !== draft) {
      if (next === checked) setVerified(undefined);
      setDelivery("editing");
      setDraft(next);
    }
    setEdit(null);
  });

  function revertChange(change: ReviewChange) {
    if (edit || busy.current || !current()) return;
    try {
      history.commit(revertReviewChange(checked, draft, change));
      handoff.current?.querySelector("summary")?.focus({ preventScroll: true });
    } catch {
      setRevertError(true);
    }
  }

  function jumpToEdits() {
    const section = handoff.current;
    if (!section) return;
    const details = section.querySelector("details");
    if (details) details.open = true;
    (details?.querySelector("summary") ?? section).focus({ preventScroll: true });
    section.scrollIntoView({ block: "start" });
  }

  const editable = allowEdit && check.referencesOk && !check.errors.length && !check.notices.length;
  const editor = useRuleDraftEditor({
    original, baseline: checked, draft, projection, changes, edit, onEditChange: setEdit, onDraftChange: history.commit,
    commandData, compileSchema: compileScalar, idPrefix: prefix, allowSplit: wide,
    enabled: editable && !locked, embedded: true, allowDeviceFields: !!readOptions,
    onReview() {
      if (combinedReview) return jumpToEdits();
      const panel = changesPanel.current;
      if (!panel) return;
      panel.open = true;
      panel.querySelector("summary")?.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "nearest" });
    }
  });
  const controls = readOptions ? editor.flowControls
    : { ...editor.flowControls, conditionValue: undefined, commandRow: undefined };
  const undo = <button type="button" className="editor-button editor-button--text"
    disabled={!!edit} onClick={() => { history.undo(); editor.focusLastEdit(); }}>
    <Undo2 size={16} aria-hidden="true" />실행 취소
  </button>;
  const redo = history.canRedo && <button type="button" className="editor-button editor-button--text"
    disabled={!!edit} onClick={() => { history.redo(); editor.focusLastEdit(); }}>
    <Redo2 size={16} aria-hidden="true" />다시 실행
  </button>;

  return <article ref={root} className="rule-editor rule-editor--embedded" data-dirty={edited}
    aria-labelledby={prefix + "title"}>
    <header className="editor-preview-header">
      <div className="editor-preview-heading">
        <div className="editor-preview-place">
          {target.locationName && <span>{target.locationName}</span>}
          <span className="editor-preview-badge">{creating ? "새 룰 초안" : review.length ? "수정 초안" : "미리보기"}</span>
        </div>
        <div className="editor-preview-name">
          <h2 id={prefix + "title"}>{projection.name}</h2>
          {editor.nameButton}
        </div>
      </div>
      {editor.nameForm}
      {(showSummary || showEditJump) && <p className="editor-preview-summary" aria-live="polite">
        {review.length > 1 ? !combinedReview && <span>{beforeLabel} 대비 변경 {review.length}건</span> :
          !first ? creating && "처음 초안과 같은 내용입니다." : first.raw ?
          "변경된 부분을 아래에서 확인하세요." :
          <><strong>{first.title}</strong>
            <span className="preview-values"><del>{first.before}</del> → <ins>{first.after}</ins></span></>}
        {showEditJump && <button type="button" className="editor-preview-jump"
          aria-controls={prefix + "finish"} onClick={jumpToEdits}>이번 편집 {directReview.length}건 확인<ArrowDown size={14} aria-hidden="true" /></button>}
      </p>}
    </header>
    <CheckNotes label="참조 오류" issues={check.errors} />
    <CheckNotes label="확인할 부분" issues={check.notices} />
    <DeviceIcons.Provider value={renderIcon}>
      <RuleFlow projection={projection} controls={controls} />
    </DeviceIcons.Provider>
    {!edited && editable && !locked && (history.steps > 0 || history.canRedo) &&
      <div className="editor-handoff-actions">{history.steps > 0 && undo}{redo}</div>}
    {edited && !showingReceipt && <div className="editor-handoff" ref={handoff} id={prefix + "finish"} tabIndex={-1}
      role="group" aria-label="이번 편집 검토">
      <p role="status">
        {delivery === "editing" && verified && verified.result !== result && !edit &&
          "전송이 확인되지 않은 이전 편집도 포함합니다. "}
        {delivery === "editing" && (edit ? "입력 중인 항목을 확인하거나 취소해 주세요." : checkAgain
          ? share.canMessage ? "채팅에 반영한 후 저장 여부를 결정할 수 있습니다."
            : "검사 후 변경 내용을 복사할 수 있습니다."
          : "요청문을 복사해 채팅에서 검사를 요청하세요.")}
        {delivery === "checking" && "수정본을 검사하고 있습니다."}
        {delivery === "failed" && error + " 채팅에 전달하지 않았습니다."}
        {delivery === "manual" && "아직 검사하지 않았습니다. 요청문을 복사해 채팅에 붙여 넣으세요."}
      </p>
      {!locked && <div className="editor-handoff-actions">
        {history.steps > 0 && !history.oneStepToBase && undo}
        {redo}
        <button type="button" className="editor-preview-restore editor-button editor-button--text"
          disabled={!!edit} onClick={() => {
            if (history.oneStepToBase) history.undo();
            else history.reset();
            editor.focusLastEdit();
          }}>변경 취소</button>
        {delivery !== "manual" && <button type="button" className="editor-button editor-button--primary"
          disabled={!!edit} onClick={complete}>
          <Check size={15} aria-hidden="true" />{delivery === "failed" ? "다시 검사"
            : !checkAgain ? "요청문 보기" : share.canMessage ? "채팅에 반영" : "변경 내용 검사"}
        </button>}
      </div>}
      {delivery === "manual" && <CopyRequest text={single?.request ?? uncheckedRequest(result, draft)} />}
      {!locked && <details className="editor-current-review">
        <summary>{combinedReview ? "변경 내역" : "이번 편집 내역"}<ChevronDown size={16} className="flow-chevron" aria-hidden="true"/></summary>
        {revertError && <p role="alert">이 변경을 되돌리지 못했습니다. 현재 값은 유지했습니다.</p>}
        <ChangeRows original={checked} draft={draft} changes={directReview} projection={projection}
          originalProjection={baseline} idPrefix={prefix} beforeLabel="편집 전" afterLabel="편집 후"
          onRevert={edit ? undefined : revertChange} />
      </details>}
    </div>}
    {showingReceipt && verified && <div className="editor-handoff">
      <p role="status" className="editor-receipt">
        <span className="editor-receipt-summary"><strong>{verified.change}</strong><span>참조 검사 완료</span></span>
        {delivery === "sharing" && "채팅에 전달 중입니다."}
        {delivery === "accepted" && "채팅에 전송을 요청했습니다."}
        {delivery === "messageOnly" && "변경 내역만 채팅에 전송 요청했습니다."}
        {delivery === "contextOnly" && "대화 맥락만 갱신했습니다. 변경 내역은 복사해 보낼 수 있습니다."}
        {delivery === "unsupported" && "메시지를 복사해 채팅에 붙여 넣으세요."}
        {delivery === "oversize" && "변경 내용이 길어 자동으로 보내지 않았습니다. 전체 내용을 복사할 수 있습니다."}
        {delivery === "rejected" && "채팅에서 메시지를 받지 않았습니다."}
        {delivery === "unconfirmed" && "전송 여부를 확인할 수 없습니다. 채팅을 먼저 확인하세요."}
      </p>
      {delivery === "rejected" && <button type="button" className="editor-button editor-button--text"
        disabled={!!edit} onClick={retryDelivery}>결과 다시 전달</button>}
      {["unsupported", "contextOnly", "unconfirmed", "rejected", "oversize"].includes(delivery) &&
        <CopyRequest checked text={verified.payload.text} />}
    </div>}
    {!!review.length && !combinedReview && <details ref={changesPanel} className="editor-preview-changes">
      <summary>{edited ? beforeLabel + "과 비교" : "변경 내역"}<ChevronDown size={16} className="flow-chevron" aria-hidden="true"/></summary>
      <ChangeRows original={original} draft={draft} changes={review} projection={projection}
        originalProjection={originalProjection} idPrefix={prefix} beforeLabel={beforeLabel} />
    </details>}
    <details className="editor-preview-json editor-json-details">
      <summary>{creating ? "새 룰 초안 JSON" : "원본과 수정본 JSON"}<ChevronDown size={16} className="flow-chevron" aria-hidden="true"/></summary>
      {!creating && <>
        <h3>원본</h3>
        <RuleJsonBody value={original} label="원본 JSON" />
        <h3>{edited ? "카드에서 바꾼 수정본" : "수정본"}</h3>
      </>}
      <RuleJsonBody value={draft} label={creating ? "새 룰 초안 JSON" : "수정본 JSON"} />
    </details>
  </article>;
}
