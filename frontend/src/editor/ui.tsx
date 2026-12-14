import { createContext, useContext, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import type { DeviceIconTarget } from "../../../worker/src/device-appearance";
import { SemanticIcon, type SemanticIconKind } from "./SemanticIcon";

export type IconKind = SemanticIconKind;

export function ApiLabel({ label, term }: {
  label: string; term: "device" | "component" | "capability" | "attribute" | "if" | "then" | "else";
}) {
  return <span className="editor-api-label">{label} <span className="editor-api-key">({term})</span></span>;
}

/** A single icon surface for navigation, flow cards and review targets. */
export function IconWell({ kind = "device", children, className = "" }: {
  kind?: IconKind; children?: ReactNode; className?: string;
}) {
  return <span className={`editor-icon-well ${className}`} data-kind={kind} aria-hidden="true">
    {children ?? <SemanticIcon kind={kind} />}
  </span>;
}

// The host selects the allowed URL. A failed image keeps the original icon slot.
export function DeviceImage({ src, fallback }: { src: string; fallback: IconKind }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  if (state === "failed") return <IconWell kind={fallback}/>;
  return <IconWell className={state === "loading" ? "editor-icon-loading" : ""}>
    <img src={src} crossOrigin="anonymous" referrerPolicy="no-referrer"
      width={40} height={40} alt="" decoding="async" loading="lazy"
      onLoad={() => setState("ready")} onError={() => setState("failed")}/>
    {state === "loading" && <SemanticIcon kind={fallback}/>}
  </IconWell>;
}

export const DeviceIcons = createContext<(targets: readonly DeviceIconTarget[], fallback: IconKind) => ReactNode>(() => null);

export function DeviceIcon({ targets = [], fallback = "device" }: { targets?: readonly DeviceIconTarget[]; fallback?: "device" | "condition" | "automation" }) {
  const render = useContext(DeviceIcons);
  return render(targets, fallback) ?? <IconWell kind={fallback}/>;
}

/** Shared draft-only form actions; submission remains owned by each form. */
export function EditActions({ onCancel, disabled = false, compact = true, iconOnly = false, hideConfirm = false, confirmLabel = "확인" }: {
  onCancel: () => void; disabled?: boolean; compact?: boolean; iconOnly?: boolean; hideConfirm?: boolean; confirmLabel?: string;
}) {
  const compactClass = compact ? " editor-button--compact" : "";
  return <div className={iconOnly ? "command-editor-actions" : "editor-edit-buttons"}>
    {!hideConfirm && <button className={`editor-button editor-button--primary${compactClass}${iconOnly ? " editor-edit-confirm" : ""}`}
      type="submit" aria-label={confirmLabel} title={confirmLabel} disabled={disabled}>
      {iconOnly ? <Check size={20} aria-hidden="true" /> : confirmLabel}
    </button>}
    <button className={`editor-button editor-button--text${compactClass}${iconOnly ? " editor-edit-cancel" : ""}`}
      type="button" onClick={onCancel} aria-label="편집 취소" title="편집 취소">
      {iconOnly ? <X size={20} aria-hidden="true" /> : "취소"}
    </button>
  </div>;
}
