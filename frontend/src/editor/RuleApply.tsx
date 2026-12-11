import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, MapPin } from "lucide-react";
import { DeviceIcon, IconWell } from "./ui";
import { firstRuleIconTarget } from "../../../worker/src/device-appearance";
import type { ApplyReview } from "./apply-contract";
import { stableJson } from "./apply-contract";
import { diffRule, type RuleJson } from "./draft-model";

import { useReviewTransport } from "./editor-services";
const completed = (review: ApplyReview) => review.state === 'updated' || review.state === 'reconciled';

export function RuleApply({locationId,locationName,ruleId,original,draft,pendingInput,onSaved,summaries,blocked=false}: {
  locationId:string;ruleId:string;original:RuleJson;draft:RuleJson;pendingInput:boolean;onSaved:()=>void;
  locationName?:string;
  blocked?:boolean;
  summaries: {title:string;context?:string;before:string;after:string}[];
}) {
  const transport = useReviewTransport();
  const requestReview = transport.request;
  const [review,setReview] = useState<ApplyReview | null>(null);
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [preparedDraft,setPreparedDraft] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const storageKey = `rule-editor-apply:${locationId}:${ruleId}`;
  const changeCount = diffRule(original,draft).length;
  const changed = changeCount > 0;
  const currentDraft = stableJson(draft);
  const stale = !!preparedDraft && preparedDraft !== currentDraft;
  const iconTarget = firstRuleIconTarget(review?.before ?? original);
  const remember = (id?:string) => transport.remember(storageKey,id);

  useEffect(()=>{
    let cancelled=false;
    const id=transport.recall(storageKey);
    if(id) void requestReview('/'+encodeURIComponent(id)).then(r=>{if(!cancelled) setReview(r);}).catch(()=>{});
    return ()=>{cancelled=true;};
  },[storageKey]);
  useEffect(()=>{
    if(open && !dialog.current?.open) dialog.current?.showModal();
    if(!open && dialog.current?.open) dialog.current?.close();
  },[open]);

  async function prepare() {
    if(inFlight.current || pendingInput || blocked) return;
    inFlight.current=true;setBusy(true);setError('');setOpen(true);setReview(null);
    try {
      setReview(await requestReview('',{locationId,ruleId,base:original,draft}));
      setPreparedDraft(currentDraft);
    } catch(e) {setError(e instanceof Error?e.message:'변경안을 검토하지 못했습니다.');}
    finally {inFlight.current=false;setBusy(false);}
  }
  async function apply() {
    if(!review || review.state!=='prepared' || stale || !preparedDraft || inFlight.current || blocked) return;
    const selected=review;
    inFlight.current=true;setBusy(true);setError('');remember(selected.id);
    setReview({...selected,state:'applying',message:'실제 룰에 적용하고 있습니다. 창을 닫지 마세요.'});
    try {setReview(await requestReview('/'+encodeURIComponent(selected.id)+'/apply',{}));}
    catch(e) {setReview({...selected,state:'uncertain',message:'응답을 확인하지 못했습니다. 저장을 다시 보내지 말고 현재 상태를 확인하세요.'});setError(e instanceof Error?e.message:'결과 확인 실패');}
    finally {inFlight.current=false;setBusy(false);}
  }
  async function refreshResult() {
    if(!review || inFlight.current) return;
    inFlight.current=true;setBusy(true);setError('');
    try {setReview(await requestReview('/'+encodeURIComponent(review.id)));}
    catch(e) {setError(e instanceof Error?e.message:'결과 확인 실패');}
    finally {inFlight.current=false;setBusy(false);}
  }
  function close() {
    if(busy) return;
    setOpen(false);
    if(review && completed(review)) {remember();setReview(null);onSaved();}
    else if(!review || ['prepared','invalidated','rejected'].includes(review.state)) {remember();setReview(null);}
  }
  const outstanding = review && ['applying','uncertain','updated','reconciled'].includes(review.state);
  if(!changed && !outstanding && !pendingInput) return null;
  return <section className="editor-apply editor-action-tray" aria-label="실제 룰 적용">
    <span className="editor-apply-status" role="status">{pendingInput ? '입력 중인 값을 먼저 반영하세요' : outstanding ? '적용 결과를 확인하세요' : `변경 ${changeCount}개`}</span>
    {outstanding ? <button type="button" className="editor-button editor-button--primary" onClick={()=>setOpen(true)}>적용 결과 확인</button> :
      <button type="button" className="editor-button editor-button--primary" disabled={pendingInput || busy || blocked} onClick={()=>void prepare()}>변경 검토 후 적용</button>}
    <dialog ref={dialog} className="editor-apply-dialog" aria-labelledby="apply-heading" onCancel={e=>{e.preventDefault();close();}}>
      <header className="editor-review-heading">
        <button type="button" className="editor-icon-button" aria-label="편집기로 돌아가기" disabled={busy} onClick={close}><ArrowLeft size={22} aria-hidden="true" /></button>
        <h2 id="apply-heading">{review && completed(review)?'적용 결과':'변경 검토'}</h2>
      </header>
      <div className="editor-review-body">
        <div className="editor-review-rule"><DeviceIcon targets={iconTarget ? [iconTarget] : []} fallback="automation"/><strong>{String(review?.before.name ?? original.name)}</strong></div>
        <div className="editor-review-location"><IconWell><MapPin size={20} aria-hidden="true" /></IconWell><span>{locationName || '선택한 위치'}</span></div>
        {busy && <p role="status">{review?.state==='applying'?'저장 및 반영 확인 중…':'최신 정보 확인 중…'}</p>}
        {error && <p className="editor-validate" role="alert">{error}</p>}
        {review && <>
          {review.state !== 'prepared' && <p role="status">{review.message}</p>}
          {review.state==='prepared' && <>
            <ul className="editor-apply-diff">{summaries.map((change,i)=><li key={i}>
              <strong>{change.title}</strong>{change.context && <small>{change.context}</small>}
              <div className="editor-review-values"><span className="editor-review-before">{change.before}</span><ArrowRight size={24} aria-label="변경 후" /><span className="editor-review-after">{change.after}</span></div>
            </li>)}</ul>
            <p className="editor-review-notice">적용하면 실제 자동화가 변경됩니다.</p>
            {stale && <p role="alert">초안이 바뀌었습니다. 닫고 다시 검토하세요.</p>}
          </>}
          <details className="editor-disclosure"><summary>기존 룰 전체 JSON</summary><pre>{JSON.stringify(review.before,null,2)}</pre></details>
          <details className="editor-disclosure"><summary>저장할 전체 JSON</summary><pre>{JSON.stringify(review.ruleJson,null,2)}</pre></details>
          <details className="editor-disclosure editor-review-target-details"><summary>대상 식별 정보</summary><dl className="editor-apply-target"><dt>위치</dt><dd>{review.locationId}</dd><dt>Rule</dt><dd>{review.ruleId}</dd></dl></details>
          {review.result && <details className="editor-disclosure"><summary>요청·응답·같은 PAT 재조회 결과</summary><pre>{JSON.stringify(review.result,null,2)}</pre></details>}
          {review.currentRule && <details className="editor-disclosure"><summary>현재 룰 재조회 결과</summary><pre>{JSON.stringify(review.currentRule,null,2)}</pre></details>}
        </>}
      </div>
      <footer className="editor-apply-actions editor-action-tray">
        <button type="button" className="editor-button editor-button--outline" disabled={busy} onClick={close}>{review && completed(review)?'저장된 룰로 돌아가기':'돌아가기'}</button>
        {review?.state==='prepared' && <button type="button" className="editor-button editor-button--primary" disabled={busy || stale || !preparedDraft || blocked} onClick={()=>void apply()}>적용</button>}
        {review && ['applying','uncertain'].includes(review.state) && <button type="button" className="editor-button editor-button--outline" disabled={busy} onClick={()=>void refreshResult()}>현재 상태 다시 확인</button>}
      </footer>
    </dialog>
  </section>;
}
