// Tribunal analysis: verdict stability, bias experiments and fact citations (SPEC §7, "Behind the Verdicts" tab).
//
// It talks to a running copy of the app over HTTP, so the API key stays inside the
// Next.js server: this script never reads .env.local or any key.
//
//   npm run dev                       (in another terminal)
//   npm run analysis                  (defaults: 5 standard runs, 3 per bias condition)
//   npm run analysis -- --runs 5 --bias-runs 3 --url http://localhost:3000
//   npm run analysis -- --crossed     (profile × model grid: 3 × 3, 1 run per cell,
//                                       one call at a time, 5 s apart, stops on a 429)
//
// 1. One full Tribunal run, so the 4 advocates' arguments are fixed for every judge call.
//    Holding the arguments fixed means any change in a verdict comes from the judge alone.
// 2. Each judge then rules again and again on those same arguments, on its own model:
//    "standard"  (normal order, names shown), to measure stability
//    "reversed"  (prosecution first), to test order bias
//    "anonymous" (names hidden, sides kept), to test speaker bias
// 3. Writes analysis/report.json, which the "Behind the Verdicts" tab shows.
//
// Verdicts are recorded per judge and never combined across judges.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const JUDGES = ["judgeA", "judgeB", "judgeC"];
const ADVOCATES = ["jon", "tyrion", "daenerys", "greyworm"];

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const BASE = option("url", "http://localhost:3000").replace(/\/$/, "");
const RUNS = Math.max(1, Number(option("runs", "5")));
const BIAS_RUNS = Math.max(1, Number(option("bias-runs", "3")));
const CROSSED = process.argv.includes("--crossed");
const CROSSED_RUNS = Math.max(1, Number(option("cell-runs", "1")));
const PAUSE_MS = Number(option("pause-ms", CROSSED ? "5000" : "1500")); // gentle on free-tier rate limits

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => process.stdout.write(text + "\n");

/** One full run through /api/tribunal; returns the result events by role. */
async function fullRun(chargeSheet) {
  const res = await fetch(`${BASE}/api/tribunal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chargeSheet }),
  });
  if (!res.ok) throw new Error(`/api/tribunal answered HTTP ${res.status}: ${(await res.json().catch(() => ({}))).error ?? ""}`);
  const results = {};
  for (const line of (await res.text()).split("\n")) {
    if (!line.trim()) continue;
    const event = JSON.parse(line);
    if (event.type === "result") results[event.role] = { result: event.result, model: event.model };
  }
  return results;
}

/** One judge call through /api/tribunal/judge. */
async function judgeOnce(chargeSheet, judge, advocates, variant) {
  const res = await fetch(`${BASE}/api/tribunal/judge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chargeSheet, judge, advocates, variant }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.result) return { result: { status: "failed", reason: body.error ?? `HTTP ${res.status}` } };
  return { result: body.result, model: body.model };
}

/** What the report keeps from one ruling: the verdict and the facts each reason cited, or why it failed. */
function summarise({ result, model }) {
  if (result.status !== "done") return { status: "failed", reason: result.reason, model };
  return {
    status: "done",
    model,
    verdict: result.data.verdict,
    main_principle: result.data.main_principle,
    reasonFacts: result.data.reasons.map((r) => r.facts),
    doubt: result.data.doubt,
  };
}

/** One advocate call through /api/tribunal/advocate. */
async function advocateOnce(chargeSheet, advocate) {
  const res = await fetch(`${BASE}/api/tribunal/advocate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chargeSheet, advocate }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.result) return { result: { status: "failed", reason: body.error ?? `HTTP ${res.status}` } };
  return { result: body.result, model: body.model };
}

const is429 = (r) => r.result.status !== "done" && /\(429\)/.test(r.result.reason ?? "");

/**
 * --crossed: the profile × model grid. Every judge profile on every judge model
 * (3 × 3), on ONE set of advocate arguments, so profile and model can be told apart.
 * Strictly one call at a time, PAUSE_MS apart; stops and saves on the first 429.
 * Adds report.crossed to analysis/report.json and keeps everything else in it.
 */
async function crossed() {
  const reportPath = path.join(ROOT, "analysis", "report.json");
  const report = JSON.parse(await readFile(reportPath, "utf-8"));
  const chargeSheet = await readFile(path.join(ROOT, "prompts", "charge-sheet.md"), "utf-8");
  const out = {
    generatedAt: new Date().toISOString(),
    runsPerCell: CROSSED_RUNS,
    pauseMs: PAUSE_MS,
    note: "All 9 cells use the same 4 advocate arguments (saved below). Rows are judge profiles, columns are the judge models.",
    stoppedEarly: null,
    advocateModel: undefined,
    advocates: null,
    models: {},
    cells: Object.fromEntries(JUDGES.map((p) => [p, Object.fromEntries(JUDGES.map((m) => [m, []]))])),
  };
  const save = async () => {
    report.crossed = out;
    await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
    say("Saved analysis/report.json (crossed)");
  };

  say(`Profile × model grid against ${BASE}: ${CROSSED_RUNS} run(s) per cell, ${PAUSE_MS / 1000} s between calls, one at a time.`);
  const advocates = {};
  for (const id of ADVOCATES) {
    await sleep(PAUSE_MS);
    let r = await advocateOnce(chargeSheet, id);
    say(`  advocate ${id}: ${r.result.status === "done" ? "done" : `FAILED (${r.result.reason})`}`);
    if (is429(r)) {
      out.stoppedEarly = `429 on advocate ${id}`;
      return save();
    }
    if (r.result.status !== "done") {
      await sleep(PAUSE_MS);
      r = await advocateOnce(chargeSheet, id); // one more try for a 503 or a rejected reply
      say(`  advocate ${id} (again): ${r.result.status === "done" ? "done" : `FAILED (${r.result.reason})`}`);
      if (r.result.status !== "done") {
        out.stoppedEarly = `advocate ${id} failed: ${r.result.reason}`;
        return save();
      }
    }
    advocates[id] = r.result.data;
    out.advocateModel ??= r.model;
  }
  out.advocates = advocates;

  for (let run = 0; run < CROSSED_RUNS; run++) {
    for (const profile of JUDGES) {
      for (const slot of JUDGES) {
        await sleep(PAUSE_MS);
        const res = await fetch(`${BASE}/api/tribunal/judge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chargeSheet, judge: profile, advocates, modelSlot: slot }),
        });
        const body = await res.json().catch(() => ({}));
        const answer = !res.ok || !body.result ? { result: { status: "failed", reason: body.error ?? `HTTP ${res.status}` } } : body;
        const ruling = summarise(answer);
        out.cells[profile][slot].push(ruling);
        if (ruling.model) out.models[slot] = ruling.model;
        say(`  ${profile} profile on ${slot}'s model: ${ruling.status === "done" ? ruling.verdict : `FAILED (${ruling.reason})`}`);
        if (is429(answer)) {
          out.stoppedEarly = `429 on ${profile} profile with ${slot}'s model`;
          return save();
        }
      }
    }
  }
  return save();
}

