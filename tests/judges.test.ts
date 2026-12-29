// Step 4 checks (SPEC §5): the 3 judges run in parallel, only after all 4 advocates
// succeed, each with its own profile + the 4 arguments, and NO judge prompt ever
// contains another judge's output. Real prompt files, fake model, no LLM calls.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ADVOCATES, FILES, JUDGES, NOT_RUN_REASON, type JudgeId } from "../lib/roles.ts";
import { buildJudgePrompt, runTribunal, type CallModel, type TribunalEvent } from "../lib/tribunal.ts";
import { ADVOCATE_SCHEMA, JUDGE_SCHEMA } from "../lib/validate.ts";

const loadPrompt = (file: string) => readFile(path.join(process.cwd(), "prompts", file), "utf-8");
const CHARGE_SHEET = "THE-CHARGE-SHEET\n\n## Agreed factual record\n\n- Fact one.\n\n- Fact two.\n\n## Open questions\n\n- Not a fact.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ownText(profile: string): string {
  const cut = profile.search(/^## Required (advocate|judge) output/m);
  return (cut > 0 ? profile.slice(0, cut) : profile).trim();
}

// Unique markers: each fake reply carries one, so we can see where outputs travel.
const advMark = (id: string) => `ADVOCATE-OUTPUT-${id}-7f3a`;
const judgeMark = (id: string) => `JUDGE-OUTPUT-${id}-9c1e`;

const advocateReply = (id: string) =>
  JSON.stringify({
    position: `${advMark(id)} position`,
    argument: ["p1", "p2", "p3"],
    strongest_point_against: { objection: "o", answer: "a" },
    doubt: "d",
    closing: "c",
  });
const judgeReply = (id: string) =>
  JSON.stringify({
    verdict: "NOT JUSTIFIED",
    main_principle: `${judgeMark(id)} principle`,
    reasons: [
      { text: `${judgeMark(id)} reason 1`, facts: ["F1"] },
      { text: `${judgeMark(id)} reason 2`, facts: ["F2"] },
    ],
    strongest_objection: { objection: judgeMark(id), answer: judgeMark(id) },
    doubt: judgeMark(id),
  });

type Recorded = { judge: JudgeId; system: string; input: string; advocatesFinished: number };

/**
 * A fake model that answers advocates and judges, records every judge prompt,
 * and finishes the judges in a staggered order (A first, C last), so any code that
 * passed an earlier ruling on to a later judge would be caught.
 */
async function fullRun(opts: { failJudge?: JudgeId } = {}) {
  const advocateProfiles = await Promise.all(ADVOCATES.map((r) => loadPrompt(r.profile)));
  const judgeProfiles = await Promise.all(JUDGES.map((r) => loadPrompt(r.profile)));
  const recorded: Recorded[] = [];
  let advocatesFinished = 0;
  let inFlightJudges = 0;
  let maxInFlightJudges = 0;

  const callModel: CallModel = async ({ system, input, jsonSchema }) => {
    if (jsonSchema === ADVOCATE_SCHEMA) {
      const i = advocateProfiles.findIndex((p) => system.includes(ownText(p)));
      await sleep(5 * (i + 1));
      advocatesFinished++;
      return { ok: true, text: advocateReply(ADVOCATES[i].id) };
    }
    assert.equal(jsonSchema, JUDGE_SCHEMA);
    const j = judgeProfiles.findIndex((p) => system.includes(ownText(p)));
    assert.ok(j >= 0, "judge call without a known judge profile");
    const id = JUDGES[j].id;
    recorded.push({ judge: id, system, input, advocatesFinished });
    inFlightJudges++;
    maxInFlightJudges = Math.max(maxInFlightJudges, inFlightJudges);
    await sleep(10 * (j + 1));
    inFlightJudges--;
    if (id === opts.failJudge) return { ok: false, reason: "API error (500): boom" };
    return { ok: true, text: judgeReply(id) };
  };

  const events: TribunalEvent[] = [];
  const result = await runTribunal({ chargeSheet: CHARGE_SHEET, callModel, loadPrompt, emit: (e) => events.push(e) });
  return { result, recorded, events, maxInFlightJudges, judgeProfiles };
}

test("no judge prompt contains any judge's output", async () => {
  const { recorded } = await fullRun();
  assert.equal(recorded.length, 3, "each judge is called exactly once");
  for (const call of recorded) {
    for (const other of JUDGES) {
      const mark = judgeMark(other.id);
      assert.ok(!call.system.includes(mark), `${call.judge}'s system prompt contains ${other.id}'s output`);
      assert.ok(!call.input.includes(mark), `${call.judge}'s input contains ${other.id}'s output`);
    }
  }
});

