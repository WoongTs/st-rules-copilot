import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, PlugZap, RefreshCw, Search } from 'lucide-react';
import { EditorShell, EmptyState, RuleList, useRead } from './RuleEditorApp';
import { RuleDetail, type DraftEdit } from './RuleDetail';
import { DeviceIconsProvider } from './web-device-icons';
import { editorGet, webRuleReader, webReviewTransport } from './web-transport';
import { demoReader, demoStart } from './demo';
import { isConnectionError } from './api';
import { ReviewTransportProvider } from './editor-services';
import { createContextPool } from './command-context';
import { deviceNamesFor } from './display-model';
import { diffRule, projectRule, type RuleJson } from './draft-model';
import { sourceSignature } from './apply-contract';
import { clearEditorMemory, editorMemory, ruleEditorPath } from './navigation';
import './editor.css';

type Session={scope:string;connected:boolean;credential:string|null;expiresAt?:string};
const emptyDevices:Awaited<ReturnType<typeof webRuleReader.devices>>=[];
const demoMemory: typeof editorMemory = { locationId: demoStart.locationId, query: '', scroll: 0, listScroll: 0 };

export default function LabsEditor(){
  const [params] = useSearchParams();
  if (params.get('demo') === '1') return <LabWorkspace demo/>;
  return <ConnectedEditor/>;
}

function ConnectedEditor(){
  // undefined: checking or unavailable; null: a connection is required.
  const [session,setSession]=useState<Session|null>();
  const [error,setError]=useState('');
  const location=useLocation();
  const check=useCallback(async()=>{
    try{
      const next=await editorGet<Session>('session');
      if(editorMemory.scope && editorMemory.scope!==next.scope)clearEditorMemory();
      editorMemory.scope=next.scope;setSession(next);setError('');
    }catch(cause){
      if(isConnectionError(cause)){setSession(null);setError('');}
      else{setSession(undefined);setError('잠시 후 다시 확인해 주세요. 문제가 계속되면 네트워크 연결을 확인해 주세요.');}
    }
  },[]);
  useEffect(()=>{void check();const focus=()=>void check();window.addEventListener('focus',focus);return()=>window.removeEventListener('focus',focus);},[check]);
  useEffect(()=>{
    if(!session?.expiresAt)return;
    const timer=setTimeout(()=>setSession(s=>s?{...s,connected:false}:s),Math.max(0,Date.parse(session.expiresAt)-Date.now()));
    return()=>clearTimeout(timer);
  },[session?.expiresAt]);
  const expired=useCallback(()=>setSession(s=>s?{...s,connected:false}:s),[]);
  const needsConnection=session!==undefined&&!session?.connected;
  if(!session?.connected)return <EditorShell labs><EmptyState icon={needsConnection?<PlugZap size={24}/>:<RefreshCw size={24}/>} title={needsConnection?'SmartThings를 연결해 주세요':error?'연결 상태 확인 실패':'연결 확인 중'} message={needsConnection?'PAT를 연결하면 내 룰을 불러와 편집할 수 있습니다.'+(editorMemory.draft?' 편집 중인 변경은 이 탭에 유지됩니다. 연결한 뒤 돌아오세요.':''):error||undefined} error={!!error} busy={!needsConnection&&!error}>
    {needsConnection&&<Link className="editor-button editor-button--primary" to="/connect" onClick={()=>{editorMemory.pending=location.pathname+location.search;}}>SmartThings 연결</Link>}
    {(needsConnection||error)&&<Link className="editor-button editor-button--text" to="/labs/rules?demo=1">체험 모드</Link>}
    {(needsConnection||error)&&<button className="editor-button" onClick={()=>void check()}>다시 확인</button>}
  </EmptyState></EditorShell>;
  return <ReviewTransportProvider transport={webReviewTransport}><LabWorkspace key={session.scope+session.credential} onConnectionError={expired}/></ReviewTransportProvider>;
}

type WorkspaceOptions = { demo?: boolean; onConnectionError?: () => void };

