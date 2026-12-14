export type JsonValue = null | boolean | number | string | JsonValue[] | RuleJson;
export type RuleJson = { [key: string]: JsonValue };
export type RulePath = readonly (string | number)[];

export const DURATION_UNIT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  Second: "초", Minute: "분", Hour: "시간", Day: "일", Week: "주", Month: "개월", Year: "년",
});

export interface RuleDuration {
  value: number;
  unit: string;
  valuePath: RulePath;
  unitPath: RulePath;
  integer: boolean;
}

export interface RecognitionIssue {
  path: RulePath;
  kind: "unhandled" | "unsupported" | "shape";
  message: string;
}

export interface RuleCondition {
  modeName?: string;
  kind: "comparison" | "group" | "unknown";
  title: string;
  path: RulePath;
  summary?: string;
  children?: RuleCondition[];
  terms?: { text: string; deviceName?: string; attributeName?: string; detail?: string; trigger?: string; iconTargets?: {deviceId: string; componentId: string}[] }[];
  operator?: string;
  qualifier?: string;
  duration?: RuleDuration;
  literals?: ConditionLiteral[];
}

export interface ConditionLiteral {
  path: RulePath; term: number; deviceIds: string[]; component: string; capability: string;
  attribute: string; subject: string; label: string; unit?: string;
}

export interface ExecuteInput { path: RulePath; label: string }
export type ArgumentPreview = { key?: string; value: string; raw?: boolean; choice?: boolean };
export interface RuleCommandDisplay { path: RulePath; title: string; name: string; code: string; component?: string; argumentsPath?: RulePath; argumentCount?: number; displayArguments?: ArgumentPreview[] }

export interface RuleCard {
  modeName?: string;
  kind: "if" | "command" | "sleep" | "group" | "every" | "location" | "unknown";
  title: string;
  path: RulePath;
  summary?: string;
  readOnly?: boolean;
  conditions?: RuleCondition[];
  decision?: string;
  then?: RuleCard[];
  else?: RuleCard[];
  thenSequence?: string;
  elseSequence?: string;
  cards?: RuleCard[];
  sequence?: string;
  duration?: RuleDuration;
  executeInputs?: ExecuteInput[];
  commandDevices?: string;
  commands?: RuleCommandDisplay[];
}

export interface RuleProjection {
  name: string;
  namePath: RulePath | null;
  cards: RuleCard[];
  sequence?: string;
  timeZone?: string;
  issues: RecognitionIssue[];
}

export interface RuleDifference {
  path: RulePath;
  before: JsonValue | undefined;
  after: JsonValue | undefined;
}
