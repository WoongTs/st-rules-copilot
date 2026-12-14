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
 it('reads only location-scoped modes via the browser PAT and returns minimal current labels',async()=>{
  const {env,call,handle}=setup();
  env.APP_BASE_URL='https://app.test';
  env.SMARTTHINGS_API_BASE='https://smartthings.test/v1';
  await new TokenStore(env).savePat('conn_abcdefghijklmnopqrstuv','synthetic-mode-test');
  const paths:string[]=[];
  vi.spyOn(globalThis,'fetch').mockImplementation(async (input,init)=>{
   const url=new URL(String(input));
   const auth=new Headers(init?.headers).get('Authorization');
   if(url.origin!=='https://smartthings.test'||auth!=='Bearer synthetic-mode-test'||init?.method!=='GET'||init.redirect!=='manual')
    throw Error('Unexpected mode request');
   paths.push(url.pathname+url.search);
   if(!url.search)return Response.json({items:[{id:'mode-home',name:'Home',label:'집',extra:'private'}],
    _links:{next:{href:'/locations/home/modes?page=2'}}});
   return Response.json({items:[{id:'mode-away',name:'외출',locationId:'home'},{id:'mode-night'}]});
  });
  const response=await call('modes?locationId=home');
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ok:true,locationId:'home',modes:[
   {id:'mode-home',name:'집'},{id:'mode-away',name:'외출'},{id:'mode-night',name:'mode-night'}
  ]});
  expect(paths).toEqual(['/v1/locations/home/modes','/v1/locations/home/modes?page=2']);
  expect(handle).not.toHaveBeenCalled();
 });
 it('rejects missing credentials, cross-site or OAuth mode reads and malformed location IDs before fetch',async()=>{
  const {env,call}=setup();
  env.APP_BASE_URL='https://app.test';
  const fetched=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>{throw Error('Unexpected mode read');});
  const path='modes?locationId=home';
  expect((await call(path,'GET',undefined,{Cookie:''})).status).toBe(401);
  // Durable Objects can persist between cases. Use a separate, unconnected browser session.
  expect((await call(path,'GET',undefined,{Cookie:'st_rule_copilot=conn_zzzzzzzzzzzzzzzzzzzzzz'})).status).toBe(401);
  await new TokenStore(env).savePat('conn_abcdefghijklmnopqrstuv','synthetic-mode-test');
  for(const query of ['','?locationId=','?locationId=home%2Frooms','?locationId=..','?locationId=a&locationId=b',
    '?locationId=home&connectionId=other','?locationId='+('x'.repeat(201))]){
   expect((await call('modes'+query)).status).toBe(400);
  }
  for(const headers of [{Origin:'https://attacker.test'},{Authorization:'Bearer synthetic'},{'Sec-Fetch-Site':'cross-site'}] as Record<string,string>[]){
   expect((await call(path,'GET',undefined,headers)).status).toBe(403);
  }
  expect((await call(path,'POST',{})).status).toBe(404);
  env.AUTHENTICATED_CONNECTION_ID='other';
  expect((await call(path)).status).toBe(403);
  expect(fetched).not.toHaveBeenCalled();
 });
 it('keeps permission denial distinct from failed authentication and rejects partial or out-of-scope mode lists',async()=>{
  const {env,call}=setup();
  env.APP_BASE_URL='https://app.test';
  env.SMARTTHINGS_API_BASE='https://smartthings.test/v1';
  await new TokenStore(env).savePat('conn_abcdefghijklmnopqrstuv','synthetic-mode-test');
  const fetchSpy=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>{throw Error('Unexpected extra mode page');});
  const read=()=>call('modes?locationId=home');
  for(const [status,code] of [[403,'SMARTTHINGS_PERMISSION_DENIED'],[401,'SMARTTHINGS_AUTH_FAILED'],[429,'SMARTTHINGS_RATE_LIMITED']] as const){
   fetchSpy.mockResolvedValueOnce(Response.json({reason:'private upstream body'},{status}));
   const response=await read();
   expect(response.status).toBe(status);
   expect(response.headers.get('Cache-Control')).toBe('no-store');
   const body=await response.json();
   expect(body).toMatchObject({ok:false,code});
   expect(JSON.stringify(body)).not.toContain('private upstream body');
  }
  for(const payload of [{items:[{id:'mode',locationId:'other'}]}, {items:[{name:'No id'}]},
    {items:[],_links:{next:{href:'/v1/locations/other/modes'}}}, {items:[],_links:{next:{href:'https://example.invalid/v1/locations/home/modes'}}},
    {items:[],_links:{next:{href:'/locations/home/modes'}}}, {}, null]){
   fetchSpy.mockClear();
   fetchSpy.mockResolvedValueOnce(Response.json(payload));
   expect((await read()).status).toBe(502);
   expect(fetchSpy).toHaveBeenCalledTimes(1);
  }
 });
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