function LabWorkspace(options: WorkspaceOptions){
  const {locationId,ruleId}=useParams();
  return locationId&&ruleId ? <SingleRule key={locationId+':'+ruleId} locationId={locationId} ruleId={ruleId} {...options}/> : <LabList {...options}/>;
}

function LabList({onConnectionError,demo}:WorkspaceOptions){
  const reader = demo ? demoReader : webRuleReader;
  const memory = demo ? demoMemory : editorMemory;
  const navigate=useNavigate(); const [params]=useSearchParams();
  const library=useRef<HTMLElement>(null);
  const [locationId,setLocationId]=useState(demo ? demoStart.locationId : params.get('locationId')||memory.locationId);
  const [query,setQuery]=useState(memory.query);
  const [refresh,setRefresh]=useState(0);
  const locations=useRead(reader.locations,0,onConnectionError);
  const valid=locations.state==='ready' && locations.data.some(l=>l.locationId===locationId);
  const loadRules=useCallback(()=>reader.rules(locationId),[reader,locationId]);
  const loadDevices=useCallback(()=>reader.devices(locationId),[reader,locationId]);
  const rules=useRead(valid?loadRules:null,refresh,onConnectionError);
  const devices=useRead(valid?loadDevices:null,0,onConnectionError);
  useEffect(()=>{memory.locationId=locationId;memory.query=query;},[locationId,query]);
  useEffect(()=>{if(rules.state==='ready'){window.scrollTo(0,memory.scroll);if(library.current)library.current.scrollTop=memory.listScroll;}},[rules.state]);
  const items=rules.state==='ready'?rules.data.filter(r=>r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())||r.id.includes(query)):[];
  const control=<div className="editor-location-control"><label className="command-visually-hidden" htmlFor="editor-location">장소</label><select id="editor-location" value={valid?locationId:''} onChange={e=>{setLocationId(e.target.value);setQuery('');memory.scroll=0;memory.listScroll=0;}}><option value="">장소를 선택하세요</option>{locations.state==='ready'&&locations.data.map(l=><option value={l.locationId} key={l.locationId}>{l.name}</option>)}</select></div>;
  return <DeviceIconsProvider devices={devices.state==='ready'?devices.data:emptyDevices}><EditorShell labs demo={demo} locationControl={control}>
    {!demo&&<p className="editor-muted editor-small">실험실 · 변경 검토 후 적용하면 실제 룰에 저장됩니다.</p>}
    <div className={valid ? "editor-layout editor-layout--list" : "editor-layout"}><aside ref={library} className="editor-library"><div className="editor-library-body">
      <div className="editor-library-controls"><div className="editor-library-heading"><h2>내 룰</h2><button className="editor-icon-button" aria-label="Rule 목록 새로고침" onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={17}/></button></div>
      <label className="editor-search"><Search size={16}/><input aria-label="Rule 이름 또는 ID 검색" placeholder="룰 검색" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
      {locations.state==='error'&&<p role="alert">{locations.message}</p>}
      <RuleList demo={demo} rules={items} result={rules} selectedId="" onSelect={id=>{memory.scroll=window.scrollY;memory.listScroll=library.current?.scrollTop??0;navigate(ruleEditorPath(locationId,id)+(demo?'?demo=1':''));}}/>
    </div></aside><section className="editor-workspace"><EmptyState icon={<ArrowLeft/>} title={valid?'열어 볼 Rule을 선택하세요':'장소를 선택하세요'}/></section></div>
  </EditorShell></DeviceIconsProvider>;
}

