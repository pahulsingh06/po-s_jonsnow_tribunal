/**
 * A model ID is not secret, and the page shows it on each card. It still only
 * leaves the server if it looks like a model ID (letters, digits, . _ - : /).
 */
export function safeModel(model: unknown): string | undefined {
  return typeof model === "string" && /^[A-Za-z0-9._:\/-]{1,80}$/.test(model) ? model : undefined;
}
