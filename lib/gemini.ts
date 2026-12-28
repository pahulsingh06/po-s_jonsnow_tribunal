import "server-only";
import { ApiError, GoogleGenAI } from "@google/genai";
import { callWithPolicy, type LlmRequest, type LlmResult } from "./llm-core.ts";

/**
 * One Gemini request through the shared policy (timeout, 429/503 retry, fixed reasons).
 * The key arrives as an argument from lib/llm.ts; this module never reads the environment.
 * A failed attempt keeps only the HTTP status, never the SDK's error message.
 */
export async function callGemini(config: { apiKey: string; model: string }, req: LlmRequest): Promise<LlmResult> {
  // v1beta: the SDK defaults to v1, where newer models and responseJsonSchema may be missing.
  const ai = new GoogleGenAI({ apiKey: config.apiKey, httpOptions: { apiVersion: "v1beta" } });
  return callWithPolicy("gemini", async (signal) => {
    try {
      const response = await ai.models.generateContent({
        model: config.model,
        contents: req.input,
        config: {
          systemInstruction: req.system,
          responseMimeType: "application/json",
          ...(req.jsonSchema ? { responseJsonSchema: req.jsonSchema } : {}),
          abortSignal: signal,
        },
      });
      return { ok: true, value: { text: response.text, finish: response.candidates?.[0]?.finishReason } };
    } catch (err) {
      return { ok: false, status: err instanceof ApiError ? err.status : undefined };
    }
  });
}
