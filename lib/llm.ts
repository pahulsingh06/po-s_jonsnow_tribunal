import "server-only";
import { callGemini } from "./gemini.ts";
import type { LlmRequest, LlmResult } from "./llm-core.ts";
import { configProblem, geminiConfig } from "./secrets.ts";

export type { LlmRequest, LlmResult } from "./llm-core.ts";
export { configProblem } from "./secrets.ts";

/**
 * Call Gemini (SPEC §3). The key goes from lib/secrets.ts straight to lib/gemini.ts
 * and is never returned, logged or put in a reason.
 */
export async function callModel(req: LlmRequest): Promise<LlmResult> {
  const config = geminiConfig();
  if (!config) return { ok: false, reason: configProblem() ?? "Server is not configured" };
  return callGemini(config, req);
}
