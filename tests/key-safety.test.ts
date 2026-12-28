// Structural key-safety tests (DECISIONS.md: "Key security is structural, not prompt-based").
// Fake keys only; fetch is stubbed, so no real API calls are made.
// Every error path is forced and the fake key must appear in NO response,
// reason or log line. Run: npm test (uses --conditions=react-server for server-only).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

// Fake keys: distinctive, but deliberately not shaped like real keys (so the
// pre-commit secret check doesn't flag this file).
const FAKE_GEMINI = "FAKE.gemini.key.7f3a9c";
const FAKE_OPENROUTER = "FAKE.openrouter.key.41d2e8";
const FAKES = [FAKE_GEMINI, FAKE_OPENROUTER];

const ENV_NAMES = ["LLM_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL", "OPENROUTER_API_KEY", "OPENROUTER_MODEL"];
const savedEnv: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

// ---- capture every log line -------------------------------------------------
const logs: string[] = [];
const realConsole = { log: console.log, info: console.info, warn: console.warn, error: console.error };
function captureConsole() {
  for (const level of ["log", "info", "warn", "error"] as const) {
    console[level] = (...args: unknown[]) => {
      logs.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a) ?? String(a))).join(" "));
    };
  }
}
function restoreConsole() {
  Object.assign(console, realConsole);
}

// ---- a fetch stub that echoes the key back in every error ----------------------
type Scenario = "ok" | "badjson" | "empty" | "error200" | 400 | 401 | 403 | 404 | 429 | 500 | 503 | "timeout" | "network";
let scenario: Scenario = "ok";
let keysSeenInRequests = 0;

function keyFrom(input: RequestInfo | URL, init?: RequestInit): string {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const fromHeader = headers.get("x-goog-api-key") ?? headers.get("authorization") ?? "";
  return `${String(input instanceof Request ? input.url : input)} ${fromHeader}`;
}

function geminiBody(text: string) {
  return { candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] };
}
function openrouterBody(text: string) {
  return { choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }] };
}

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const sent = keyFrom(input, init);
  if (FAKES.some((k) => sent.includes(k))) keysSeenInRequests++;
  const isOpenRouter = sent.includes("openrouter");
  const leak = `key=${FAKE_GEMINI} auth=Bearer ${FAKE_OPENROUTER} request=${sent}`;
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);

  if (scenario === "timeout") {
    return new Promise<Response>((_, reject) => {
      signal?.addEventListener("abort", () => reject(new Error(`aborted while sending ${leak}`)), { once: true });
    });
  }
  if (scenario === "network") throw new TypeError(`fetch failed: ${leak}`);
  if (typeof scenario === "number") {
    return new Response(JSON.stringify({ error: { code: scenario, message: `Error for ${leak}`, status: "ERR" } }), {
      status: scenario,
      headers: { "Content-Type": "application/json", "x-echo": leak },
    });
  }
  if (scenario === "error200") {
    // OpenRouter can report an error inside a 200 response (docs: api-reference/errors).
    const err = { error: { code: 503, message: `Error for ${leak}`, metadata: { headers: leak } } };
    return new Response(JSON.stringify(err), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  const text = scenario === "badjson" ? `not json, but here is ${leak}` : scenario === "empty" ? "" : "{}";
  const body = isOpenRouter ? openrouterBody(text) : geminiBody(text);
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
};

function assertNoKey(where: string, text: string) {
  for (const key of FAKES) assert.ok(!text.includes(key), `fake key found in ${where}: ${text.slice(0, 200)}`);
}

// ---- setup --------------------------------------------------------------------
type Mods = {
  llm: typeof import("../lib/llm.ts");
  core: typeof import("../lib/llm-core.ts");
  secrets: typeof import("../lib/secrets.ts");
  route: typeof import("../app/api/tribunal/route.ts");
};
let m: Mods;

before(async () => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  globalThis.fetch = fakeFetch as typeof fetch;
  m = {
    llm: await import("../lib/llm.ts"),
    core: await import("../lib/llm-core.ts"),
    secrets: await import("../lib/secrets.ts"),
    route: await import("../app/api/tribunal/route.ts"),
  };
  m.core.setTimingForTests({ timeoutMs: 300, retryDelaysMs: [5, 5] });
});

