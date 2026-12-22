// Retry policy for Gemini calls (SPEC §6): a temporary overload (503) or rate
// limit (429) is retried up to 2 times within the 60 s limit before the role
// fails. Every other error fails at once. Kept free of the SDK so it can be tested.

export const RETRY_STATUSES: readonly number[] = [503, 429];
/** Wait before retry 1 and retry 2. Two entries = at most 2 retries, 3 attempts. */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000];

export type Attempt<T> =
  | { ok: true; value: T }
  | { ok: false; status?: number; message: string };

export type RetryOutcome<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; reason: string; attempts: number; aborted: boolean };

export function isRetryable(status: number | undefined): boolean {
  return status !== undefined && RETRY_STATUSES.includes(status);
}

/**
 * Turn an SDK error message (often a JSON body) into one readable line, e.g.
 * "Gemini is overloaded (503 UNAVAILABLE) after 3 attempts: This model is ...".
 */
export function describeApiError(
  status: number | undefined,
  message: string,
  attempts = 1,
): string {
  let detail = message;
  let label = "";
  try {
    const inner = JSON.parse(message)?.error;
    if (inner && typeof inner.message === "string") {
      detail = inner.message;
      if (typeof inner.status === "string") label = inner.status;
    }
  } catch {
    // not JSON: keep the message as it is
  }
  const code = [status, label].filter((x) => x !== undefined && x !== "").join(" ");
  const tries = attempts > 1 ? ` after ${attempts} attempts` : "";
  if (status === 503) return `Gemini is overloaded (${code})${tries}: ${detail}`;
  if (status === 429) return `Gemini rate limit reached (${code})${tries}: ${detail}`;
  return code ? `API error (${code}): ${detail}` : `API error: ${detail}`;
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

/**
 * Run `attempt` until it succeeds, fails with a non-retryable error, the
 * retries run out, or `signal` aborts (the 60 s timeout).
 */
export async function withRetry<T>(
  attempt: () => Promise<Attempt<T>>,
  opts: {
    signal?: AbortSignal;
    delaysMs?: readonly number[];
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    /** Called before each wait, e.g. to log "503, retry 1 in 2 s". */
    onRetry?: (info: { status: number; retry: number; delayMs: number }) => void;
  } = {},
): Promise<RetryOutcome<T>> {
  const delays = opts.delaysMs ?? RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? defaultSleep;
  let attempts = 0;

  for (;;) {
    if (opts.signal?.aborted) {
      return { ok: false, reason: "Aborted", attempts, aborted: true };
    }
    attempts++;
    const result = await attempt();
    if (result.ok) return { ok: true, value: result.value, attempts };

    const retriesUsed = attempts - 1;
    if (!isRetryable(result.status) || retriesUsed >= delays.length) {
      const reason = describeApiError(result.status, result.message, attempts);
      return { ok: false, reason, attempts, aborted: false };
    }
    opts.onRetry?.({ status: result.status as number, retry: retriesUsed + 1, delayMs: delays[retriesUsed] });
    await sleep(delays[retriesUsed], opts.signal);
  }
}
