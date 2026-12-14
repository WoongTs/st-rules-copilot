import type { RuleJson } from "../../../frontend/src/editor/rule-types.ts";
import type { CapabilityContext } from "../capability-context.ts";
import type { CardIcon } from "../card-icons.ts";

export const TOOL_NAME = "previewRuleChange";
export const OPTIONS_TOOL_NAME = "getRuleEditorOptions";
export const RESOURCE_URI = "ui://rules-copilot/preview-v9.html";
export type PreviewFailure = "connection" | "limited" | "unavailable";

export const failureMessage: Record<PreviewFailure, string> = {
  connection: "SmartThings 연결을 다시 확인해 주세요.",
  limited: "요청이 많아 잠시 후 다시 시도할 수 있습니다.",
  unavailable: "지금은 이 항목을 확인할 수 없습니다."
};

export function failureReason(reply: { _meta?: Record<string, unknown> }) {
  const reason = reply._meta?.["rules-copilot/reason"];
  if (reason === "connection" || reason === "limited" || reason === "unavailable") return reason;
}

export type RuleRef = { locationId: string; ruleId: string; draftKey?: never };
export type DraftRef = { locationId: string; draftKey: string; ruleId?: never };
export type TargetRef = RuleRef | DraftRef;
export type PreviewTarget = ((RuleRef & { status?: string }) | (DraftRef & { status?: never })) & { locationName?: string };
export type PreviewInput = RuleRef & { ruleJson: RuleJson; newRule?: never };
export type PreviewRequest =
  | (RuleRef & { ruleJson?: RuleJson; newRule?: never })
  | { locationId: string; newRule: true; ruleJson: RuleJson; draftKey?: string; ruleId?: never };

// A draft key correlates edits in the conversation. It grants no access and
// cannot be looked up on the server. Never copy labels/status into tool inputs.
export function targetRef({ locationId, ruleId, draftKey }: TargetRef): TargetRef {
  return ruleId !== undefined ? { locationId, ruleId } : { locationId, draftKey };
}

export function sameTarget(a: TargetRef, b: TargetRef) {
  return a.locationId === b.locationId && a.ruleId === b.ruleId && a.draftKey === b.draftKey;
}

export function previewEdit(target: TargetRef, ruleJson: RuleJson): PreviewRequest {
  const ref = targetRef(target);
  return ref.ruleId !== undefined ? { ...ref, ruleJson } : { ...ref, newRule: true, ruleJson };
}

export type PreviewIssue = { path: string; message: string; suggestedPath?: string };

// Only the components used in the draft are needed until the user opens
// the device picker. No session, live state or credentials enter the card.
export type PreviewDevice = {
  deviceId: string;
  label: string;
  roomName?: string;
  temperatureUnit?: string;
  components?: Array<{
    componentId: string;
    capabilities: string[];
    capabilityVersions?: Record<string, number>;
    /** Attached by the card after validating separate display metadata. */
    iconKey?: string;
  }>;
};

export type OptionsInput = TargetRef & (
  | { kind: "devices" }
  | { kind: "capability"; deviceId: string; componentId: string; capabilityId: string;
      version?: number; purpose?: "command" | "condition" }
);

export type OptionsResult =
  | { kind: "devices"; devices: PreviewDevice[] }
  | { kind: "capability"; context: CapabilityContext };

// Source-only display data. The MCP adapter separates it from structuredContent.
type WithIcons<T> = T & { icons?: CardIcon[] };
export type PreviewSource = {
  preview(input: PreviewRequest): WithIcons<PreviewResult> | Promise<WithIcons<PreviewResult>>;
  options(input: OptionsInput): WithIcons<OptionsResult> | Promise<WithIcons<OptionsResult>>;
};

// In a matching pair, only "unchanged" verifies a submitted draft.
// Keep the established original + checked shape for installed card clients.
export type OriginalView = "original" | "unchanged";

export type PreviewResult = {
  schemaVersion: 1;
  target: PreviewTarget;
  original: RuleJson | null;
  checked: RuleJson;
  check: { basis?: OriginalView; referencesOk: boolean; errors: PreviewIssue[]; notices: PreviewIssue[] };
  devices: PreviewDevice[];
};
