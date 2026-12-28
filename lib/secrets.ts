import "server-only";

// The ONLY module that reads process.env (tests/key-safety.test.ts enforces this).
// `server-only` makes the Next.js build fail if anything pulls this into browser code.

export type ProviderName = "gemini" | "openrouter";
export type ProviderConfig = { provider: ProviderName; apiKey: string; model: string };

const VARS = {
  gemini: { key: "GEMINI_API_KEY", model: "GEMINI_MODEL" },
  openrouter: { key: "OPENROUTER_API_KEY", model: "OPENROUTER_MODEL" },
} as const;

const PROVIDERS: readonly ProviderName[] = ["gemini", "openrouter"];

/** LLM_PROVIDER, defaulting to gemini. Returns null for an unknown value. */
export function providerName(): ProviderName | null {
  const raw = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();
  if (raw === "") return "gemini";
  return (PROVIDERS as readonly string[]).includes(raw) ? (raw as ProviderName) : null;
}

/**
 * Why the server can't run, or null if it can. Names variables only, never values,
 * e.g. "Server is missing OPENROUTER_API_KEY".
 */
export function configProblem(): string | null {
  const provider = providerName();
  if (!provider) return "Server has an unknown LLM_PROVIDER (use gemini or openrouter)";
  const names = VARS[provider];
  const missing = [names.key, names.model].filter((name) => !process.env[name]?.trim());
  return missing.length ? `Server is missing ${missing.join(" and ")}` : null;
}

/** The chosen provider's key and model. Server code only; never log or return it. */
export function providerConfig(): ProviderConfig | null {
  const provider = providerName();
  if (!provider || configProblem()) return null;
  const names = VARS[provider];
  return { provider, apiKey: process.env[names.key]!.trim(), model: process.env[names.model]!.trim() };
}

// Shapes of real keys, removed even if they aren't the configured ones.
const KEY_SHAPES: readonly RegExp[] = [
  /AIza[0-9A-Za-z_-]{30,}/g, // Google
  /sk-or-v1-[0-9A-Za-z]{20,}/g, // OpenRouter
  /sk-[A-Za-z0-9_-]{20,}/g, // other sk- style keys
  /Bearer\s+[^\s"',;]+/gi, // an Authorization header value
];

/**
 * Remove both configured keys, and anything shaped like a key, from text.
 * Every error message goes through this before it is logged or sent to the browser.
 */
export function redact(text: string): string {
  let out = String(text);
  for (const name of [VARS.gemini.key, VARS.openrouter.key]) {
    const value = process.env[name]?.trim();
    if (value && value.length >= 4) out = out.split(value).join("[redacted]");
  }
  for (const shape of KEY_SHAPES) out = out.replace(shape, "[redacted]");
  return out;
}
