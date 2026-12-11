import { describe,it,expect,vi,afterEach } from 'vitest';
import {env as bindings} from 'cloudflare:workers';
import {app} from '../src/index';
import {TokenStore} from '../src/token-store';
import type {Env} from '../src/types';
import {MemoryKV} from './memory-kv';

afterEach(()=>vi.restoreAllMocks());
function setup(){
 const handle=vi.fn(async()=>({status:200,json:JSON.stringify({ok:true,review:{id:'review-1'}})}));
 const clear=vi.fn(async()=>{});
 const getByName=vi.fn(()=>({handle,clear}));
 const env={...bindings,APP_KV:new MemoryKV(),OAUTH_KV:new MemoryKV(),ST_TOKEN_ENC_KEY:'synthetic-editor-test-key',
  RULE_REVIEWS:{getByName},PUBLIC_RESOURCE_RATE_LIMITER:{limit:async()=>({success:true})},SIDE_EFFECT_RATE_LIMITER:{limit:async()=>({success:true})}
 } as unknown as Env;
 const call=(path:string,method='GET',body?:unknown,headers:Record<string,string>={})=>app.request('https://app.test/api/editor/'+path,{method,headers:{Cookie:'st_rule_copilot=conn_abcdefghijklmnopqrstuv',Origin:'https://app.test','Content-Type':'application/json','X-Editor-Intent':'review-rule',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})},env);
 return {env,call,handle,clear,getByName};
}
describe('browser editor boundary',()=>{
 it('rejects cross-site, bearer, missing-cookie and altered apply bodies before dispatch',async()=>{
  const {call,handle}=setup();
  const cases:Record<string,string>[]=[{Origin:'https://attacker.test'},{Authorization:'Bearer synthetic'},{Cookie:''},{'X-Editor-Intent':''},{'Sec-Fetch-Site':'cross-site'}];
  for(const headers of cases){
   expect((await call('reviews','POST',{},headers)).status).toBeGreaterThanOrEqual(400);
  }
  expect((await call('reviews/review-1/apply','POST',{ruleJson:{name:'changed'}})).status).toBe(400);
  expect((await call('reviews/review-1','DELETE')).status).toBe(404);
  expect(handle).not.toHaveBeenCalled();
 });
 it('binds review dispatch to the cookie connection and returns no-store',async()=>{
  const {call,getByName,handle}=setup();
  const response=await call('reviews/review-1/apply','POST',{});
  expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(getByName).toHaveBeenCalledWith('conn_abcdefghijklmnopqrstuv');
  expect(handle).toHaveBeenCalledWith('conn_abcdefghijklmnopqrstuv','apply',{id:'review-1'});
 });
 it('retains an opaque tab identity across renewal and invalidates it on explicit deletion',async()=>{
  const {env,call,clear}=setup(); const store=new TokenStore(env);
  await store.savePat('conn_abcdefghijklmnopqrstuv','synthetic-original-pat');
  const a=await (await call('session')).json() as any;
  await store.savePat('conn_abcdefghijklmnopqrstuv','synthetic-replacement-pat');
  const b=await (await call('session')).json() as any;
  expect(a.scope).toBe(b.scope);expect(a.scope).not.toContain('conn_');expect(a.connected).toBe(true);
  await store.deletePat('conn_abcdefghijklmnopqrstuv');
  const c=await (await call('session')).json() as any;
  expect(c.connected).toBe(false);expect(c.scope).not.toBe(a.scope);expect(clear).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(c)).not.toContain('synthetic');
 });
});
