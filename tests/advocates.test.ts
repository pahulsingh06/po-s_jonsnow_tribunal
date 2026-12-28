// Step 2 checks: each advocate prompt holds only its own profile (SPEC §5), and
// the 4 advocates run independently. Uses the real prompt files and a fake model.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ADVOCATES, JUDGES, FILES } from "../lib/roles.ts";
import { buildAdvocatePrompt, runTribunal, type CallModel, type TribunalEvent } from "../lib/tribunal.ts";
import { JUDGE_SCHEMA } from "../lib/validate.ts";

const validJudge = JSON.stringify({
  verdict: "JUSTIFIED",
  main_principle: "p",
  reasons: ["r1", "r2"],
  strongest_objection: { objection: "o", answer: "a" },
  doubt: "d",
});

const loadPrompt = (file: string) => readFile(path.join(process.cwd(), "prompts", file), "utf-8");

/** The part of a profile that is unique to it (before the shared "Required … output" section). */
function ownText(profile: string): string {
  const cut = profile.search(/^## Required (advocate|judge) output/m);
  return (cut > 0 ? profile.slice(0, cut) : profile).trim();
}

const validReply = (tag: string) =>
  JSON.stringify({
    position: `${tag} position`,
    argument: [`${tag} 1`, `${tag} 2`, `${tag} 3`],
    strongest_point_against: { objection: "o", answer: "a" },
    doubt: "d",
    closing: "c",
  });

test("each advocate prompt holds its own profile and no other profile", async () => {
  const evidenceRules = await loadPrompt(FILES.evidenceRules);
  const outputFormat = await loadPrompt(FILES.advocateFormat);
  const chargeSheet = await loadPrompt("charge-sheet.md");
  const advocateProfiles = await Promise.all(ADVOCATES.map((r) => loadPrompt(r.profile)));
  const judgeProfiles = await Promise.all(JUDGES.map((r) => loadPrompt(r.profile)));

  ADVOCATES.forEach((role, i) => {
    const { system, input } = buildAdvocatePrompt(
      { evidenceRules, profile: advocateProfiles[i], outputFormat },
      chargeSheet,
    );
    assert.ok(system.includes(ownText(advocateProfiles[i])), `${role.id}: own profile missing`);
    assert.ok(system.includes(evidenceRules.trim()), `${role.id}: evidence rules missing`);
    assert.ok(system.includes(outputFormat.trim()), `${role.id}: output format missing`);
    assert.equal(input, chargeSheet, `${role.id}: input must be the charge sheet`);
    advocateProfiles.forEach((other, j) => {
      if (j !== i) {
        assert.ok(!system.includes(ownText(other)), `${role.id} contains ${ADVOCATES[j].id}'s profile`);
      }
    });
    judgeProfiles.forEach((judge, j) => {
      assert.ok(!system.includes(ownText(judge)), `${role.id} contains ${JUDGES[j].id}'s profile`);
    });
  });
});

test("runTribunal calls each advocate once, with only its own profile", async () => {
  const profiles = await Promise.all(ADVOCATES.map((r) => loadPrompt(r.profile)));
  const calls: string[] = [];
  const callModel: CallModel = async ({ system, jsonSchema }) => {
    if (jsonSchema === JUDGE_SCHEMA) return { ok: true, text: validJudge }; // phase 2, tested in judges.test.ts
    const i = profiles.findIndex((p) => system.includes(ownText(p)));
    assert.ok(i >= 0, "advocate call without a known profile");
    const others = profiles.filter((p, j) => j !== i && system.includes(ownText(p)));
    assert.equal(others.length, 0, "advocate call contains another advocate's profile");
    calls.push(ADVOCATES[i].id);
    return { ok: true, text: validReply(ADVOCATES[i].id) };
  };
  const { advocates } = await runTribunal({ chargeSheet: "CS", callModel, loadPrompt, emit: () => {} });
  assert.deepEqual([...calls].sort(), ADVOCATES.map((r) => r.id).sort());
  for (const r of ADVOCATES) assert.equal(advocates[r.id].status, "done");
});

test("one failed advocate shows FAILED and the other three still succeed", async () => {
  const tyrion = ownText(await loadPrompt("advocates/tyrion.md"));
  const callModel: CallModel = async ({ system }) =>
    system.includes(tyrion) ? { ok: true, text: "not json" } : { ok: true, text: validReply("x") };
  const events: TribunalEvent[] = [];
  const { advocates } = await runTribunal({ chargeSheet: "CS", callModel, loadPrompt, emit: (e) => events.push(e) });
  assert.equal(advocates.tyrion.status, "failed");
  assert.equal(advocates.tyrion.status === "failed" && advocates.tyrion.reason, "Reply is not valid JSON");
  for (const id of ["jon", "daenerys", "greyworm"] as const) assert.equal(advocates[id].status, "done");
  // every advocate reports "running" and then exactly one result
  for (const r of ADVOCATES) {
    assert.equal(events.filter((e) => e.type === "status" && e.role === r.id).length, 1);
    assert.equal(events.filter((e) => e.type === "result" && e.role === r.id).length, 1);
  }
});
