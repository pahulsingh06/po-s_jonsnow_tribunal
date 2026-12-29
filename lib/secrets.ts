import "server-only";

// The ONLY module that reads process.env (tests/key-safety.test.ts enforces this).
// `server-only` makes the Next.js build fail if anything pulls this into browser code.

export type GeminiConfig = { apiKey: string; model: string };

/** Which model a call uses: the advocates share GEMINI_MODEL; each judge has its own. */
export type ModelSlot = "advocates" | "judgeA" | "judgeB" | "judgeC";

const KEY_VAR = "GEMINI_API_KEY";
const MODEL_VAR = "GEMINI_MODEL";
const MODEL_VARS: Record<ModelSlot, string> = {
  advocates: MODEL_VAR,
  judgeA: "GEMINI_MODEL_JUDGE_A",
  judgeB: "GEMINI_MODEL_JUDGE_B",
  judgeC: "GEMINI_MODEL_JUDGE_C",
};

/**
 * Why the server can't run, or null if it can. Names variables only, never values,
 * e.g. "Server is missing GEMINI_API_KEY".
 */
export function configProblem(): string | null {
  const missing = [KEY_VAR, MODEL_VAR].filter((name) => !process.env[name]?.trim());
  return missing.length ? `Server is missing ${missing.join(" and ")}` : null;
}

/**
 * Why one model slot can't run, or null. A judge without its own model variable
 * fails on its own with this message; it never borrows another model.
 */
export function slotProblem(slot: ModelSlot): string | null {
  const missing = [KEY_VAR, MODEL_VARS[slot]].filter((name) => !process.env[name]?.trim());
  return missing.length ? `Server is missing ${missing.join(" and ")}` : null;
}

/** The model ID for a slot (not secret: it is shown on each card), or null if unset. */
export function modelFor(slot: ModelSlot): string | null {
  return process.env[MODEL_VARS[slot]]?.trim() || null;
}

/** The Gemini key and the slot's model. Server code only; never log or return the key. */
export function geminiConfig(slot: ModelSlot = "advocates"): GeminiConfig | null {
  if (slotProblem(slot)) return null;
  return { apiKey: process.env[KEY_VAR]!.trim(), model: modelFor(slot)! };
}

// Shapes of real keys, removed even if they aren't the configured one.
const KEY_SHAPES: readonly RegExp[] = [
  /AIza[0-9A-Za-z_-]{30,}/g, // Google
  /sk-[A-Za-z0-9_-]{20,}/g, // sk- style keys
  /Bearer\s+[^\s"',;]+/gi, // an Authorization header value
];

/**
 * Remove the configured key, and anything shaped like a key, from text.
 * Every error message goes through this before it is logged or sent to the browser.
 */
export function redact(text: string): string {
  let out = String(text);
  const value = process.env[KEY_VAR]?.trim();
  if (value && value.length >= 4) out = out.split(value).join("[redacted]");
  for (const shape of KEY_SHAPES) out = out.replace(shape, "[redacted]");
  return out;
}
