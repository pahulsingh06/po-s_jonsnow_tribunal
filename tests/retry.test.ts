// Checks the retry policy in lib/retry.ts (SPEC §6: retry 503/429 up to 2 times).
// Fake attempts and a fake sleep, so no LLM calls and no real waiting.
// Run: npm test   (or: node tests/retry.test.ts)
import { describeFailure, withRetry, type Attempt } from "../lib/retry.ts";


/** Build an attempt function that returns the given results in order. */
function script(results: Array<Attempt<string>>) {
  let i = 0;
  return async () => results[Math.min(i++, results.length - 1)];
}
const ok = (value = "{}"): Attempt<string> => ({ ok: true, value });
const err = (status: number | undefined): Attempt<string> => ({ ok: false, status });

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  if (!cond) failures++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
}

async function run(results: Array<Attempt<string>>, signal?: AbortSignal) {
  const slept: number[] = [];
  const outcome = await withRetry(script(results), {
    signal,
    sleep: async (ms) => {
      slept.push(ms);
    },
  });
  return { outcome, slept };
}

{
  const { outcome, slept } = await run([ok()]);
  check("success first try: 1 attempt, no wait", outcome.ok && outcome.attempts === 1 && slept.length === 0);
}
{
  const { outcome, slept } = await run([err(503), ok()]);
  check("503 then success: 2 attempts, waited 2 s", outcome.ok && outcome.attempts === 2 && slept.join() === "2000");
}
{
  const { outcome, slept } = await run([err(429), err(503), ok()]);
  check("429, 503, success: 3 attempts, waited 2 s + 5 s", outcome.ok && outcome.attempts === 3 && slept.join() === "2000,5000");
}
{
  const seen: string[] = [];
  await withRetry(script([err(429), err(503), ok()]), {
    sleep: async () => {},
    onRetry: ({ status, retry, delayMs }) => seen.push(`${status}/${retry}/${delayMs}`),
  });
  check("onRetry reports each retry", seen.join() === "429/1/2000,503/2/5000", seen.join());
}
{
  const { outcome, slept } = await run([err(503), err(503), err(503), ok()]);
  check(
    "503 three times: fails after 3 attempts, never a 4th",
    !outcome.ok && outcome.attempts === 3 && slept.length === 2,
    outcome.ok ? "" : outcome.reason,
  );
  check(
    "  reason is readable",
    !outcome.ok && outcome.reason === "Provider overloaded (503) after 3 attempts",
  );
}
for (const status of [400, 403, 404, 500]) {
  const { outcome, slept } = await run([err(status), ok()]);
  check(`${status}: no retry`, !outcome.ok && outcome.attempts === 1 && slept.length === 0, outcome.ok ? "" : outcome.reason);
}
{
  const { outcome } = await run([err(undefined), ok()]);
  check("network error (no status): no retry", !outcome.ok && outcome.attempts === 1, outcome.ok ? "" : outcome.reason);
}
{
  const controller = new AbortController();
  let calls = 0;
  const outcome = await withRetry(
    async () => {
      calls++;
      return err(503);
    },
    { signal: controller.signal, sleep: async () => controller.abort() }, // the 60 s timeout fires during the wait
  );
  check("timeout during the wait: no further attempt", !outcome.ok && outcome.aborted && calls === 1);
}
check("429 reason", describeFailure(429, 3) === "Rate limit reached (429) after 3 attempts");
check("401 reason", describeFailure(401) === "API key rejected (401)");
check("404 reason", describeFailure(404) === "Model not found (404)");
check("no status reason", describeFailure(undefined) === "Could not reach the provider");
check("other 5xx reason", describeFailure(502) === "Provider server error (502)");

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
