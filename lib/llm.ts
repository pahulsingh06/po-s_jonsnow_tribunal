import "server-only";
import { callGemini } from "./gemini.ts";
import type { LlmRequest, LlmResult } from "./llm-core.ts";
import { callOpenRouter } from "./openrouter.ts";
import { configProblem, providerConfig } from "./secrets.ts";

export type { LlmRequest, LlmResult } from "./llm-core.ts";
export { configProblem } from "./secrets.ts";

/**
 * Call the LLM chosen by LLM_PROVIDER (gemini by default, or openrouter; SPEC §3).
 * The key goes from lib/secrets.ts straight to the provider module and is never
 * returned, logged or put in a reason.
 */
export async function callModel(req: LlmRequest): Promise<LlmResult> {
  const config = providerConfig();
  if (!config) return { ok: false, reason: configProblem() ?? "Server is not configured" };
  switch (config.provider) {
    case "openrouter":
      return callOpenRouter(config, req);
    case "gemini":
      return callGemini(config, req);
  }
}
