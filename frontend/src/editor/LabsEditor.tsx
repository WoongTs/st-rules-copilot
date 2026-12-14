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

function LabWorkspace(options: WorkspaceOptions) {
  const { locationId: routeLocation, ruleId } = useParams();
  const [params] = useSearchParams();
  const { state } = useLocation();
  const locationId = routeLocation ?? (options.demo ? demoStart.locationId : params.get('locationId') ?? editorMemory.locationId);
  // A direct link must work without listing every rule in the location.
  const withLibrary = !ruleId || state?.fromRuleList === true;
  return <LocationWorkspace key={locationId} {...options} locationId={locationId} ruleId={ruleId} withLibrary={withLibrary}/>;
}

type LocationProps = WorkspaceOptions & { locationId: string; ruleId?: string; withLibrary: boolean };

function LocationWorkspace({ locationId, ruleId, withLibrary, onConnectionError, demo }: LocationProps) {
  const reader = demo ? demoReader : webRuleReader;
  const memory = demo ? demoMemory : editorMemory;
  const navigate = useNavigate();
  const library = useRef<HTMLElement>(null);
  const [query, setQuery] = useState(() => memory.locationId === locationId ? memory.query : '');
  const [listRefresh, setListRefresh] = useState(0);
  const [deviceRefresh, setDeviceRefresh] = useState(0);
  const locations = useRead(reader.locations, 0, onConnectionError);
  const places = locations.state === 'ready' ? locations.data : [];
  const place = places.find(item => item.locationId === locationId);
  const loadRules = useCallback(() => reader.rules(locationId), [reader, locationId]);
  const loadDevices = useCallback(() => reader.devices(locationId), [reader, locationId]);
  const rules = useRead(withLibrary && place ? loadRules : null, listRefresh, onConnectionError);
  const devices = useRead(ruleId || place ? loadDevices : null, deviceRefresh, onConnectionError);
  const listed = devices.state === 'ready' ? devices.data : emptyDevices;

  useEffect(() => {
    if (!withLibrary) return;
    if (memory.locationId !== locationId || memory.query !== query) {
      memory.scroll = 0;
      memory.listScroll = 0;
    }
    memory.locationId = locationId;
    memory.query = query;
  }, [memory, locationId, query, withLibrary]);

  useEffect(() => {
    if (ruleId) window.scrollTo(0, 0);
  }, [ruleId]);

  useEffect(() => {
    if (rules.state !== 'ready' || !library.current) return;
    library.current.scrollTop = memory.listScroll;
    if (!ruleId) window.scrollTo(0, memory.scroll);
  }, [rules.state, memory, ruleId]);

  function chooseRule(id: string) {
    if (id === ruleId) return;
    memory.scroll = window.scrollY;
    memory.listScroll = library.current?.scrollTop ?? 0;
    navigate(ruleEditorPath(locationId, id) + (demo ? '?demo=1' : ''), { state: { fromRuleList: true } });
  }

  function refreshList() {
    memory.listScroll = library.current?.scrollTop ?? 0;
    setListRefresh(n => n + 1);
  }

  const items = rules.state === 'ready'
    ? rules.data.filter(r => r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()) || r.id.includes(query)) : [];
  const listPath = (id: string) => demo ? '/labs/rules?demo=1' : '/labs/rules?' + new URLSearchParams({ locationId: id });
  const control = withLibrary && <div className={ruleId ? 'editor-location-control editor-location-control--detail' : 'editor-location-control'}>
    <label className="command-visually-hidden" htmlFor="editor-location">장소</label>
    <select id="editor-location" value={place ? locationId : ''} onChange={e => navigate(listPath(e.target.value))}>
      <option value="" disabled={demo}>장소를 선택하세요</option>
      {places.map(l => <option value={l.locationId} key={l.locationId}>{l.name}</option>)}
    </select>
  </div>;
  const layout = ruleId ? 'editor-layout--detail' : place ? 'editor-layout--list' : '';
  return <DeviceIconsProvider devices={listed}><EditorShell labs demo={demo} locationControl={control}>
    {!demo && withLibrary && <p className="editor-muted editor-small editor-library-notice">실험실 · 변경 검토 후 적용하면 실제 룰에 저장됩니다.</p>}
    <div className={withLibrary ? 'editor-layout ' + layout : undefined}>
      {withLibrary && <aside ref={library} className="editor-library" aria-label="내 룰">
        <div className="editor-library-body">
          <div className="editor-library-controls">
            <div className="editor-library-heading">
              <h2>내 룰</h2>
              <button className="editor-icon-button" aria-label="Rule 목록 새로고침" onClick={refreshList}><RefreshCw size={17}/></button>
            </div>
            <label className="editor-search"><Search size={16}/>
              <input aria-label="Rule 이름 또는 ID 검색" placeholder="룰 검색" value={query} onChange={e => setQuery(e.target.value)}/>
            </label>
          </div>
          {locations.state === 'error' && <p role="alert">{locations.message}</p>}
          <RuleList demo={demo} rules={items} result={rules} selectedId={ruleId ?? ''} onSelect={chooseRule}/>
        </div>
      </aside>}
      <section className="editor-workspace" aria-label="Rule 작업 공간">
        {ruleId ? <>
          <Link className="editor-button editor-button--text editor-back-to-list" to={listPath(locationId)}>
            <ArrowLeft size={18}/>룰 목록
          </Link>
          <SingleRule key={ruleId} locationId={locationId} ruleId={ruleId} demo={demo} onConnectionError={onConnectionError}
            listed={listed} deviceError={devices.state === 'error'} locationName={place?.name}
            onRefreshDevices={() => setDeviceRefresh(n => n + 1)} onSaved={refreshList}/>
        </> : <EmptyState icon={<ArrowLeft/>} title={place ? '열어 볼 Rule을 선택하세요' : '장소를 선택하세요'}/>}
      </section>
    </div>
  </EditorShell></DeviceIconsProvider>;
}

