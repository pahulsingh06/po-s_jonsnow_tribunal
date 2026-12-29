// Each judge has its own Gemini model (SPEC §3), and a failed judge can be tried
// again on its own (SPEC §5). Fake key, fetch stubbed: no real API calls.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const ENV_NAMES = ["GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_MODEL_JUDGE_A", "GEMINI_MODEL_JUDGE_B", "GEMINI_MODEL_JUDGE_C"];
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const realError = console.error;

/** Model IDs seen in request URLs, e.g. ".../models/model-a:generateContent". */
let modelsCalled: string[] = [];

const advocateJson = {
  position: "p",
  argument: ["a", "b", "c"],
  strongest_point_against: { objection: "o", answer: "a" },
  doubt: "d",
  closing: "c",
};
const judgeJson = (verdict: string) => ({
  verdict,
  main_principle: "A person may not be killed merely as a means to an end.",
  reasons: [
    { text: "r1", facts: ["F2"] },
    { text: "r2", facts: ["F6"] },
  ],
  strongest_objection: { objection: "o", answer: "a" },
  doubt: "d",
});

const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input instanceof Request ? input.url : input);
  const model = /models\/([^:/?]+):generateContent/.exec(url)?.[1] ?? "?";
  modelsCalled.push(model);
  const body = typeof init?.body === "string" ? init.body : "";
  const isJudge = body.includes("main_principle"); // only the judge schema has it
  const text = JSON.stringify(isJudge ? judgeJson(model === "model-c" ? "JUSTIFIED" : "NOT JUSTIFIED") : advocateJson);
  return new Response(
    JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
};

let route: typeof import("../app/api/tribunal/route.ts");
let judgeRoute: typeof import("../app/api/tribunal/judge/route.ts");
let advocateRoute: typeof import("../app/api/tribunal/advocate/route.ts");

before(async () => {
  for (const n of ENV_NAMES) saved[n] = process.env[n];
  globalThis.fetch = fakeFetch as typeof fetch;
  console.error = () => {};
  route = await import("../app/api/tribunal/route.ts");
  judgeRoute = await import("../app/api/tribunal/judge/route.ts");
  advocateRoute = await import("../app/api/tribunal/advocate/route.ts");
});
after(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  for (const n of ENV_NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});
beforeEach(() => {
  modelsCalled = [];
  process.env.GEMINI_API_KEY = "FAKE.gemini.key.models";
  process.env.GEMINI_MODEL = "model-adv";
  process.env.GEMINI_MODEL_JUDGE_A = "model-a";
  process.env.GEMINI_MODEL_JUDGE_B = "model-b";
  process.env.GEMINI_MODEL_JUDGE_C = "model-c";
});

const chargeSheet = () => readFile(path.join(process.cwd(), "prompts", "charge-sheet.md"), "utf-8");

