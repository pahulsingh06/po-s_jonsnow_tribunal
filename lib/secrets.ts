import "server-only";

// The ONLY module that reads process.env (tests/key-safety.test.ts enforces this).
// `server-only` makes the Next.js build fail if anything pulls this into browser code.

export type GeminiConfig = { apiKey: string; model: string };

const KEY_VAR = "GEMINI_API_KEY";
const MODEL_VAR = "GEMINI_MODEL";

/**
 * Why the server can't run, or null if it can. Names variables only, never values,
 * e.g. "Server is missing GEMINI_API_KEY".
 */
export function configProblem(): string | null {
  const missing = [KEY_VAR, MODEL_VAR].filter((name) => !process.env[name]?.trim());
  return missing.length ? `Server is missing ${missing.join(" and ")}` : null;
}

/** The Gemini key and model. Server code only; never log or return it. */
export function geminiConfig(): GeminiConfig | null {
  if (configProblem()) return null;
  return { apiKey: process.env[KEY_VAR]!.trim(), model: process.env[MODEL_VAR]!.trim() };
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
