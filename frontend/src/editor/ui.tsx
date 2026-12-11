import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import type { DeviceSummary } from "../types";
import type { DeviceIconTarget } from "../../../worker/src/device-appearance";
import { resolveTargetsIcon, resolveIconUrl } from "./device-icons";
import { SemanticIcon, type SemanticIconKind } from "./SemanticIcon";

export type IconKind = SemanticIconKind;

/** A single icon surface for navigation, flow cards and review targets. */
export function IconWell({ kind = "device", children, className = "" }: {
  kind?: IconKind; children?: ReactNode; className?: string;
}) {
  return <span className={`editor-icon-well ${className}`} data-kind={kind} aria-hidden="true">
    {children ?? <SemanticIcon kind={kind} />}
  </span>;
}

const DeviceIcons = createContext<ReadonlyMap<string, DeviceSummary>>(new Map());

export function DeviceIconsProvider({ devices, children }: { devices: DeviceSummary[]; children: ReactNode }) {
  const byId = useMemo(() => new Map(devices.map(d => [d.deviceId, d])), [devices]);
  return <DeviceIcons.Provider value={byId}>{children}</DeviceIcons.Provider>;
}

export function DeviceIcon({ targets = [], fallback = "device" }: { targets?: readonly DeviceIconTarget[]; fallback?: "device" | "condition" | "automation" }) {
  const key = resolveTargetsIcon(useContext(DeviceIcons), targets);
  return key ? <RemoteDeviceIcon key={key} iconKey={key} fallback={fallback}/> : <IconWell kind={fallback}/>;
}

function RemoteDeviceIcon({ iconKey, fallback }: { iconKey: string; fallback: IconKind }) {
  const [failed, setFailed] = useState(false);
  const src = resolveIconUrl(iconKey);
  if (failed || !src) return <IconWell kind={fallback}/>;
  return <IconWell>
    <img src={src} crossOrigin="anonymous" referrerPolicy="no-referrer"
      width={40} height={40} alt="" decoding="async" loading="lazy" onError={() => setFailed(true)}/>
  </IconWell>;
}

/** Shared draft-only form actions; submission remains owned by each form. */
export function EditActions({ onCancel, disabled = false, compact = true, iconOnly = false, hideConfirm = false }: {
  onCancel: () => void; disabled?: boolean; compact?: boolean; iconOnly?: boolean; hideConfirm?: boolean;
}) {
  const compactClass = compact ? " editor-button--compact" : "";
  return <div className={iconOnly ? "command-editor-actions" : "editor-edit-buttons"}>
    {!hideConfirm && <button className={`editor-button editor-button--primary${compactClass}${iconOnly ? " editor-edit-confirm" : ""}`}
      type="submit" aria-label="초안에 반영" title="초안에 반영" disabled={disabled}>
      {iconOnly ? <Check size={20} aria-hidden="true" /> : "초안에 반영"}
    </button>}
    <button className={`editor-button editor-button--text${compactClass}${iconOnly ? " editor-edit-cancel" : ""}`}
      type="button" onClick={onCancel} aria-label="편집 취소" title="편집 취소">
      {iconOnly ? <X size={20} aria-hidden="true" /> : "취소"}
    </button>
  </div>;
}
