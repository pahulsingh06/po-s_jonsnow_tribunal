import "server-only";
import { GoogleGenAI } from "@google/genai";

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
 * Never throws; every problem comes back as { ok: false, reason }.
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
    }, TIMEOUT_MS);
  });

  const call = (async (): Promise<LlmResult> => {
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
      const text = response.text;
      if (!text || !text.trim()) {
        const finish = response.candidates?.[0]?.finishReason;
        return {
          ok: false,
          reason: `Empty reply from the model${finish ? ` (finish reason: ${finish})` : ""}`,
        };
      }
      return { ok: true, text };
    } catch (err) {
      if (controller.signal.aborted) {
        return { ok: false, reason: `Timed out after ${TIMEOUT_MS / 1000} s` };
      }
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, reason: scrub(`API error: ${message}`) };
    }
  })();

  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
