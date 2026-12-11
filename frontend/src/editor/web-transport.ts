import type { ReviewTransport } from "./editor-services";
import type { ApplyReview } from "./apply-contract";
import { smartThingsReader, type RuleReader } from "./api";
import { ApiError } from "../api/client";

export async function editorGet<T>(path:string, signal?:AbortSignal):Promise<T> {
  const r=await fetch('/api/editor/'+path,{credentials:'same-origin',cache:'no-store',signal});
  const body=await r.json();
  if(!r.ok || !body.ok) throw new ApiError(r.status,body);
  return body;
}
export const webRuleReader:RuleReader={...smartThingsReader,
  devices:async locationId=>(await editorGet<{devices:Awaited<ReturnType<RuleReader['devices']>>}>('devices?'+new URLSearchParams({locationId}))).devices,
  rules:async locationId=>(await editorGet<{rules:Awaited<ReturnType<RuleReader['rules']>>}>('rules?'+new URLSearchParams({locationId}))).rules,
};
export const webReviewTransport:ReviewTransport={
  async request(path,body):Promise<ApplyReview> {
    const response=await fetch('/api/editor/reviews'+path,{
      method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
      ...(body===undefined?{}:{headers:{'Content-Type':'application/json','X-Editor-Intent':'review-rule'},body:JSON.stringify(body)}),
      signal:AbortSignal.timeout(90000)
    });
    const result=await response.json();
    if(!response.ok || !result.ok) throw new Error(result.messageForUser ?? '적용 요청을 확인하지 못했습니다.');
    return result.review;
  },
  recall(key){try{return sessionStorage.getItem(key);}catch{return null;}},
  remember(key,id){try{if(id)sessionStorage.setItem(key,id);else sessionStorage.removeItem(key);}catch{/* recovery is optional */}}
};
