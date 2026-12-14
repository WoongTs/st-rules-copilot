import { useEffect, useMemo, useState } from "react";
import { ConditionPanel, type PanelProps } from "./ConditionSettingsForm";
import type { CommandFormData } from "./CommandForm";
import { referencedModes, replaceMode, type Mode, type ModeSource } from "./location-mode";

export type ModeInput = { mode: string; direct: boolean };

export function LocationModeForm({ source, data, savedInput, onInput, ...panel }: PanelProps & {
  source: ModeSource; data: CommandFormData; savedInput?: ModeInput;
  onInput: (input: ModeInput, dirty: boolean) => void;
}) {
  const { draft, openedDraft } = panel;
  const locationId = source.locationId ?? data.locationId;
  const { modes: read, onLoadError } = data;
  const [modes, setModes] = useState<Mode[]>();
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  const input = savedInput ?? { mode: source.mode, direct: false };
  const changed = input.mode !== source.mode;
  const fallback = useMemo(() => referencedModes(openedDraft, data.locationId, locationId),
    [openedDraft, data.locationId, locationId]);
  useEffect(() => {
    if (!read) return;
    const controller = new AbortController();
    setFailure("");
    setModes(undefined);
    read(locationId, controller.signal).then(list => {
      if (!controller.signal.aborted) setModes(list);
    }).catch(e => {
      if (controller.signal.aborted) return;
      onLoadError?.(e);
      setFailure(e?.status === 403 ? "이 장소의 모드 목록을 볼 권한이 없습니다. PAT의 장소(Locations)와 모드(Modes) 읽기 권한을 확인하세요."
        : "장소 모드 목록을 불러오지 못했습니다.");
    });
    return () => controller.abort();
  }, [locationId, read, onLoadError, attempt]);
  const known = modes?.some(m => m.id === input.mode);
  const update = (next: ModeInput) => { onInput(next, next.mode !== source.mode); };
  return <ConditionPanel {...panel} title={source.action ? "장소 모드 변경" : "장소 모드 조건"} dirty={changed}
    build={() => replaceMode(draft, openedDraft, source.path, input.mode)}>
      <label className="editor-edit-field">장소 모드
        <select data-initial-focus={!input.direct || undefined} value={input.direct ? "" : input.mode}
          onChange={e => update({ mode: e.target.value, direct: !e.target.value })}>
          {modes?.map(m => <option key={m.id} value={m.id}>
            {modes.some(other => other.id !== m.id && other.name === m.name) ? m.name + " · " + m.id : m.name}
          </option>)}
          {fallback.filter(id => !modes?.some(m => m.id === id)).map(id =>
            <option key={id} value={id} disabled={!!modes && id !== source.mode}>{id} · 룰에 사용 중</option>)}
          <option value="">ID 직접 입력</option>
        </select>
      </label>
      {input.direct && <label className="editor-edit-field">모드 ID
        <input data-initial-focus value={input.mode} autoComplete="off" spellCheck={false}
          onChange={e => update({ mode: e.target.value, direct: true })}/>
      </label>}
      {read && !failure && !modes && <small role="status">장소 모드 확인 중…</small>}
      {failure && <><small role="status">{failure}</small>
        <button type="button" className="editor-button editor-button--text" onClick={() => setAttempt(n => n + 1)}>다시 조회</button></>}
      {!read && <small>이 룰에서 사용한 모드만 표시합니다. 웹에서 목록을 조회하려면 PAT의 장소와 모드 읽기 권한이 필요합니다.</small>}
      {modes && !modes.length && <small>조회된 장소 모드가 없습니다.</small>}
      {changed && !known && <small>이 장소에서 사용할 수 있는 모드 ID인지 확인되지 않았습니다.</small>}
  </ConditionPanel>;
}
