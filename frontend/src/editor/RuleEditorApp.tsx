import { ReviewTransportProvider } from "./editor-services";
import { webReviewTransport } from "./web-transport";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowRight, ChevronRight, ListFilter, MapPin, PlugZap,
  RefreshCw, Search
} from "lucide-react";
import { Link, useBlocker, useSearchParams } from "react-router-dom";
import { getSessionStatus, messageFromError } from "../api/client";
import { isConnectionError, smartThingsReader, type ListedRule, type RuleReader } from "./api";
import { demoReader, demoStart } from "./demo";
import { DemoRuleInfo } from "./DemoRuleInfo";
import { DeviceIcon } from "./ui";
import { DeviceIconsProvider } from "./web-device-icons";
import { SemanticIcon } from "./SemanticIcon";
import { createContextPool } from "./command-context";
import { deviceNamesFor } from "./display-model";
import { RuleDetail, RuleStatus, type DraftEdit } from "./RuleDetail";
import { diffRule, projectRule, resetDraft, type RuleJson } from "./draft-model";
import type { DeviceSummary } from "../types";

const emptyDevices: DeviceSummary[] = [];

type Access =
  | { state: "checking" }
  | { state: "ready"; expiresAt?: string; warning?: string }
  | { state: "missing"; message: string }
  | { state: "error"; message: string };

type ReadResult<T> =
  | { state: "idle" | "loading" }
  | { state: "ready"; data: T }
  | { state: "error"; message: string };

type Read<T> = (signal: AbortSignal) => Promise<T>;
type Snapshot = { source: RuleJson; draft: RuleJson };

const LEAVE_DRAFT_MESSAGE = "계속하면 이 탭에 있는 Rule 초안과 편집 중인 입력이 지워집니다. 계속할까요?";
const MISSING_CONNECTION = "연결 화면에서 SmartThings PAT를 등록하면 실제 장소와 Rule을 조회할 수 있습니다.";
const EXPIRED_CONNECTION = "SmartThings 연결이 만료되었거나 해제되었습니다. 연결 화면에서 인증을 확인하세요.";

export default function RuleEditorApp() {
  const [params] = useSearchParams();
  if (params.get("demo") === "1") return <Workspace reader={demoReader} demo />;
  return <ReviewTransportProvider transport={webReviewTransport}><LiveEditor /></ReviewTransportProvider>;
}

