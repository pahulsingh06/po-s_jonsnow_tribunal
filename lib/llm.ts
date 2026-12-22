import "server-only";
import { ApiError, GoogleGenAI } from "@google/genai";
import { withRetry, type Attempt } from "./retry";

export const TIMEOUT_MS = 60_000;

export type LlmResult = { ok: true; text: string } | { ok: false; reason: string };

/** Which required env vars are missing. Reports names only, never values. */
export function missingEnv(): string[] {
  const missing: string[] = [];
  if (!process.env.GEMINI_API_KEY) missing.push("GEMINI_API_KEY");
  if (!process.env.GEMINI_MODEL) missing.push("GEMINI_MODEL");
  return missing;
}

/** Remove the API key from any text before it leaves this module. */
function scrub(text: string): string {
  const key = process.env.GEMINI_API_KEY;
  const clean = key ? text.split(key).join("[redacted]") : text;
  return clean.length > 300 ? clean.slice(0, 300) + "…" : clean;
}

/**
 * One Gemini call: system prompt + one user input, JSON output, 60 s timeout.
 * A 503 (overloaded) or 429 (rate limit) is retried up to 2 times inside the
 * same 60 s (see lib/retry.ts). Never throws; every problem comes back as
 * { ok: false, reason }.
 */
export async function callGemini(opts: {
  system: string;
  input: string;
  jsonSchema?: unknown;
}): Promise<LlmResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL;
  if (!apiKey) return { ok: false, reason: "Server is missing GEMINI_API_KEY" };
  if (!model) return { ok: false, reason: "Server is missing GEMINI_MODEL" };

  // v1beta: the SDK defaults to v1, where newer Flash-Lite models and
  // responseJsonSchema may not be available.
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<LlmResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, reason: `Timed out after ${TIMEOUT_MS / 1000} s` });
    }, TIMEOUT_MS); // covers all attempts and waits together
  });

  const timedOut: LlmResult = { ok: false, reason: `Timed out after ${TIMEOUT_MS / 1000} s` };

  const call = (async (): Promise<LlmResult> => {
    // One API request. 503/429 are retried by withRetry (SPEC §6); nothing else is.
    const attempt = async (): Promise<Attempt<{ text?: string; finish?: string }>> => {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: opts.input,
          config: {
            systemInstruction: opts.system,
            responseMimeType: "application/json",
            ...(opts.jsonSchema ? { responseJsonSchema: opts.jsonSchema } : {}),
            abortSignal: controller.signal,
          },
        });
        return {
          ok: true,
          value: { text: response.text, finish: response.candidates?.[0]?.finishReason },
        };
      } catch (err) {
        const status = err instanceof ApiError ? err.status : undefined;
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, status, message };
      }
    };

    const outcome = await withRetry(attempt, {
      signal: controller.signal,
      onRetry: ({ status, retry, delayMs }) =>
        console.warn(`[gemini] ${status}, retry ${retry} in ${delayMs / 1000} s`),
    });
    if (controller.signal.aborted) return timedOut;
    if (!outcome.ok) return { ok: false, reason: scrub(outcome.reason) };

    const { text, finish } = outcome.value;
    if (!text || !text.trim()) {
      return {
        ok: false,
        reason: `Empty reply from the model${finish ? ` (finish reason: ${finish})` : ""}`,
      };
    }
    return { ok: true, text };
  })();

  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
