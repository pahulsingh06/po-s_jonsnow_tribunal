import "server-only";
import { RETRY_DELAYS_MS, withRetry, type Attempt } from "./retry.ts";
import { redact, type ModelSlot } from "./secrets.ts";

// The call policy shared by every provider (SPEC §6): 60 s timeout covering all
// attempts, retry on 429/503 only, and fixed failure reasons. Providers only
// implement one request; they never build reasons or log on their own.

export type LlmRequest = { system: string; input: string; jsonSchema?: unknown; slot?: ModelSlot };
export type LlmResult = { ok: true; text: string } | { ok: false; reason: string; status?: number };
export type ProviderReply = { text?: string; finish?: string };
export type ProviderAttempt = (signal: AbortSignal) => Promise<Attempt<ProviderReply>>;

export type Timing = { timeoutMs: number; retryDelaysMs: readonly number[] };
const DEFAULT_TIMING: Timing = { timeoutMs: 60_000, retryDelaysMs: RETRY_DELAYS_MS };
let timing: Timing = DEFAULT_TIMING;

/** Tests only: shorten the timeout and retry waits. Pass nothing to restore the SPEC values. */
export function setTimingForTests(next?: Partial<Timing>): void {
  timing = next ? { ...DEFAULT_TIMING, ...next } : DEFAULT_TIMING;
}

/** Logs carry a provider label, status codes and attempt numbers only. */
function log(level: "warn" | "error", message: string): void {
  console[level](redact(`[llm] ${message}`));
}

export async function callWithPolicy(label: string, attempt: ProviderAttempt): Promise<LlmResult> {
  const controller = new AbortController();
  const timedOut: LlmResult = { ok: false, reason: `Timed out after ${timing.timeoutMs / 1000} s` };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<LlmResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(timedOut);
    }, timing.timeoutMs); // covers all attempts and waits together
  });

  const call = (async (): Promise<LlmResult> => {
    const outcome = await withRetry(
      async () => {
        try {
          return await attempt(controller.signal);
        } catch {
          return { ok: false }; // never look at the error's text
        }
      },
      {
        signal: controller.signal,
        delaysMs: timing.retryDelaysMs,
        onRetry: ({ status, retry, delayMs }) => log("warn", `${label} ${status}, retry ${retry} in ${delayMs / 1000} s`),
      },
    );
    if (controller.signal.aborted) return timedOut;
    if (!outcome.ok) {
      log("error", `${label} request failed: ${outcome.status ?? "no status"} (attempts: ${outcome.attempts})`);
      return { ok: false, reason: redact(outcome.reason), status: outcome.status };
    }
    const { text, finish } = outcome.value;
    if (!text || !text.trim()) {
      // finish is a provider enum like STOP or SAFETY; show it only if it looks like one
      const safeFinish = finish && /^[A-Za-z_]{1,32}$/.test(finish) ? ` (finish reason: ${finish})` : "";
      return { ok: false, reason: `Empty reply from the model${safeFinish}` };
    }
    return { ok: true, text };
  })();

  try {
    const result = await Promise.race([call, timeout]);
    if (result === timedOut) log("error", `${label} timed out after ${timing.timeoutMs / 1000} s`);
    return result;
  } finally {
    clearTimeout(timer);
  }
}
