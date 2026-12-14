import type { CapabilityContext } from "../../../worker/src/capability-context";

export interface ContextTarget {
  locationId: string;
  deviceId: string;
  componentId: string;
  capabilityId: string;
  version?: number;
  purpose?: "condition" | "command";
}

export type ReadContext = (target: ContextTarget, statusOnly: boolean, signal: AbortSignal) => Promise<CapabilityContext>;

// One pool per mounted location/session. Each opened form has its own AbortSignal.
export function createContextPool(read: ReadContext) {
  let revision = 0;
  const listeners = new Set<() => void>();
  const metadata = new Map<string, { until: number; data: CapabilityContext }>();
  let blockedUntil = 0;
  const pending = new WeakMap<AbortSignal, Map<string, Promise<CapabilityContext>>>();
  const shared = new Map<string, {controller:AbortController;users:number;promise:Promise<CapabilityContext>}>();
  let running = 0;
  const queue: (() => void)[] = [];
  async function fetchTarget(target: ContextTarget, signal: AbortSignal) {
    if (running >= 4) await new Promise<void>(resolve => queue.push(resolve));
    else running++;
    try {
      signal.throwIfAborted();
      if (Date.now() < blockedUntil) throw new Error("조회 요청 제한으로 잠시 기다려야 합니다. 잠시 후 다시 조회하세요.");
      const key = JSON.stringify(target);
      const entry = metadata.get(key);
      const cached = target.version && entry && entry.until > Date.now() ? entry.data : undefined;
      if (cached) return structuredClone(cached);
      const result = await read(target, false, signal);
      signal.throwIfAborted();
      // The server checks device membership and version before returning a fresh context.
      if (result.warnings.some(w => ["UNKNOWN_LOCATION","UNKNOWN_DEVICE","DEVICE_COMPONENT_MISSING","DEVICE_CAPABILITY_MISSING"].includes(w.code))) {
        throw new Error("이 기기에서 선택한 기능을 확인하지 못했습니다.");
      }
      if (result.definition) {
        if (metadata.size >= 200) metadata.delete(metadata.keys().next().value!);
        const dynamic = !!result.deviceStatus || result.warnings.some(w=>w.code === "DEVICE_CAPABILITY_STATUS_UNAVAILABLE");
        metadata.set(key, { until: Date.now() + (dynamic ? 15000 : 300000), data: structuredClone(result) });
        revision++; listeners.forEach(listener => listener());
      }
      return result;
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 429) blockedUntil = Date.now() + 60000;
      throw error;
    } finally {
      const next = queue.shift();
      if (next) next(); else running--;
    }
  }
  const load = (target: ContextTarget, signal: AbortSignal) => {
    const key = JSON.stringify(target);
    const requests = pending.get(signal) ?? new Map<string, Promise<CapabilityContext>>();
    pending.set(signal, requests);
    const current = requests.get(key);
    if (current) return current;
    let job = shared.get(key);
    if (!job || job.controller.signal.aborted) {
      const controller = new AbortController();
      const next = {controller,users:0,promise:Promise.resolve().then(()=>fetchTarget(target,controller.signal))};
      job = next; shared.set(key,next);
      void next.promise.finally(()=>{if(shared.get(key)===next) shared.delete(key);}).catch(()=>{});
    }
    const currentJob = job;
    currentJob.users++;
    let released=false;
    const release=()=>{
      if(released) return; released=true; currentJob.users--;
      queueMicrotask(()=>{if(!currentJob.users) currentJob.controller.abort();});
    };
    signal.addEventListener("abort",release,{once:true});
    if(signal.aborted) release();
    const request = currentJob.promise.then(result=>{signal.throwIfAborted();return structuredClone(result);}).finally(()=>{
      signal.removeEventListener("abort",release); release(); requests.delete(key);
    });
    requests.set(key, request);
    return request;
  };
  return Object.assign(load, {
    // Display-only access never fetches or authorizes an edit.
    peek: (target: ContextTarget) => metadata.get(JSON.stringify(target))?.data,
    getSnapshot: () => revision,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }
  });
}
