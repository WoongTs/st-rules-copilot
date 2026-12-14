import { RotateCcw } from "lucide-react";
import { describeChange, nodeId } from "./editor-presentation";
import { formatPath, type JsonValue, type RuleJson, type RuleProjection } from "./draft-model";
import type { ReviewChange } from "./review-changes";

export function asJson(value: JsonValue | undefined): string {
  return value === undefined ? "없음" : JSON.stringify(value, null, 2);
}

export function RuleJsonBody({ value, label }: { value: RuleJson; label: string }) {
  return <pre className="editor-json" tabIndex={0} aria-label={label}>{asJson(value)}</pre>;
}

export function ChangeRows({ original, draft, changes, projection, originalProjection, evidence, onRevert, idPrefix = "",
  beforeLabel = "원본", afterLabel = "초안" }: {
  original: RuleJson;
  draft: RuleJson;
  changes: ReviewChange[];
  projection: RuleProjection;
  originalProjection: RuleProjection;
  evidence?: Record<string,boolean>;
  onRevert?: (change: ReviewChange) => void;
  idPrefix?: string;
  beforeLabel?: string;
  afterLabel?: string;
}) {
  return (
    <ul className="editor-diff">
      {changes.map((change) => {
        const description = describeChange(change, original, draft, projection, originalProjection);
        return (
        <li key={formatPath(change.path)}>
          <strong>{description.title}</strong>
          {description.context ? <p className="editor-change-context">{description.context}</p> : null}
          <div className="editor-diff-values">
            <del aria-label={`${beforeLabel} ${description.before}`}>{description.before}</del>
            <span aria-hidden="true">→</span>
            <ins aria-label={`${afterLabel} ${description.after}`}>{description.after}</ins>
          </div>
          <details className="editor-change-raw"><summary>변경 상세 JSON</summary>
            {description.commandPath && evidence && Object.hasOwn(evidence, formatPath(description.commandPath)) && <p>{evidence[formatPath(description.commandPath)] ? "명령 정의의 입력 형식을 확인했습니다. 기기별 지원 정보는 일부만 확인했습니다." :
              "명령 정의와 조회 가능한 기기 지원 값으로 입력을 확인했습니다."} 실제 기기 동작은 확인하지 않았습니다.</p>}
            {(change.comparison?.parts ?? [change]).map(part => <p key={formatPath(part.path)}><code>{formatPath(part.path)}</code></p>)}
            <p>{beforeLabel}</p><pre tabIndex={0}>{asJson(change.before)}</pre>
            <p>{afterLabel}</p><pre tabIndex={0}>{asJson(change.after)}</pre>
          </details>
          {description.nodePath ? <button type="button" className="editor-button editor-button--text editor-button--compact" onClick={() => {
            const element = document.getElementById(idPrefix + nodeId(description.nodePath!));
            for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
              if (parent instanceof HTMLDetailsElement) parent.open = true;
            }
            element?.focus({ preventScroll: true }); element?.scrollIntoView({ block: "center" });
          }}>해당 항목 보기</button> : null}
          {onRevert && <button type="button" className="editor-button editor-button--text editor-button--compact"
            aria-label={`${description.title} 되돌리기`} onClick={() => onRevert(change)}>
            <RotateCcw size={14} aria-hidden="true" /> 되돌리기
          </button>}
        </li>
      );})}
    </ul>
  );
}
