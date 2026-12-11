import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import { SmartThingsService } from "../service";
import { TokenStore } from "../token-store";
import { AppError, toErrorBody } from "../errors";
import { ruleJsonSchema } from "../tool-contracts";
import type { Env } from "../types";
import type { RuleJson } from "../../../frontend/src/editor/rule-types";
import { ruleRequest, sourceSignature, stableJson, type ApplyReview } from "./apply-contract";

export type ReviewEnv = Env;
const identifier = z.string().regex(/^[\w-]+$/u).max(200);
const prepareSchema = z.object({ locationId: identifier, ruleId: identifier,
  base: z.record(z.string(), z.unknown()), draft: z.record(z.string(), z.unknown()) }).strict();
type StoredReview = ApplyReview & { credential: string; baseSignature: string };
interface Row extends Record<string, SqlStorageValue> { id: string; payload: string; expires: number; }
const ttl = 10 * 60 * 1000;
const invalid = (message: string) => new AppError("INVALID_REQUEST",409,message);

export class RuleReviews extends DurableObject<ReviewEnv> {
  private active = new Set<string>();
  constructor(ctx: DurableObjectState, env: ReviewEnv) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)");
  }

  async clear() { this.ctx.storage.sql.exec("DELETE FROM reviews"); await this.ctx.storage.deleteAlarm(); }
  async alarm() {
    this.ctx.storage.sql.exec("DELETE FROM reviews WHERE expires <= ?",Date.now());
    await this.schedule();
  }
  private async schedule() {
    const row = this.ctx.storage.sql.exec<{ expiry: number | null }>("SELECT MIN(expires) AS expiry FROM reviews").one();
    if (row.expiry) await this.ctx.storage.setAlarm(row.expiry); else await this.ctx.storage.deleteAlarm();
  }
  private put(review: StoredReview) {
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO reviews (id,payload,expires) VALUES (?,?,?)",review.id,JSON.stringify(review),review.expiresAt);
  }
  private get(id: string): StoredReview {
    const row = this.ctx.storage.sql.exec<Row>("SELECT * FROM reviews WHERE id = ?",id).toArray()[0];
    if (!row || row.expires <= Date.now()) throw invalid("검토가 만료되었습니다. 현재 룰을 다시 조회하고 검토하세요.");
    return JSON.parse(row.payload);
  }
  private public(review: StoredReview): ApplyReview {
    const { credential: _credential, baseSignature: _baseSignature, ...result } = review;
    return result;
  }
  private async credential(connection: string) {
    const record = await new TokenStore(this.env).requirePat(connection);
    const bytes = new TextEncoder().encode(record.pat + "|" + record.expiresAt);
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(b => b.toString(16).padStart(2,"0")).join("");
  }

  async handle(connection: string, operation: "prepare" | "apply" | "status", value: unknown) {
    const response = await this.process(connection,operation,value);
    return { status: response.status, json: JSON.stringify(response.body) };
  }
  private async process(connection: string, operation: "prepare" | "apply" | "status", value: unknown) {
    try {
      const credential = await this.credential(connection);
      if (operation === "prepare") return { status: 200, body: { ok: true, review: await this.prepare(connection,credential,value) } };
      const input = z.object({ id: identifier }).strict().safeParse(value);
      if (!input.success) throw invalid("검토 식별자를 확인하세요.");
      const review = this.get(input.data.id);
      if (review.credential !== credential) throw invalid("PAT 연결이 변경되었습니다. 현재 룰을 다시 조회하고 검토하세요.");
      const result = operation === "apply" ? await this.apply(connection,review) : await this.status(connection,review);
      return { status: 200, body: { ok: true, review: this.public(result) } };
    } catch (error) {
      return { status: error instanceof AppError ? error.status : 400,
        body: error instanceof AppError ? toErrorBody(error) : { ok: false, code: "INVALID_REQUEST", messageForUser: "검토할 Rule의 형식과 크기를 확인하세요." } };
    }
  }

  private async prepare(connection: string, credential: string, value: unknown): Promise<ApplyReview> {
    const input = prepareSchema.safeParse(value);
    if (!input.success) throw invalid("대상 Rule과 초안을 확인하세요.");
    const { locationId, ruleId } = input.data;
    const base = input.data.base as RuleJson, draft = input.data.draft as RuleJson;
    if (base.id !== ruleId || base.locationId !== locationId || draft.id !== ruleId || draft.locationId !== locationId)
      throw invalid("검토 대상과 원본·초안의 위치 또는 Rule ID가 다릅니다.");
    let ruleJson: RuleJson;
    try { ruleJson = ruleRequest(draft); } catch (e) { throw invalid((e as Error).message); }
    if (!ruleJsonSchema.safeParse(ruleJson).success) throw invalid("Rule 이름과 동작 형식을 확인하세요.");
    const readOnly = (r: RuleJson) => Object.fromEntries(Object.entries(r).filter(([k]) => !(k in ruleJson)));
    if (stableJson(readOnly(base)) !== stableJson(readOnly(draft))) throw invalid("상태나 읽기 전용 필드를 변경할 수 없습니다.");
    if (stableJson(ruleRequest(base)) === stableJson(ruleJson)) throw invalid("적용할 변경이 없습니다.");
    const service = new SmartThingsService(this.env);
    const before = await service.getRuleDetail(connection,locationId,ruleId) as RuleJson;
    if (before.id !== ruleId || before.locationId !== locationId) throw invalid("조회 결과가 검토할 Rule과 다릅니다.");
    if (sourceSignature(before) !== sourceSignature(base)) throw invalid("실제 룰이 편집을 시작한 뒤 변경되었습니다. 원본을 다시 조회하고 변경을 검토하세요.");
    const check = await service.checkRuleJsonReferences(connection,{ locationId, ruleJson: ruleJson as {name:string;actions:Record<string,unknown>[]} });
    if (!check.referencesOk) throw invalid("룰의 기기·기능 참조를 확인하지 못했습니다. " + check.errors.slice(0,3).map(e=>e.message).join(" "));
    if (await this.credential(connection) !== credential) throw invalid("PAT 연결이 변경되었습니다. 다시 검토하세요.");
    const review: StoredReview = { id: crypto.randomUUID(), locationId, ruleId, before, ruleJson, credential,
      baseSignature: sourceSignature(before), expiresAt: Date.now()+ttl, state: "prepared", message: "변경 내용을 확인한 뒤 적용하세요." };
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DELETE FROM reviews WHERE expires <= ?",Date.now());
      const rows = this.ctx.storage.sql.exec<Row>("SELECT * FROM reviews").toArray();
      for (const row of rows) {
        const prior: StoredReview = JSON.parse(row.payload);
        if (prior.locationId !== locationId || prior.ruleId !== ruleId) continue;
        if (prior.state === "applying" || prior.state === "uncertain") throw invalid("이 룰의 이전 적용 결과가 아직 확인되지 않았습니다. 이전 검토에서 결과를 확인하거나 원본을 다시 조회하세요.");
        if (prior.state === "prepared") { prior.state = "invalidated"; prior.message = "새 검토가 만들어졌습니다. 최신 검토를 사용하세요."; this.put(prior); }
      }
      if (rows.length >= 20) throw invalid("검토가 너무 많습니다. 잠시 후 다시 시도하세요.");
      this.put(review);
    });
    await this.schedule();
    return this.public(review);
  }

  private async apply(connection: string, review: StoredReview): Promise<StoredReview> {
    // Reload and consume synchronously: concurrent requests cannot both enter the write phase.
    review = this.get(review.id);
    if (review.state !== "prepared") return review;
    review.state = "applying"; review.message = "적용 결과를 확인하고 있습니다. 다시 전송하지 마세요.";
    this.put(review); this.active.add(review.id);
    let sending = false;
    try {
      review.result = await new SmartThingsService(this.env).updateRuleReviewed(connection,
        { locationId:review.locationId,ruleId:review.ruleId,ruleJson:review.ruleJson as {name:string;actions:Record<string,unknown>[]} },
        async before => {
          if (before.id !== review.ruleId || before.locationId !== review.locationId || sourceSignature(before as RuleJson) !== review.baseSignature) throw invalid("실제 룰이 검토 후 변경되었습니다. 원본을 다시 조회하고 검토하세요.");
          if (await this.credential(connection) !== review.credential) throw invalid("PAT 연결이 변경되었습니다. 다시 검토하세요.");
          const current = this.get(review.id);
          if (current.state !== "applying") throw invalid("이 검토는 더 이상 적용할 수 없습니다.");
          sending = true;
        });
      if (review.result.ok) {
        const body=review.result.readback?.body as Record<string,unknown> | null;
        const current=(body?.rule ?? body) as RuleJson | null;
        if (!current || current.id!==review.ruleId || stableJson(ruleRequest(current))!==stableJson(review.ruleJson)) {
          review.result.ok=false;review.result.executionStatus="update_not_confirmed";
          if(review.result.readback) review.result.readback.confirmed=false;
        }
      }
      review.state = review.result.ok ? "updated" : review.result.executionStatus === "rejected_by_smartthings" && (review.result.response?.status ?? 500) < 500 ? "rejected" : "uncertain";
      review.message = review.state === "updated" ? "실제 룰에 저장했고 같은 PAT로 반영을 확인했습니다." : review.state === "rejected" ? "SmartThings가 변경을 거부했습니다. 초안을 확인하고 다시 검토하세요." : "저장 결과를 확정하지 못했습니다. 다시 전송하지 말고 현재 상태를 확인하세요.";
    } catch (error) {
      review.state = sending ? "uncertain" : "invalidated";
      if(sending) review.result = {ok:false,executionStatus:"update_not_confirmed",
        request:{method:"PUT",path:`/rules/${review.ruleId}`,query:{locationId:review.locationId},body:review.ruleJson},response:null,readback:null};
      review.message = sending ? "요청 후 결과를 확인하지 못했습니다. 현재 상태 확인은 저장을 다시 보내지 않습니다." : toErrorBody(error).messageForUser;
    } finally {
      this.active.delete(review.id);
    }
    // A connection reset may have removed the review while the upstream request was running.
    if (this.ctx.storage.sql.exec<Row>("SELECT * FROM reviews WHERE id = ?",review.id).toArray().length) this.put(review);
    return review;
  }

  private async status(connection: string, review: StoredReview): Promise<StoredReview> {
    if (this.active.has(review.id) || !["applying","uncertain"].includes(review.state)) return review;
    review.state = "uncertain";
    try {
      const current = await new SmartThingsService(this.env).getRuleDetail(connection,review.locationId,review.ruleId) as RuleJson;
      review.currentRule = current;
      if (current.id === review.ruleId && current.locationId === review.locationId && stableJson(ruleRequest(current)) === stableJson(review.ruleJson)) {
        review.state = "reconciled";
        review.message = "현재 룰이 검토한 변경안과 일치합니다. 이전 요청의 성공 여부는 확정할 수 없지만 재전송하지 않아도 됩니다.";
      } else review.message = "현재 룰이 변경안과 다릅니다. 자동 재전송하지 않았습니다. 원본과 초안을 비교하세요.";
    } catch { review.message = "현재 룰을 조회하지 못했습니다. 저장을 다시 보내지 말고 연결을 확인하세요."; }
    if (await this.credential(connection) !== review.credential) throw invalid("PAT 연결이 변경되었습니다. 현재 연결에서 다시 조회하세요.");
    this.get(review.id); // Do not resurrect a cleared or expired review after an in-flight read.
    this.put(review);
    return review;
  }
}
