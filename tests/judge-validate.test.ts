// Step 3 checks: validateJudge against SPEC §6. No LLM calls.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateJudge, JUDGE_SCHEMA } from "../lib/validate.ts";

const good = {
  verdict: "JUSTIFIED",
  main_principle: "Preventing foreseeable mass harm.",
  reasons: ["Reason one.", "Reason two."],
  strongest_objection: { objection: "There was no trial.", answer: "No lawful body remained." },
  doubt: "Whether further burning was truly imminent.",
};
const withField = (patch: Record<string, unknown>) => JSON.stringify({ ...good, ...patch });
const without = (field: string) => {
  const copy: Record<string, unknown> = { ...good };
  delete copy[field];
  return JSON.stringify(copy);
};

function expectFailed(text: string, reasonPart: string) {
  const r = validateJudge(text);
  assert.equal(r.status, "failed", `expected FAILED for ${text.slice(0, 60)}`);
  assert.ok(r.status === "failed" && r.reason.includes(reasonPart), `reason was: ${r.status === "failed" ? r.reason : ""}`);
}

test("valid JUSTIFIED and NOT JUSTIFIED replies pass unchanged", () => {
  for (const verdict of ["JUSTIFIED", "NOT JUSTIFIED"]) {
    const r = validateJudge(withField({ verdict }));
    assert.equal(r.status, "done");
    assert.ok(r.status === "done" && r.data.verdict === verdict);
  }
  const many = validateJudge(withField({ reasons: ["a", "b", "c", "d"] }));
  assert.equal(many.status, "done", "more than 2 reasons is allowed");
});

test("verdict must be exactly JUSTIFIED or NOT JUSTIFIED", () => {
  for (const verdict of ["Justified", "justified", " JUSTIFIED", "JUSTIFIED ", "NOT_JUSTIFIED", "UNJUSTIFIED", "JUSTIFIED | NOT JUSTIFIED", "", "PARTLY JUSTIFIED"]) {
    expectFailed(withField({ verdict }), '"verdict" must be exactly');
  }
  expectFailed(withField({ verdict: true }), '"verdict" must be exactly');
  expectFailed(without("verdict"), 'Missing field "verdict"');
});

test("at least 2 non-empty reasons", () => {
  expectFailed(withField({ reasons: [] }), '"reasons" has 0');
  expectFailed(withField({ reasons: ["only one"] }), '"reasons" has 1');
  expectFailed(withField({ reasons: ["a", " "] }), "empty reason");
  expectFailed(withField({ reasons: "a, b" }), "not a list");
  expectFailed(without("reasons"), 'Missing field "reasons"');
});

test("every field present and non-empty", () => {
  expectFailed(without("main_principle"), 'Missing field "main_principle"');
  expectFailed(withField({ main_principle: "" }), '"main_principle" is empty');
  expectFailed(without("doubt"), 'Missing field "doubt"');
  expectFailed(withField({ doubt: "   " }), '"doubt" is empty');
  expectFailed(without("strongest_objection"), 'Missing field "strongest_objection"');
  expectFailed(withField({ strongest_objection: "text" }), "not an object");
  expectFailed(withField({ strongest_objection: { objection: "x" } }), "strongest_objection.answer");
  expectFailed(withField({ strongest_objection: { objection: "", answer: "y" } }), "strongest_objection.objection");
});

test("not JSON, fenced JSON, empty reply and arrays fail", () => {
  expectFailed("JUSTIFIED, because...", "not valid JSON");
  expectFailed("```json\n" + JSON.stringify(good) + "\n```", "not valid JSON");
  expectFailed("", "not valid JSON");
  expectFailed("[]", "not a JSON object");
});

test("judge output format file and schema match SPEC §6 keys", async () => {
  const format = await readFile(path.join(process.cwd(), "prompts", "output", "judge-json.md"), "utf-8");
  assert.ok(format.includes("Reply with JSON only"));
  for (const key of ["verdict", "main_principle", "reasons", "strongest_objection", "doubt"]) {
    assert.ok(format.includes(`"${key}"`), `format file is missing ${key}`);
    assert.ok(JUDGE_SCHEMA.required.includes(key), `schema does not require ${key}`);
  }
  assert.ok(format.includes('"JUSTIFIED | NOT JUSTIFIED"'));
});