function LiveEditor() {
  const [access, setAccess] = useState<Access>({ state: "checking" });
  const requestVersion = useRef(0);
  const inFlight = useRef<ReturnType<typeof getSessionStatus> | null>(null);
  const hadConnection = useRef(false);

  const expireAccess = useCallback(() => {
    requestVersion.current += 1;
    inFlight.current = null;
    setAccess({ state: "missing", message: EXPIRED_CONNECTION });
  }, []);

  const checkAccess = useCallback(async () => {
    const version = ++requestVersion.current;
    const pending = inFlight.current ?? getSessionStatus();
    inFlight.current = pending;
    try {
      const status = await pending;
      if (version !== requestVersion.current) return;
      if (status.connected && (!status.expiresAt || Date.parse(status.expiresAt) > Date.now())) {
        hadConnection.current = true;
        setAccess({ state: "ready", expiresAt: status.expiresAt });
      } else {
        setAccess({
          state: "missing",
          message: hadConnection.current ? EXPIRED_CONNECTION : MISSING_CONNECTION
        });
      }
    } catch (error) {
      if (version !== requestVersion.current) return;
      if (isConnectionError(error)) {
        setAccess({ state: "missing", message: EXPIRED_CONNECTION });
      } else {
        const message = messageFromError(error);
        setAccess((previous) => previous.state === "ready"
          ? { ...previous, warning: message }
          : { state: "error", message });
      }
    } finally {
      if (inFlight.current === pending) inFlight.current = null;
    }
  }, []);

  useEffect(() => {
    void checkAccess();
    const onFocus = () => {
      if (document.visibilityState === "visible") void checkAccess();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void checkAccess();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [checkAccess]);

  const expiresAt = access.state === "ready" ? access.expiresAt : undefined;
  useEffect(() => {
    if (!expiresAt) return;
    const remaining = Date.parse(expiresAt) - Date.now();
    const timer = window.setTimeout(expireAccess, Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [expiresAt, expireAccess]);

  if (access.state === "ready") return (
    <Workspace key={expiresAt ?? "connected"} reader={smartThingsReader}
      expiresAt={expiresAt} onConnectionError={expireAccess}
      notice={access.warning ? (
            <div className="editor-access-warning" role="status">
              <span>연결 상태를 다시 확인하지 못했습니다. {access.warning}</span>
              <button className="editor-button editor-button--text" type="button"
                onClick={() => void checkAccess()}>연결 다시 확인</button>
            </div>
          ) : null} />
  );
  return (
    <EditorShell>
        <div className="editor-access">
          {access.state === "checking" ? (
            <EmptyState icon={<RefreshCw className="editor-spin" size={23} />} title="연결 확인 중" busy />
          ) : access.state === "missing" ? (
            <EmptyState icon={<PlugZap size={25} />} title="SmartThings 연결이 필요합니다" message={access.message}>
              <Link className="editor-button editor-button--primary" to="/connect">SmartThings 연결 <ArrowRight size={16} /></Link>
              <Link className="editor-button editor-button--text" to="/?demo=1">체험 모드</Link>
            </EmptyState>
          ) : (
            <EmptyState icon={<PlugZap size={25} />} title="연결 상태를 확인하지 못했습니다" message={access.message} error>
              <button className="editor-button editor-button--primary" type="button" onClick={() => {
                setAccess({ state: "checking" });
                void checkAccess();
              }}>다시 확인</button>
              <Link className="editor-button editor-button--text" to="/?demo=1">체험 모드</Link>
            </EmptyState>
          )}
        </div>
    </EditorShell>
  );
}

export function EditorShell({ demo = false, labs = false, children, locationControl }: { demo?: boolean; labs?: boolean; children: ReactNode; locationControl?: ReactNode }) {
  return (
    <div className="rule-editor">
      <header className="editor-masthead">
        <div className="editor-masthead-inner">
          <div className="editor-brand">
            <div>
              <span className="editor-brand-name">Rules Copilot</span>
              <span className="editor-brand-caption" data-demo={demo}>{demo ? "체험 모드" : labs ? "실험실 · 변경 검토 후 적용" : "로컬 편집기 · 변경 검토 후 적용"}</span>
            </div>
          </div>
          {locationControl}
          <nav aria-label="편집기 메뉴">
            <Link className="editor-button editor-button--outline" to={demo ? (labs ? "/labs/rules" : "/") : "/connect"}
              aria-label={demo ? "내 룰 열기" : "SmartThings 연결"}>
              {demo ? <ArrowRight size={16} aria-hidden="true" /> : <PlugZap size={16} aria-hidden="true" />}
              <span className="editor-nav-label">{demo ? "내 룰 열기" : "SmartThings 연결"}</span>
            </Link>
          </nav>
        </div>
      </header>
      <main className="editor-frame">
        <section className="editor-intro" aria-labelledby="editor-title">
          <div>
            <h1 id="editor-title">Rule 편집기</h1>
            <p>Rule의 실행 흐름을 살펴보고 초안을 편집한 뒤 변경을 검토하세요.</p>
          </div>
        </section>
        {children}
      </main>
    </div>
  );
}

function Workspace({ reader, demo = false, expiresAt, onConnectionError, notice }: {
  reader: RuleReader;
  demo?: boolean;
  expiresAt?: string;
  onConnectionError?: () => void;
  notice?: ReactNode;
}) {
  const [locationId, setLocationId] = useState(demo ? demoStart.locationId : "");
  const [ruleId, setRuleId] = useState(demo ? demoStart.ruleId : "");
  const [query, setQuery] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(!demo);
  const focusAfterLoad = useRef<string | null>(null);
  const [locationRefresh, setLocationRefresh] = useState(0);
  const [listRefresh, setListRefresh] = useState(0);
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [savedRefresh, setSavedRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [edit, setEdit] = useState<DraftEdit | null>(null);

  const locations = useRead(reader.locations, locationRefresh, onConnectionError);
  const location = locations.state === "ready"
    ? locations.data.find((item) => item.locationId === locationId)
    : undefined;
  const activeLocationId = location?.locationId ?? "";
  const contextPool = useMemo(() => createContextPool(reader.context), [reader, activeLocationId, listRefresh, detailRefresh]);
  const loadRules = useCallback(() => reader.rules(activeLocationId), [reader, activeLocationId]);
  const loadDevices = useCallback(() => reader.devices(activeLocationId), [reader, activeLocationId]);
  const rules = useRead(activeLocationId ? loadRules : null, listRefresh + savedRefresh, onConnectionError);
  const devices = useRead(activeLocationId ? loadDevices : null, listRefresh, onConnectionError);
  const listedDevices = devices.state === "ready" ? devices.data : emptyDevices;
  const activeRule = rules.state === "ready" ? rules.data.find((rule) => rule.id === ruleId) : undefined;
  const activeRuleId = activeRule?.id ?? "";
  const loadDetail = useCallback(
    (signal: AbortSignal) => reader.detail(activeLocationId, activeRuleId, signal),
    [reader, activeLocationId, activeRuleId]
  );
  const detail = useRead(activeRuleId ? loadDetail : null, detailRefresh, onConnectionError);
  const original = detail.state === "ready" ? detail.data : null;
  const draft = snapshot && snapshot.source === original ? snapshot.draft : original;
  const changes = useMemo(() => original && draft ? diffRule(original, draft) : [], [original, draft]);
  const deviceNames = useMemo(() => devices.state === "ready" ? deviceNamesFor(devices.data) : undefined, [devices]);
  const projection = useMemo(() => draft ? projectRule(draft, { deviceNames }) : null, [draft, deviceNames]);
  const dirty = changes.length > 0 || edit?.dirty === true;
  useKeepDraft(dirty);

  useEffect(() => {
    if (!original || focusAfterLoad.current !== activeRuleId) return;
    focusAfterLoad.current = null;
    const heading = document.getElementById("editor-rule-title");
    heading?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 700px)").matches) heading?.scrollIntoView({ block: "start" });
  }, [activeRuleId, original]);

  function clearDraft() {
    setSnapshot(null);
    setEdit(null);
  }

  function chooseLocation(id: string) {
    if (id === locationId || !canLeaveDraft(dirty)) return;
    clearDraft();
    setRuleId("");
    setQuery("");
    setLocationId(id);
  }

  function chooseRule(id: string) {
    if (id === ruleId) {
      setLibraryOpen(false);
      const heading = document.getElementById("editor-rule-title");
      heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: "start" });
      return;
    }
    if (!canLeaveDraft(dirty)) return;
    clearDraft();
    setLibraryOpen(false);
    focusAfterLoad.current = id;
    setRuleId(id);
  }

  function refreshList() {
    if (!canLeaveDraft(dirty)) return;
    clearDraft();
    setRuleId("");
    setLibraryOpen(true);
    setListRefresh((revision) => revision + 1);
  }

  function refreshDetail() {
    if (!canLeaveDraft(dirty)) return;
    clearDraft();
    setDetailRefresh((revision) => revision + 1);
  }

  function handleDraft(next: RuleJson) {
    if (!original) return;
    setSnapshot({ source: original, draft: next });
    setEdit(null);
  }

  const normalizedQuery = query.trim().toLocaleLowerCase("ko-KR");
  const visibleRules = rules.state === "ready" ? rules.data.filter((rule) =>
    rule.name.toLocaleLowerCase("ko-KR").includes(normalizedQuery)
    || rule.id.toLowerCase().includes(normalizedQuery)
  ) : [];

  const locationControl = <div className="editor-location-control">
    <label className="command-visually-hidden" htmlFor="editor-location">장소</label>
    <select id="editor-location" value={locationId} disabled={locations.state !== "ready" || !locations.data.length}
      onChange={(event) => chooseLocation(event.target.value)}>
      <option value="">{locations.state === "loading" ? "장소 불러오는 중…" : "장소를 선택하세요"}</option>
      {locations.state === "ready" ? locations.data.map((item) => <option key={item.locationId} value={item.locationId}>
        {item.name}{locations.data.some(other => other.name === item.name && other.locationId !== item.locationId) ? ` · ${item.locationId.slice(-8)}` : ""}
      </option>) : null}
    </select>
  </div>;
  return (
    <DeviceIconsProvider devices={listedDevices}>
    <EditorShell demo={demo} locationControl={locationControl}>
    {notice}
    <div className="editor-layout">
      <aside className={`editor-library${libraryOpen ? "" : " editor-library--collapsed"}`} aria-labelledby="rule-library-title">
        <button type="button" className="editor-mobile-library" aria-expanded={libraryOpen} aria-controls="editor-library-body"
          onClick={() => setLibraryOpen(open => !open)}>
          <ListFilter size={17} aria-hidden="true" /><span>{libraryOpen ? "목록 접기" : "룰 목록"}<small>{location?.name ?? "장소를 선택하세요"}</small></span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
        <div id="editor-library-body" className="editor-library-body">
        <div className="editor-library-controls">
          <div className="editor-library-heading">
            <h2 id="rule-library-title">내 룰</h2>
            <button
              className="editor-icon-button"
              type="button"
              aria-label="Rule 목록 새로고침"
              title="Rule 목록 새로고침"
              disabled={!activeLocationId || rules.state === "loading"}
              onClick={refreshList}
            >
              <RefreshCw size={17} aria-hidden="true" />
            </button>
          </div>
          {locations.state === "error" ? (
            <div className="editor-inline-alert" role="alert">
              <span>{locations.message}</span>
              <button className="editor-button editor-button--text" type="button"
                onClick={() => setLocationRefresh((revision) => revision + 1)}>장소 다시 조회</button>
            </div>
          ) : locations.state === "ready" && !locations.data.length ? (
            <p className="editor-muted editor-small">조회할 수 있는 장소가 없습니다.</p>
          ) : null}
          <label className="editor-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="룰 검색" aria-label="Rule 이름 또는 ID 검색"
              value={query} disabled={rules.state !== "ready" || !rules.data.length}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
        </div>
        <div className="editor-list-label">
          <span>룰</span>
          {rules.state === "ready" ? <span aria-live="polite">{visibleRules.length}개</span> : null}
        </div>
        <RuleList demo={demo} rules={visibleRules} result={rules} selectedId={ruleId} onSelect={chooseRule} />
        {!demo && <div className="editor-library-foot">
          <span className="editor-link-dot" aria-hidden="true" />
          SmartThings 연결됨
          {expiresAt ? <span className="editor-expiry">만료 {formatExpiry(expiresAt)}</span> : null}
        </div>}
        </div>
      </aside>

      <section className="editor-workspace" aria-label="Rule 작업 공간">
        {!location ? (
          <EmptyState icon={<MapPin size={26} />} title="장소를 선택하세요"
            message="장소를 선택하면 해당 장소의 Rule 목록이 표시됩니다." />
        ) : !activeRule ? (
          <EmptyState icon={<SemanticIcon kind="automation" />} title="열어 볼 Rule을 선택하세요"
            message={`${location.name}의 룰에서 조건과 동작을 확인할 수 있습니다.`} />
        ) : detail.state === "loading" ? (
          <EmptyState icon={<RefreshCw size={24} className="editor-spin" />} title="Rule 원본 불러오는 중" busy />
        ) : detail.state === "error" ? (
          <EmptyState icon={<SemanticIcon kind="automation" />} title="Rule을 열지 못했습니다" message={detail.message} error>
            <button className="editor-button editor-button--outline" type="button" onClick={refreshDetail}>다시 조회</button>
          </EmptyState>
        ) : original && draft && projection ? (
          <RuleDetail
            key={activeRule.id}
            demo={demo}
            allowApply={!demo}
            onSaved={demo ? undefined : () => { clearDraft(); setSavedRefresh(n=>n+1); }}
            rule={activeRule}
            locationName={location?.name}
            commandData={{ locationId: activeLocationId, devices: listedDevices, modes: reader.modes,
              load: contextPool, display: contextPool, onConnectionError }}
            original={original}
            draft={draft}
            projection={projection}
            changes={changes}
            edit={edit}
            onEditChange={setEdit}
            onDraftChange={handleDraft}
            onRefresh={refreshDetail}
            onReset={() => {
              if (canLeaveDraft(dirty)) handleDraft(resetDraft(original));
            }}
            deviceError={devices.state === "error"}
          />
        ) : null}
      </section>
    </div>
    </EditorShell>
    </DeviceIconsProvider>
  );
}

export function RuleList({ demo, rules, result, selectedId, onSelect }: {
  demo?: boolean;
  rules: ListedRule[];
  result: ReadResult<ListedRule[]>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (result.state === "idle") return <p className="editor-list-empty">장소 선택 대기 중</p>;
  if (result.state === "loading") return <p className="editor-list-empty" role="status">Rule 목록 불러오는 중…</p>;
  if (result.state === "error") return <p className="editor-list-empty editor-error" role="alert">{result.message}</p>;
  if (!rules.length) return (
    <p className="editor-list-empty">{result.state === "ready" && result.data.length > 0
      ? "검색 결과가 없습니다."
      : "이 장소에 등록된 Rule이 없습니다."}</p>
  );
  return (
    <ul className="editor-rule-list">
      {rules.map((rule) => (
        <li key={rule.id} className={demo ? "editor-demo-row" : undefined}>
          <button type="button" aria-pressed={rule.id === selectedId} onClick={() => onSelect(rule.id)}>
            <DeviceIcon targets={rule.iconTarget ? [rule.iconTarget] : []} fallback="automation"/>
            <span className="editor-list-rule-text">
              <strong>{rule.name}</strong>
              <span><RuleStatus status={rule.status} />{rules.some(other => other.id !== rule.id && other.name === rule.name) &&
                <span className="editor-rule-short-id" title={rule.id}>{rule.id}</span>}</span>
            </span>
            {!demo && <ChevronRight size={16} aria-hidden="true" className="editor-list-chevron" />}
          </button>
          {demo && <DemoRuleInfo ruleId={rule.id} />}
        </li>
      ))}
    </ul>
  );
}

export function EmptyState({ icon, title, message, children, busy = false, error = false }: {
  icon: ReactNode;
  title: string;
  message?: string;
  children?: ReactNode;
  busy?: boolean;
  error?: boolean;
}) {
  return (
    <div className="editor-empty" role={error ? "alert" : busy ? "status" : undefined}>
      <div className="editor-empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      {message ? <p>{message}</p> : null}
      {children ? <div className="editor-empty-actions">{children}</div> : null}
    </div>
  );
}

export function useRead<T>(load: Read<T> | null, refresh: number, onConnectionError?: () => void): ReadResult<T> {
  const [settled, setSettled] = useState<{ load: Read<T>; refresh: number; result: ReadResult<T> } | null>(null);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    async function read(run: Read<T>) {
      let result: ReadResult<T>;
      try {
        result = { state: "ready", data: await run(controller.signal) };
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isConnectionError(error)) {
          onConnectionError?.();
        }
        result = { state: "error", message: messageFromError(error) };
      }
      if (!controller.signal.aborted) setSettled({ load: run, refresh, result });
    }
    void read(load);
    return () => controller.abort();
  }, [load, refresh, onConnectionError]);

  if (!load) return { state: "idle" };
  return settled?.load === load && settled.refresh === refresh ? settled.result : { state: "loading" };
}

function canLeaveDraft(dirty: boolean): boolean {
  return !dirty || window.confirm(LEAVE_DRAFT_MESSAGE);
}

function useKeepDraft(dirty: boolean) {
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (canLeaveDraft(true)) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);
}

function formatExpiry(value: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit"
  }).format(new Date(value));
}
