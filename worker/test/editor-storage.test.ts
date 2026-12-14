import { afterEach, describe, expect, it, vi } from "vitest";
import { env as bindings } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { RuleReviews } from "../src/editor/review-store";
import type { ApplyReview } from "../src/editor/apply-contract";
import { TokenStore } from "../src/token-store";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

const original = {
  id: "rule-1", locationId: "loc-1", status: "Enabled", name: "Original",
  actions: [{ sleep: { duration: { value: { integer: 1 }, unit: "Minute" } } }]
};
const target = { locationId: original.locationId, ruleId: original.id };
type Failure = "lost" | "readback" | "reject" | "gateway" | "mismatch";

async function withReviews(
  exercise: (store: RuleReviews, env: Env, connection: string) => Promise<void>
) {
  // Use real SQLite storage, alarm scheduling and encrypted test credentials.
  // Inject a synthetic API origin and key instead of using deployment bindings.
  const env = {
    ...bindings, SMARTTHINGS_API_BASE: "https://smartthings.test/v1",
    ST_TOKEN_ENC_KEY: "review-storage-test-only-key",
    SIDE_EFFECT_RATE_LIMITER: { limit: async () => ({ success: true }) }
  } as Env;
  const connection = crypto.randomUUID();
  const stub = env.RULE_REVIEWS!.getByName(connection);
  await new TokenStore(env).savePat(connection, "synthetic-review-pat");
  await runInDurableObject(stub, async (_, state) => {
    await exercise(new RuleReviews(state, env), env, connection);
  });
}

function scenario(store: RuleReviews, connection: string, failure?: Failure) {
  let current = structuredClone(original);
  let puts = 0;
  let reads = 0;
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== "https://smartthings.test" ||
        new Headers(init.headers).get("Authorization") !== "Bearer synthetic-review-pat") {
      throw new Error("Unexpected synthetic connection");
    }
    if (url.pathname === "/v1/locations") return Response.json({ items: [{ locationId: target.locationId }] });
    if (url.pathname !== "/v1/rules/rule-1" || url.searchParams.get("locationId") !== target.locationId) {
      throw new Error("Unexpected target");
    }
    methods.push(init.method!);
    if (init.method === "PUT") {
      puts++;
      if (failure === "reject") return Response.json({ error: "invalid" }, { status: 422 });
      if (failure !== "mismatch") current = { ...current, ...JSON.parse(String(init.body)) };
      if (failure === "lost") throw new Error("Lost response");
      if (failure === "gateway") return Response.json({ error: "gateway" }, { status: 502 });
      return Response.json(current);
    }
    if (puts && ++reads === 1 && failure === "readback") throw new Error("Lost readback");
    return Response.json(current);
  });
  async function request(op: "prepare" | "apply" | "status", input: unknown) {
    const result = await store.handle(connection, op, input);
    return { status: result.status, ...JSON.parse(result.json) } as { status: number; review?: ApplyReview };
  }
  async function prepare(name = "Approved") {
    const result = await request("prepare", { ...target, base: original, draft: { ...original, name } });
    expect(result.review?.state).toBe("prepared");
    expect(result.review).not.toHaveProperty("credential");
    expect(puts).toBe(0);
    return { id: result.review!.id };
  }
  return { methods, prepare, request, current, puts: () => puts };
}

describe("Labs review with persisted storage and a synthetic SmartThings API", () => {
  it("consumes concurrent and repeated submissions once and verifies the saved content", async () => {
    await withReviews(async (store, _, connection) => {
      const s = scenario(store, connection);
      const id = await s.prepare();
      await Promise.all([s.request("apply", id), s.request("apply", id)]);
      const { review } = await s.request("apply", id);
      expect(review).toMatchObject({
        state: "updated", result: { ok: true, request: { body: review!.ruleJson },
          response: { status: 200 }, readback: { confirmed: true, body: { name: "Approved" } } }
      });
      expect(s.methods).toEqual(["GET", "GET", "PUT", "GET"]);
    });
  });

  it("rejects superseded reviews, external edits and stale bases before writing", async () => {
    await withReviews(async (store, _, connection) => {
      const s = scenario(store, connection);
      const old = await s.prepare();
      const fresh = await s.prepare("Revised");
      expect((await s.request("apply", old)).review?.state).toBe("invalidated");
      s.current.status = "Disabled";
      expect((await s.request("apply", fresh)).review?.state).toBe("invalidated");
      const stale = await s.request("prepare", { ...target, base: original, draft: { ...original, name: "Late" } });
      expect(stale.status).toBe(409);
      expect(s.puts()).toBe(0);
    });
  });

  it.each(["lost", "readback", "gateway", "mismatch", "reject"] as const)(
    "never resends after %s and keeps the original evidence", async failure => {
      await withReviews(async (store, _, connection) => {
        const s = scenario(store, connection, failure);
        const id = await s.prepare();
        const { review } = await s.request("apply", id);
        const state = failure === "reject" ? "rejected" : "uncertain";
        expect(review?.state).toBe(state);
        expect(review?.result?.ok).toBe(false);
        expect(review?.result?.request).toMatchObject({ method: "PUT", body: review?.ruleJson });
        if (failure === "lost") expect(review?.result?.response).toBeNull();
        if (failure === "readback") expect(review?.result?.readback).toBeNull();
        if (failure === "gateway") expect(review?.result?.response?.status).toBe(502);
        expect((await s.request("apply", id)).review?.state).toBe(state);
        const checked = (await s.request("status", id)).review;
        expect(checked?.state).toBe(failure === "reject" || failure === "mismatch" ? state : "reconciled");
        expect(checked?.result).toEqual(review?.result);
        expect(s.puts()).toBe(1);
        expect(s.methods.filter(m => m === "GET")).toHaveLength(failure === "reject" ? 3 : 4);
      });
    }
  );
});