async function events(): Promise<Array<Record<string, any>>> {
  const res = await route.POST(
    new Request("http://x/api/tribunal", { method: "POST", body: JSON.stringify({ chargeSheet: await chargeSheet() }) }),
  );
  return (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
}

test("advocates use GEMINI_MODEL and each judge uses its own model, shown on its result", async () => {
  const ev = await events();
  const results = Object.fromEntries(ev.filter((e) => e.type === "result").map((e) => [e.role, e]));
  for (const id of ["jon", "tyrion", "daenerys", "greyworm"]) assert.equal(results[id].model, "model-adv");
  assert.equal(results.judgeA.model, "model-a");
  assert.equal(results.judgeB.model, "model-b");
  assert.equal(results.judgeC.model, "model-c");
  assert.equal(modelsCalled.filter((m) => m === "model-adv").length, 4);
  for (const m of ["model-a", "model-b", "model-c"]) assert.equal(modelsCalled.filter((x) => x === m).length, 1);
});

test("a judge without its model variable fails with a clear message and borrows no other model", async () => {
  delete process.env.GEMINI_MODEL_JUDGE_B;
  const ev = await events();
  const b = ev.find((e) => e.type === "result" && e.role === "judgeB")!;
  assert.deepEqual(b.result, { status: "failed", reason: "Server is missing GEMINI_MODEL_JUDGE_B" });
  assert.equal(modelsCalled.length, 6, "4 advocates + judges A and C only");
  for (const id of ["judgeA", "judgeC"]) {
    assert.equal(ev.find((e) => e.type === "result" && e.role === id)!.result.status, "done");
  }
});

async function retry(body: unknown) {
  const res = await judgeRoute.POST(new Request("http://x/api/tribunal/judge", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}

const fourArguments = () => Object.fromEntries(["jon", "tyrion", "daenerys", "greyworm"].map((id) => [id, advocateJson]));

test("try again: runs only that judge, on its own model, with the same 4 arguments", async () => {
  const { status, body } = await retry({ chargeSheet: await chargeSheet(), judge: "judgeC", advocates: fourArguments() });
  assert.equal(status, 200);
  assert.equal(body.result.status, "done");
  assert.equal(body.result.data.verdict, "JUSTIFIED");
  assert.equal(body.model, "model-c");
  assert.deepEqual(modelsCalled, ["model-c"]);
});

test("try again: still missing the model gives the same clear failure", async () => {
  delete process.env.GEMINI_MODEL_JUDGE_A;
  const { body } = await retry({ chargeSheet: await chargeSheet(), judge: "judgeA", advocates: fourArguments() });
  assert.deepEqual(body.result, { status: "failed", reason: "Server is missing GEMINI_MODEL_JUDGE_A" });
  assert.equal(modelsCalled.length, 0);
});

test("try again: arguments are validated again, and unknown judges are refused", async () => {
  const bad = fourArguments();
  (bad as Record<string, unknown>).tyrion = { ...advocateJson, argument: ["only one"] };
  let r = await retry({ chargeSheet: await chargeSheet(), judge: "judgeA", advocates: bad });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Tyrion Lannister argument is missing or invalid/);
  r = await retry({ chargeSheet: await chargeSheet(), judge: "judgeZ", advocates: fourArguments() });
  assert.equal(r.status, 400);
  r = await retry({ chargeSheet: "no facts here", judge: "judgeA", advocates: fourArguments() });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Agreed factual record/);
  assert.equal(modelsCalled.length, 0);
});

async function retryAdvocate(body: unknown) {
  const res = await advocateRoute.POST(new Request("http://x/api/tribunal/advocate", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}

test("advocate try again: one call, on GEMINI_MODEL, with only that advocate's profile", async () => {
  const sent: string[] = [];
  const inner = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(typeof init?.body === "string" ? init.body : "");
    return inner(input, init);
  }) as typeof fetch;
  try {
    const { status, body } = await retryAdvocate({ chargeSheet: await chargeSheet(), advocate: "tyrion" });
    assert.equal(status, 200);
    assert.equal(body.result.status, "done");
    assert.deepEqual(body.result.data, advocateJson);
    assert.equal(body.model, "model-adv");
  } finally {
    globalThis.fetch = inner;
  }
  assert.deepEqual(modelsCalled, ["model-adv"]);
  const tyrion = await readFile(path.join(process.cwd(), "prompts", "advocates", "tyrion.md"), "utf-8");
  const jon = await readFile(path.join(process.cwd(), "prompts", "advocates", "jon-snow.md"), "utf-8");
  const firstLine = (t: string) => t.split(/\r?\n/).find((l) => l.startsWith("# "))!;
  assert.equal(sent.length, 1);
  assert.ok(sent[0].includes(JSON.stringify(firstLine(tyrion)).slice(1, -1)), "Tyrion's own profile is sent");
  assert.ok(!sent[0].includes(JSON.stringify(firstLine(jon)).slice(1, -1)), "no other advocate's profile");
});

test("advocate try again: unknown advocates and sheets without facts are refused, with no call", async () => {
  let r = await retryAdvocate({ chargeSheet: await chargeSheet(), advocate: "littlefinger" });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "Unknown advocate");
  r = await retryAdvocate({ chargeSheet: "no facts here", advocate: "jon" });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Agreed factual record/);
  assert.equal(modelsCalled.length, 0);
});

test("advocate try again: a reply that breaks SPEC §6 is FAILED, never a result", async () => {
  const inner = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ ...advocateJson, argument: ["one"] }) }] }, finishReason: "STOP" }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
  try {
    const { body } = await retryAdvocate({ chargeSheet: await chargeSheet(), advocate: "jon" });
    assert.equal(body.result.status, "failed");
    assert.match(body.result.reason, /exactly 3 are required/);
  } finally {
    globalThis.fetch = inner;
  }
});

test("profile × model grid: modelSlot runs a judge's profile on another configured judge model only", async () => {
  const sheet = await chargeSheet();
  const { body } = await retry({ chargeSheet: sheet, judge: "judgeA", advocates: fourArguments(), modelSlot: "judgeC" });
  assert.equal(body.result.status, "done");
  assert.equal(body.model, "model-c");
  assert.deepEqual(modelsCalled, ["model-c"]);
  for (const bad of ["gemini-pro", "advocates", 42]) {
    const r = await retry({ chargeSheet: sheet, judge: "judgeA", advocates: fourArguments(), modelSlot: bad });
    assert.equal(r.status, 400, String(bad));
    assert.equal(r.body.error, "Unknown model slot");
  }
  assert.equal(modelsCalled.length, 1, "refused slots make no call");
});