type SingleRuleProps = WorkspaceOptions & {
  locationId: string;
  ruleId: string;
  listed: typeof emptyDevices;
  deviceError: boolean;
  locationName?: string;
  onRefreshDevices: () => void;
  onSaved: () => void;
};

function SingleRule({locationId,ruleId,onConnectionError,demo,listed,deviceError,locationName,onRefreshDevices,onSaved}:SingleRuleProps){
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
  const context=useMemo(()=>createContextPool(reader.context),[reader,locationId,refresh]);
  const changes=useMemo(()=>original&&draft?diffRule(original,draft):[],[original,draft]);
  const dirty=changes.length>0||!!edit?.dirty;
  useEffect(()=>{if(detail.state==='ready'&&!original){setOriginal(detail.data);setDraft(detail.data);}},[detail,original]);
  useEffect(()=>{if(!demo&&original&&draft)memory.draft={target,original,draft,edit};},[target,original,draft,edit]);
  useEffect(()=>{document.getElementById('editor-rule-title')?.focus({preventScroll:true});},[original]);
  const conflict=detail.state==='ready'&&original&&sourceSignature(original)!==sourceSignature(detail.data);
  const blocker=useBlocker(({nextLocation})=>dirty && nextLocation.pathname!=='/connect');
  useEffect(()=>{if(blocker.state==='blocked'){
    if(window.confirm('미적용 변경을 버리고 이동할까요? 취소하면 계속 편집합니다.')){delete memory.draft;blocker.proceed();}else blocker.reset();
  }},[blocker]);
  useEffect(()=>{if(!dirty)return;const before=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[dirty]);
  function refreshOriginal() {
    delete memory.draft;
    setOriginal(null);
    setDraft(null);
    setEdit(null);
    setRefresh(n => n + 1);
    onRefreshDevices();
  }
  function reload() {
    if (!dirty || window.confirm('변경을 버리고 최신 룰을 불러올까요?')) refreshOriginal();
  }
  const projection = useMemo(() => draft ? projectRule(draft, { deviceNames: deviceNamesFor(listed) }) : null, [draft, listed]);
  if (detail.state === 'error') return <EmptyState icon={<RefreshCw/>} title="Rule을 열지 못했습니다" message={detail.message} error>
    <button onClick={() => setRefresh(n => n + 1)}>다시 조회</button>
  </EmptyState>;
  if (detail.state !== 'ready' || !original || !draft || !projection) {
    return <EmptyState icon={<RefreshCw/>} title="Rule 원본 불러오는 중" busy/>;
  }
  return <>
    {conflict && <div className="editor-inline-alert" role="alert">
      실제 룰이 변경되었습니다. 초안을 보존했으며 적용을 중단했습니다.
      <details><summary>최신 원본 JSON</summary><pre>{JSON.stringify(detail.data,null,2)}</pre></details>
      <button onClick={reload}>변경 버리고 최신 룰 열기</button>
    </div>}
    <RuleDetail demo={demo} key={target} rule={{ id:ruleId, locationId, name:String(original.name ?? 'Rule') }}
      original={original} draft={draft} projection={projection} changes={changes} edit={edit}
      onEditChange={setEdit} onDraftChange={next => { setDraft(next); setEdit(null); }} onRefresh={reload}
      onReset={() => { setDraft(structuredClone(original)); setEdit(null); }} deviceError={deviceError}
      commandData={{ locationId, modes:reader.modes, devices:listed, load:context, display:context, onConnectionError }}
      locationName={locationName} allowApply={!demo} applyBlocked={!!conflict}
      onSaved={demo ? undefined : () => { refreshOriginal(); onSaved(); }}/>
  </>;
}