after(() => {
  globalThis.fetch = realFetch;
  restoreConsole();
  m.core.setTimingForTests();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

function useProvider(provider: "gemini" | "openrouter" | undefined) {
  for (const name of ENV_NAMES) delete process.env[name];
  if (provider) process.env.LLM_PROVIDER = provider;
  process.env.GEMINI_API_KEY = FAKE_GEMINI;
  process.env.GEMINI_MODEL = "fake-gemini-model";
  process.env.OPENROUTER_API_KEY = FAKE_OPENROUTER;
  process.env.OPENROUTER_MODEL = "fake/openrouter-model";
}

beforeEach(() => {
  logs.length = 0;
  keysSeenInRequests = 0;
  scenario = "ok";
});

const ERROR_PATHS: Array<{ scenario: Scenario; reason: RegExp }> = [
  { scenario: 401, reason: /^API key rejected \(401\)$/ },
  { scenario: 403, reason: /^API key rejected \(403\)$/ },
  { scenario: 400, reason: /^Request rejected by the provider \(400\)$/ },
  { scenario: 404, reason: /^Model not found \(404\)$/ },
  { scenario: 429, reason: /^Rate limit reached \(429\) after 3 attempts$/ },
  { scenario: 503, reason: /^Provider overloaded \(503\) after 3 attempts$/ },
  { scenario: 500, reason: /^Provider server error \(500\)$/ },
  { scenario: "timeout", reason: /^Timed out after 0.3 s$/ },
  { scenario: "network", reason: /^Could not reach the provider$/ },
  { scenario: "empty", reason: /^Empty reply from the model/ },
];
// OpenRouter only: an error object inside an HTTP 200 body is still a failure (and retried if 503).
const OPENROUTER_ONLY: Array<{ scenario: Scenario; reason: RegExp }> = [
  { scenario: "error200", reason: /^Provider overloaded \(503\) after 3 attempts$/ },
];
const pathsFor = (provider: string) => (provider === "openrouter" ? [...ERROR_PATHS, ...OPENROUTER_ONLY] : ERROR_PATHS);

// Both providers go through every error path.
export const PROVIDERS_UNDER_TEST: Array<"gemini" | "openrouter"> = ["gemini", "openrouter"];

for (const provider of PROVIDERS_UNDER_TEST) {
  test(`${provider}: every error path gives a fixed reason with no key, and logs carry no key`, async () => {
    useProvider(provider);
    captureConsole();
    try {
      for (const path of pathsFor(provider)) {
        scenario = path.scenario;
        const result = await m.llm.callModel({ system: "SYSTEM-PROMPT-TEXT", input: "INPUT-TEXT" });
        assert.equal(result.ok, false, `${provider} ${path.scenario} should fail`);
        if (!result.ok) {
          assert.match(result.reason, path.reason, `${provider} ${path.scenario}`);
          assertNoKey(`${provider} ${path.scenario} reason`, JSON.stringify(result));
        }
      }
    } finally {
      restoreConsole();
    }
    assert.ok(keysSeenInRequests > 0, "the stub never saw the fake key, so the test proves nothing");
    for (const line of logs) {
      assertNoKey("log", line);
      assert.ok(!line.includes("SYSTEM-PROMPT-TEXT") && !line.includes("INPUT-TEXT"), `prompt in log: ${line}`);
      assert.ok(!/authorization|x-goog-api-key|bearer/i.test(line), `header in log: ${line}`);
    }
    assert.ok(logs.some((l) => /\[llm\] \w+ 503, retry 1/.test(l)), "retries are logged with the status code");
  });

  test(`${provider}: bad JSON from the model fails validation through the route, with no key in the stream`, async () => {
    useProvider(provider);
    scenario = "badjson";
    const body = await runRoute();
    assert.ok(body.includes('"Reply is not valid JSON"'), body.slice(0, 300));
    assertNoKey("route stream (bad JSON)", body);
  });

  test(`${provider}: the API route stream has no key and no provider text on every error path`, async () => {
    useProvider(provider);
    captureConsole();
    try {
      for (const path of pathsFor(provider)) {
        scenario = path.scenario;
        const body = await runRoute();
        assertNoKey(`route stream (${path.scenario})`, body);
        assert.ok(!body.includes("Error for"), "provider error text reached the browser");
        assert.ok(!/request=|x-echo|authorization|bearer/i.test(body), "request details reached the browser");
        const events = body.trim().split("\n").map((l) => JSON.parse(l));
        assert.equal(events.at(-1).type, "end");
        const advocateResults = events.filter((e) => e.type === "result" && e.result.status === "failed");
        assert.equal(advocateResults.length, 4, `all 4 advocates fail on ${path.scenario}`);
        for (const e of advocateResults) assert.match(e.result.reason, path.reason);
        // Only results and reasons leave the server: no extra fields on failures.
        for (const e of advocateResults) assert.deepEqual(Object.keys(e.result).sort(), ["reason", "status"]);
      }
    } finally {
      restoreConsole();
    }
    for (const line of logs) assertNoKey("log", line);
  });
}

async function runRoute(): Promise<string> {
  const chargeSheet = await readFile(path.join(process.cwd(), "prompts", "charge-sheet.md"), "utf-8");
  const res = await m.route.POST(
    new Request("http://localhost/api/tribunal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chargeSheet }),
    }),
  );
  return await res.text();
}

test("missing or unknown provider settings: the error names variables, never values", async () => {
  useProvider("gemini");
  delete process.env.GEMINI_MODEL;
  let res = await m.route.POST(new Request("http://x/api/tribunal", { method: "POST", body: "{}" }));
  let text = await res.text();
  assert.equal(res.status, 500);
  assert.equal(JSON.parse(text).error, "Server is missing GEMINI_MODEL");
  assertNoKey("missing-model error", text);

  useProvider("openrouter");
  delete process.env.OPENROUTER_API_KEY;
  res = await m.route.POST(new Request("http://x/api/tribunal", { method: "POST", body: "{}" }));
  text = await res.text();
  assert.equal(JSON.parse(text).error, "Server is missing OPENROUTER_API_KEY");
  assertNoKey("missing-key error", text);

  useProvider("gemini");
  process.env.LLM_PROVIDER = "claude-please";
  res = await m.route.POST(new Request("http://x/api/tribunal", { method: "POST", body: "{}" }));
  text = await res.text();
  assert.match(JSON.parse(text).error, /unknown LLM_PROVIDER/);
  assert.ok(!text.includes("claude-please"), "the unknown value itself is not echoed");
});

test("redact() removes both configured keys and anything shaped like a key", () => {
  useProvider("gemini");
  const { redact } = m.secrets;
  const googleShaped = "AIza" + "B".repeat(35);
  const openrouterShaped = "sk-or-v1-" + "a".repeat(64);
  const out = redact(
    `a ${FAKE_GEMINI} b ${FAKE_OPENROUTER} c ${googleShaped} d ${openrouterShaped} e Authorization: Bearer xyz.123`,
  );
  for (const s of [FAKE_GEMINI, FAKE_OPENROUTER, googleShaped, openrouterShaped, "xyz.123"]) {
    assert.ok(!out.includes(s), `redact left ${s.slice(0, 12)}…`);
  }
  assert.ok(out.startsWith("a [redacted] b [redacted] c [redacted] d [redacted]"));
});

// ---- structure ------------------------------------------------------------------
async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("only lib/secrets.ts reads process.env (app/ and lib/)", async () => {
  const files = [...(await sourceFiles("app")), ...(await sourceFiles("lib"))];
  const readers: string[] = [];
  for (const file of files) {
    if ((await readFile(file, "utf-8")).includes("process.env")) readers.push(file.replace(/\\/g, "/"));
  }
  assert.deepEqual(readers, ["lib/secrets.ts"]);
});

test("modules that handle keys are server-only", async () => {
  for (const file of ["lib/secrets.ts", "lib/llm.ts", "lib/llm-core.ts", "lib/gemini.ts", "lib/openrouter.ts"]) {
    const first = (await readFile(file, "utf-8")).split(/\r?\n/).find((l) => l.trim() && !l.startsWith("//"));
    assert.equal(first, 'import "server-only";', `${file} must start with import "server-only"`);
  }
});

test("client code never imports the key modules", async () => {
  for (const file of await sourceFiles("app")) {
    const text = await readFile(file, "utf-8");
    if (!text.includes('"use client"')) continue;
    assert.ok(!/lib\/(secrets|llm|llm-core|gemini|openrouter)/.test(text), `${file} imports a key module`);
  }
});
