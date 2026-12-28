// Step 4: lib/llm.ts picks the provider from LLM_PROVIDER (gemini by default).
// fetch is stubbed and records each request, so no real API calls are made.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const FAKE_GEMINI = "FAKE.gemini.key.switch";
const FAKE_OPENROUTER = "FAKE.openrouter.key.switch";
const ENV_NAMES = ["LLM_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL", "OPENROUTER_API_KEY", "OPENROUTER_MODEL"];
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;

type Sent = { url: string; headers: Headers; body: any };
let sent: Sent[] = [];
let reply: (call: number) => Response;

const VALID = JSON.stringify({ hello: "world" });
const geminiOk = () =>
  new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: VALID }] }, finishReason: "STOP" }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const openrouterOk = () =>
  new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: VALID }, finish_reason: "stop" }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const status = (code: number) =>
  new Response(JSON.stringify({ error: { code, message: "x" } }), { status: code, headers: { "Content-Type": "application/json" } });

let llm: typeof import("../lib/llm.ts");
let core: typeof import("../lib/llm-core.ts");

before(async () => {
  for (const n of ENV_NAMES) saved[n] = process.env[n];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const raw = init?.body ?? (input instanceof Request ? await input.text() : undefined);
    sent.push({ url, headers, body: typeof raw === "string" ? JSON.parse(raw) : raw });
    return reply(sent.length);
  }) as typeof fetch;
  llm = await import("../lib/llm.ts");
  core = await import("../lib/llm-core.ts");
  core.setTimingForTests({ timeoutMs: 2_000, retryDelaysMs: [1, 1] });
});

after(() => {
  globalThis.fetch = realFetch;
  core.setTimingForTests();
  for (const n of ENV_NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

function env(provider?: string) {
  for (const n of ENV_NAMES) delete process.env[n];
  if (provider !== undefined) process.env.LLM_PROVIDER = provider;
  process.env.GEMINI_API_KEY = FAKE_GEMINI;
  process.env.GEMINI_MODEL = "gemini-fake-model";
  process.env.OPENROUTER_API_KEY = FAKE_OPENROUTER;
  process.env.OPENROUTER_MODEL = "vendor/fake-model";
}

beforeEach(() => {
  sent = [];
});

const REQ = { system: "SYS", input: "IN", jsonSchema: { type: "object" } };

for (const [label, value] of [["unset", undefined], ["empty", ""], ["gemini", "gemini"], ["GEMINI", " GEMINI "]] as const) {
  test(`LLM_PROVIDER ${label} → Gemini`, async () => {
    env(value);
    reply = geminiOk;
    const result = await llm.callModel(REQ);
    assert.deepEqual(result, { ok: true, text: VALID });
    assert.equal(sent.length, 1);
    assert.match(sent[0].url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-fake-model:generateContent/);
    assert.equal(sent[0].headers.get("x-goog-api-key"), FAKE_GEMINI);
    assert.ok(!JSON.stringify(sent[0].body).includes(FAKE_OPENROUTER), "the other provider's key is never sent");
  });
}

for (const value of ["openrouter", "OpenRouter"]) {
  test(`LLM_PROVIDER ${value} → OpenRouter, with JSON output requested`, async () => {
    env(value);
    reply = openrouterOk;
    const result = await llm.callModel(REQ);
    assert.deepEqual(result, { ok: true, text: VALID });
    assert.equal(sent.length, 1);
    const s = sent[0];
    assert.equal(s.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(s.headers.get("authorization"), `Bearer ${FAKE_OPENROUTER}`);
    assert.equal(s.body.model, "vendor/fake-model");
    assert.deepEqual(s.body.messages, [
      { role: "system", content: "SYS" },
      { role: "user", content: "IN" },
    ]);
    assert.equal(s.body.response_format.type, "json_schema");
    assert.deepEqual(s.body.response_format.json_schema.schema, REQ.jsonSchema);
    assert.deepEqual(s.body.provider, { require_parameters: true });
    assert.ok(!JSON.stringify(s.body).includes(FAKE_GEMINI) && !JSON.stringify(s.body).includes(FAKE_OPENROUTER), "no key in the body");
  });
}

test("OpenRouter without a schema asks for json_object", async () => {
  env("openrouter");
  reply = openrouterOk;
  await llm.callModel({ system: "S", input: "I" });
  assert.deepEqual(sent[0].body.response_format, { type: "json_object" });
});

test("unknown LLM_PROVIDER: no request is made and the reason names the setting", async () => {
  env("claude");
  reply = geminiOk;
  const result = await llm.callModel(REQ);
  assert.equal(sent.length, 0);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /unknown LLM_PROVIDER/);
});

test("missing key for the chosen provider: no request, the other provider's key doesn't count", async () => {
  env("openrouter");
  delete process.env.OPENROUTER_API_KEY;
  const result = await llm.callModel(REQ);
  assert.equal(sent.length, 0);
  assert.deepEqual(result, { ok: false, reason: "Server is missing OPENROUTER_API_KEY" });
  env("gemini");
  delete process.env.GEMINI_MODEL;
  assert.deepEqual(await llm.callModel(REQ), { ok: false, reason: "Server is missing GEMINI_MODEL" });
});

for (const provider of ["gemini", "openrouter"]) {
  test(`${provider}: 503 and 429 are retried (3 attempts), 404 is not`, async () => {
    env(provider);
    const ok = provider === "gemini" ? geminiOk : openrouterOk;
    reply = (n) => (n < 3 ? status(n === 1 ? 503 : 429) : ok());
    assert.deepEqual(await llm.callModel(REQ), { ok: true, text: VALID });
    assert.equal(sent.length, 3);

    sent = [];
    reply = () => status(404);
    const r = await llm.callModel(REQ);
    assert.equal(sent.length, 1);
    assert.deepEqual(r, { ok: false, reason: "Model not found (404)", status: 404 });
  });
}

test("openrouter: an error inside a 200 response is a failure, and its code drives the retry", async () => {
  env("openrouter");
  reply = (n) =>
    n === 1
      ? new Response(JSON.stringify({ error: { code: 429, message: "slow down" } }), { status: 200 })
      : n === 2
        ? new Response(JSON.stringify({ choices: [{ message: { content: "" }, finish_reason: "error", error: { code: 503 } }] }), { status: 200 })
        : openrouterOk();
  assert.deepEqual(await llm.callModel(REQ), { ok: true, text: VALID });
  assert.equal(sent.length, 3);

  sent = [];
  reply = () => new Response(JSON.stringify({ error: { code: 401, message: "bad key" } }), { status: 200 });
  assert.deepEqual(await llm.callModel(REQ), { ok: false, reason: "API key rejected (401)", status: 401 });
  assert.equal(sent.length, 1);
});
