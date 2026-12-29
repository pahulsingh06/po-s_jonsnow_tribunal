import "server-only";
import { callGemini } from "./gemini.ts";
import type { LlmRequest, LlmResult } from "./llm-core.ts";
import { geminiConfig, modelFor, slotProblem } from "./secrets.ts";

export type { LlmRequest, LlmResult } from "./llm-core.ts";
export { configProblem } from "./secrets.ts";

/**
 * Call Gemini (SPEC §3) with the model for the request's slot: GEMINI_MODEL for the
 * advocates, GEMINI_MODEL_JUDGE_A/B/C for the judges. The key goes from
 * lib/secrets.ts straight to lib/gemini.ts and is never returned, logged or put in
 * a reason. The model ID is returned so the page can show it on the card.
 */
export async function callModel(req: LlmRequest): Promise<LlmResult & { model?: string }> {
  const slot = req.slot ?? "advocates";
  const config = geminiConfig(slot);
  if (!config) return { ok: false, reason: slotProblem(slot) ?? "Server is not configured" };
  const result = await callGemini(config, req);
  return { ...result, model: modelFor(slot) ?? undefined };
}
