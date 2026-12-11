import type { RuleJson } from "./rule-types";
import type { DraftEdit } from "./RuleDetail";

export type DraftSnapshot={target:string;original:RuleJson;draft:RuleJson;edit:DraftEdit|null};
// Tab memory only; kept across the connection form, never serialized.
export const editorMemory:{scope?:string;pending?:string;draft?:DraftSnapshot;locationId:string;query:string;scroll:number;listScroll:number}={locationId:'',query:'',scroll:0,listScroll:0};
export function ruleEditorPath(locationId:string,ruleId:string) {
  return `/labs/rules/${encodeURIComponent(locationId)}/${encodeURIComponent(ruleId)}`;
}
export function safeEditorPath(value:unknown):value is string {
  return typeof value==='string' && /^\/labs\/rules(?:\/[\w-]+\/[\w-]+)?(?:\?locationId=[\w-]+)?$/.test(value);
}
export function consumeEditorReturn(){const path=editorMemory.pending;delete editorMemory.pending;return safeEditorPath(path)?path:undefined;}
export function hasEditorChanges(){const d=editorMemory.draft;return !!d && (!!d.edit?.dirty || JSON.stringify(d.original)!==JSON.stringify(d.draft));}
export function clearEditorMemory(){
  delete editorMemory.draft;delete editorMemory.scope;delete editorMemory.pending;
  editorMemory.locationId='';editorMemory.query='';editorMemory.scroll=0;editorMemory.listScroll=0;
  try{for(const key of Object.keys(sessionStorage))if(key.startsWith('rule-editor-apply:'))sessionStorage.removeItem(key);}catch{/* optional recovery hints */}
}