test("each judge sees its own profile, the evidence rules, the charge sheet and all 4 arguments", async () => {
  const { recorded, judgeProfiles } = await fullRun();
  const evidenceRules = (await loadPrompt(FILES.evidenceRules)).trim();
  const format = (await loadPrompt(FILES.judgeFormat)).trim();
  for (const call of recorded) {
    const j = JUDGES.findIndex((r) => r.id === call.judge);
    assert.ok(call.system.includes(ownText(judgeProfiles[j])), "own profile");
    assert.ok(call.system.includes(evidenceRules), "evidence rules");
    assert.ok(call.system.includes(format), "judge output format");
    judgeProfiles.forEach((p, k) => {
      if (k !== j) assert.ok(!call.system.includes(ownText(p)), `${call.judge} contains ${JUDGES[k].id}'s profile`);
    });
    assert.ok(call.input.includes("THE-CHARGE-SHEET"), "charge sheet in input");
    for (const a of ADVOCATES) {
      assert.ok(call.input.includes(advMark(a.id)), `${call.judge} is missing ${a.id}'s argument`);
      assert.ok(call.input.includes(a.name), `${call.judge} input does not name ${a.name}`);
    }
  }
});

test("judges start only after all 4 advocates finish, and run in parallel", async () => {
  const { recorded, maxInFlightJudges, result } = await fullRun();
  for (const call of recorded) assert.equal(call.advocatesFinished, 4, `${call.judge} started before all advocates finished`);
  assert.equal(maxInFlightJudges, 3, "all 3 judges should be in flight at once");
  for (const r of JUDGES) assert.equal(result.judges[r.id].status, "done");
});

test("if any advocate fails, no judge runs and every judge shows 'Not run: an advocate failed.'", async () => {
  const grey = ownText(await loadPrompt("advocates/grey-worm.md"));
  let judgeCalls = 0;
  const callModel: CallModel = async ({ system, jsonSchema }) => {
    if (jsonSchema === JUDGE_SCHEMA) {
      judgeCalls++;
      return { ok: true, text: judgeReply("x") };
    }
    if (system.includes(grey)) return { ok: false, reason: "Gemini is overloaded (503 UNAVAILABLE) after 3 attempts: busy" };
    return { ok: true, text: advocateReply("x") };
  };
  const events: TribunalEvent[] = [];
  const { judges } = await runTribunal({ chargeSheet: "CS", callModel, loadPrompt, emit: (e) => events.push(e) });
  assert.equal(judgeCalls, 0, "no judge may be called");
  for (const r of JUDGES) {
    assert.deepEqual(judges[r.id], { status: "not_run", reason: NOT_RUN_REASON });
    assert.equal(NOT_RUN_REASON, "Not run: an advocate failed.");
    assert.equal(events.filter((e) => e.type === "status" && e.role === r.id).length, 0, "judge never marked running");
    assert.equal(events.filter((e) => e.type === "result" && e.role === r.id).length, 1);
  }
});

test("one failed judge shows FAILED and the other two still give verdicts", async () => {
  const { result } = await fullRun({ failJudge: "judgeB" });
  assert.deepEqual(result.judges.judgeB, { status: "failed", reason: "API error (500): boom" });
  assert.equal(result.judges.judgeA.status, "done");
  assert.equal(result.judges.judgeC.status, "done");
});

test("buildJudgePrompt fills the template once and never re-substitutes text from the charge sheet", async () => {
  const parts = {
    evidenceRules: "R",
    profile: "P",
    outputFormat: "F",
    inputTemplate: await loadPrompt(FILES.judgeInput),
  };
  const data = JSON.parse(advocateReply("a"));
  const args = { jon: data, tyrion: data, daenerys: data, greyworm: data };
  const { input } = buildJudgePrompt(parts, "sheet mentions {{arguments}} literally", args);
  assert.ok(input.includes("sheet mentions {{arguments}} literally"));
  assert.ok(!input.includes("{{charge_sheet}}"));
  assert.equal(input.split(advMark("a")).length - 1, 4, "the 4 arguments appear exactly once each");
  assert.throws(() => buildJudgePrompt({ ...parts, inputTemplate: "no slots" }, "x", args), /missing/);
});