function SingleRule({locationId,ruleId,onConnectionError,demo}:WorkspaceOptions & {locationId:string;ruleId:string}){
  const reader = demo ? demoReader : webRuleReader;
  const memory = demo ? demoMemory : editorMemory;
  const target=locationId+':'+ruleId;
  const saved=memory.draft?.target===target?memory.draft:undefined;
  const [original,setOriginal]=useState<RuleJson|null>(saved?.original??null);
  const [draft,setDraft]=useState<RuleJson|null>(saved?.draft??null);
  const [edit,setEdit]=useState<DraftEdit|null>(saved?.edit??null);
  const [refresh,setRefresh]=useState(0);
  const load=useCallback((signal:AbortSignal)=>reader.detail(locationId,ruleId,signal),[reader,locationId,ruleId]);
  const detail=useRead(load,refresh,onConnectionError);
  const loadDevices=useCallback(()=>reader.devices(locationId),[reader,locationId]);
  const devices=useRead(loadDevices,refresh,onConnectionError);
  const locations=useRead(reader.locations,0,onConnectionError);
  const listed=devices.state==='ready'?devices.data:emptyDevices;
  const context=useMemo(()=>createContextPool(reader.context),[reader,locationId,refresh]);
  const changes=useMemo(()=>original&&draft?diffRule(original,draft):[],[original,draft]);
  const dirty=changes.length>0||!!edit?.dirty;
  useEffect(()=>{if(detail.state==='ready'&&!original){setOriginal(detail.data);setDraft(detail.data);}},[detail,original]);
  useEffect(()=>{if(!demo&&original&&draft)memory.draft={target,original,draft,edit};},[target,original,draft,edit]);
  useEffect(()=>{document.getElementById('editor-rule-title')?.focus();},[original]);
  const conflict=detail.state==='ready'&&original&&sourceSignature(original)!==sourceSignature(detail.data);
  const blocker=useBlocker(({nextLocation})=>dirty && nextLocation.pathname!=='/connect');
  useEffect(()=>{if(blocker.state==='blocked'){
    if(window.confirm('미적용 변경을 버리고 이동할까요? 취소하면 계속 편집합니다.')){delete memory.draft;blocker.proceed();}else blocker.reset();
  }},[blocker]);
  useEffect(()=>{if(!dirty)return;const before=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);
  function reload(){if(dirty&&!window.confirm('변경을 버리고 최신 룰을 불러올까요?'))return;delete memory.draft;setOriginal(null);setDraft(null);setEdit(null);setRefresh(n=>n+1);}
  const projection=useMemo(()=>draft?projectRule(draft,{deviceNames:deviceNamesFor(listed)}):null,[draft,listed]);
  return <DeviceIconsProvider devices={listed}><EditorShell labs demo={demo}>
    <Link className="editor-button editor-button--text" to={demo?'/labs/rules?demo=1':'/labs/rules?'+new URLSearchParams({locationId})}><ArrowLeft size={18}/>룰 목록</Link>
    {!demo&&<span className="editor-muted editor-small">실험실</span>}
    <section className="editor-workspace" aria-label="Rule 작업 공간">
    {detail.state==='error'?<EmptyState icon={<RefreshCw/>} title="Rule을 열지 못했습니다" message={detail.message} error><button onClick={()=>setRefresh(n=>n+1)}>다시 조회</button></EmptyState>:
      detail.state!=='ready'||!original||!draft||!projection?<EmptyState icon={<RefreshCw/>} title="Rule 원본 불러오는 중" busy/>:<>
      {conflict&&<div className="editor-inline-alert" role="alert">실제 룰이 변경되었습니다. 초안을 보존했으며 적용을 중단했습니다.<details><summary>최신 원본 JSON</summary><pre>{JSON.stringify(detail.data,null,2)}</pre></details><button onClick={reload}>변경 버리고 최신 룰 열기</button></div>}
      <RuleDetail demo={demo} key={target} rule={{id:ruleId,locationId,name:String(original.name??'Rule')}} original={original} draft={draft} projection={projection} changes={changes} edit={edit} onEditChange={setEdit} onDraftChange={next=>{setDraft(next);setEdit(null);}} onRefresh={reload} onReset={()=>{setDraft(structuredClone(original));setEdit(null);}} deviceError={devices.state==='error'} commandData={{locationId,modes:reader.modes,devices:listed,load:context,display:context,onConnectionError}} locationName={locations.state==='ready'?locations.data.find(l=>l.locationId===locationId)?.name:undefined} allowApply={!demo} applyBlocked={!!conflict} onSaved={demo ? undefined : ()=>{delete memory.draft;setOriginal(null);setDraft(null);setEdit(null);setRefresh(n=>n+1);}}/>
      </>}
    </section>
  </EditorShell></DeviceIconsProvider>;
}
