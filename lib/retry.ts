// Retry policy for LLM calls (SPEC §6): a temporary overload (503) or rate
// limit (429) is retried up to 2 times within the 60 s limit before the role
// fails. Every other error fails at once. Shared by both providers.
//
// Key safety: a failed attempt carries only an HTTP status code, never the
// provider's error text, and failure reasons are fixed messages built from
// that code. So no provider text (which could echo a key or a header) can
// reach the browser or the logs through this path.

export const RETRY_STATUSES: readonly number[] = [503, 429];
/** Wait before retry 1 and retry 2. Two entries = at most 2 retries, 3 attempts. */
export const RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000];

export type Attempt<T> = { ok: true; value: T } | { ok: false; status?: number };

export type RetryOutcome<T> =
  | { ok: true; value: T; attempts: number }
  | { ok: false; reason: string; status?: number; attempts: number; aborted: boolean };

export function isRetryable(status: number | undefined): boolean {
  return status !== undefined && RETRY_STATUSES.includes(status);
}

/** A fixed, human-readable reason for a failed request, from its status code only. */
export function describeFailure(status: number | undefined, attempts = 1): string {
  const tries = attempts > 1 ? ` after ${attempts} attempts` : "";
  if (status === undefined) return `Could not reach the provider${tries}`;
  let text: string;
  if (status === 401 || status === 403) text = "API key rejected";
  else if (status === 400) text = "Request rejected by the provider";
  else if (status === 402) text = "Provider account has no credit";
  else if (status === 404) text = "Model not found";
  else if (status === 408) text = "Provider timed out";
  else if (status === 429) text = "Rate limit reached";
  else if (status === 503) text = "Provider overloaded";
  else if (status >= 500) text = "Provider server error";
  else text = "Provider error";
  return `${text} (${status})${tries}`;
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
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
      return {
        ok: false,
        reason: describeFailure(result.status, attempts),
        status: result.status,
        attempts,
        aborted: false,
      };
    }
    opts.onRetry?.({ status: result.status as number, retry: retriesUsed + 1, delayMs: delays[retriesUsed] });
    await sleep(delays[retriesUsed], opts.signal);
  }
}