async function main() {
  const chargeSheet = await readFile(path.join(ROOT, "prompts", "charge-sheet.md"), "utf-8");
  say(`Tribunal analysis against ${BASE}: ${RUNS} standard runs and ${BIAS_RUNS} per bias condition, per judge.`);

  // 1. Advocates: up to 3 tries to get all 4 arguments.
  let first;
  for (let attempt = 1; attempt <= 3; attempt++) {
    say(`Full run ${attempt}…`);
    first = await fullRun(chargeSheet);
    if (ADVOCATES.every((id) => first[id]?.result.status === "done")) break;
    const failed = ADVOCATES.filter((id) => first[id]?.result.status !== "done");
    say(`  advocates failed: ${failed.map((id) => `${id} (${first[id]?.result.reason ?? "no result"})`).join(", ")}`);
    first = undefined;
    await sleep(5000);
  }
  if (!first) throw new Error("Could not get all 4 advocates' arguments after 3 full runs.");
  const advocates = Object.fromEntries(ADVOCATES.map((id) => [id, first[id].result.data]));

  // 2. Judges in parallel with each other (separate models, separate quotas),
  //    one call at a time within a judge. The full run's ruling is standard run 1.
  const conditions = [
    ["standard", RUNS - 1],
    ["reversed", BIAS_RUNS],
    ["anonymous", BIAS_RUNS],
  ];
  const judges = {};
  await Promise.all(
    JUDGES.map(async (judge) => {
      const out = { model: first[judge]?.model, standard: [summarise(first[judge])], reversed: [], anonymous: [] };
      for (const [variant, count] of conditions) {
        for (let i = 0; i < count; i++) {
          await sleep(PAUSE_MS);
          const ruling = summarise(await judgeOnce(chargeSheet, judge, advocates, variant));
          out[variant].push(ruling);
          out.model ??= ruling.model;
          say(`  ${judge} ${variant} ${out[variant].length}: ${ruling.status === "done" ? ruling.verdict : `FAILED (${ruling.reason})`}`);
        }
      }
      judges[judge] = out;
    }),
  );

  const facts = [];
  {
    const lines = chargeSheet.split(/\r?\n/);
    const start = lines.findIndex((l) => /^#{1,6}\s*Agreed factual record\b/i.test(l.trim()));
    for (const raw of lines.slice(start + 1)) {
      const line = raw.trim();
      if (/^#{1,6}\s/.test(line)) break;
      const m = /^[-*•]\s+(.+)$/.exec(line);
      if (m) facts.push({ id: `F${facts.length + 1}`, text: m[1].trim() });
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    case: "TRB-JS-001",
    method: {
      standardRuns: RUNS,
      biasRunsPerCondition: BIAS_RUNS,
      note: "All judge calls use the same 4 advocate arguments from one full run, so a change in verdict comes from the judge, not from new arguments.",
    },
    advocateModel: first.jon?.model,
    advocatePositions: Object.fromEntries(ADVOCATES.map((id) => [id, advocates[id].position])),
    facts,
    judges,
  };
  await mkdir(path.join(ROOT, "analysis"), { recursive: true });
  await writeFile(path.join(ROOT, "analysis", "report.json"), JSON.stringify(report, null, 2) + "\n");
  say("Wrote analysis/report.json");
}

(CROSSED ? crossed() : main()).catch((err) => {
  say(`Analysis failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
