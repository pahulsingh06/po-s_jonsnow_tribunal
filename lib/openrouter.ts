import "server-only";
import { callWithPolicy, type LlmRequest, type LlmResult } from "./llm-core.ts";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

type OpenRouterError = { code?: unknown };
type OpenRouterBody = {
  error?: OpenRouterError;
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
    error?: OpenRouterError;
  }>;
};

/** HTTP-like status from an OpenRouter error object (its `code`), or 502 if it has none. */
function statusOf(error: OpenRouterError): number {
  return typeof error.code === "number" && error.code >= 400 && error.code < 600 ? error.code : 502;
}

/**
 * One OpenRouter request through the shared policy (60 s timeout, 429/503 retry,
 * fixed reasons). Plain fetch, no SDK. The key arrives as an argument from lib/llm.ts.
 * A failed attempt keeps only a status code, never OpenRouter's error message.
 */
export async function callOpenRouter(config: { apiKey: string; model: string }, req: LlmRequest): Promise<LlmResult> {
  const body = {
    model: config.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.input },
    ],
    response_format: req.jsonSchema
      ? { type: "json_schema", json_schema: { name: "tribunal_reply", strict: false, schema: req.jsonSchema } }
      : { type: "json_object" },
    // Only route to endpoints that support response_format, instead of silently ignoring it.
    provider: { require_parameters: true },
  };

  return callWithPolicy("openrouter", async (signal) => {
    let res: Response;
    try {
      res = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    } catch {
      return { ok: false }; // network error or abort: no status
    }
    if (!res.ok) return { ok: false, status: res.status };

    let data: OpenRouterBody;
    try {
      data = (await res.json()) as OpenRouterBody;
    } catch {
      return { ok: false, status: 502 }; // the API's own envelope wasn't JSON
    }
    // OpenRouter can report errors inside a 200 response, at the top level or on the choice.
    const error = data.error ?? data.choices?.[0]?.error;
    if (error) return { ok: false, status: statusOf(error) };
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "error") return { ok: false, status: 502 };
    return { ok: true, value: { text: choice?.message?.content ?? undefined, finish: choice?.finish_reason ?? undefined } };
  });
}
