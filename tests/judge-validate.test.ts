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
  reasons: [
    { text: "Reason one.", facts: ["F2"] },
    { text: "Reason two.", facts: ["F3", "F6"] },
  ],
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
  const many = validateJudge(withField({ reasons: ["a", "b", "c", "d"].map((text) => ({ text, facts: ["F1"] })) }));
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
  expectFailed(withField({ reasons: [{ text: "only one", facts: ["F1"] }] }), '"reasons" has 1');
  expectFailed(withField({ reasons: [{ text: "a", facts: ["F1"] }, { text: " ", facts: ["F1"] }] }), "empty reason");
  expectFailed(withField({ reasons: ["a", "b"] }), 'Reason 1 is not an object with "text" and "facts"');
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

const CHECK = { factIds: ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"], bookTitles: ["Groundwork of the Metaphysics of Morals", "Perpetual Peace"] };
const twoReasons = (a: unknown, b: unknown) => withField({ reasons: [{ text: "one", facts: a }, { text: "two", facts: b }] });

test("every reason cites at least one agreed fact, by a real ID", () => {
  assert.equal(validateJudge(twoReasons(["F1"], ["F8", "F2"]), CHECK).status, "done");
  const cited = validateJudge(twoReasons([" F1", "F1"], ["F2"]), CHECK);
  assert.ok(cited.status === "done" && cited.data.reasons[0].facts.join() === "F1", "IDs are trimmed and de-duplicated");
  for (const [facts, reason] of [
    [[], "Reason 1 cites no facts"],
    [undefined, "Reason 1 cites no facts"],
    ["F1", "Reason 1 cites no facts"],
    [[""], "Reason 1 has an empty fact ID"],
    [["F9"], 'Reason 1 cites "F9", which is not one of the agreed facts (F1–F8)'],
    [["fact 2"], 'cites "fact 2"'],
  ] as const) {
    const r = validateJudge(twoReasons(facts, ["F1"]), CHECK);
    assert.ok(r.status === "failed" && r.reason.includes(reason), `${JSON.stringify(facts)} → ${r.status === "failed" ? r.reason : "done"}`);
  }
});

test("main_principle may not be only one of the judge's book titles", () => {
  for (const title of ["Groundwork of the Metaphysics of Morals", "perpetual peace.", "*Perpetual Peace* (Kant)", "Perpetual Peace by Immanuel Kant"]) {
    const r = validateJudge(withField({ main_principle: title }), CHECK);
    assert.ok(r.status === "failed" && r.reason.includes("only a book title"), `${title} should fail`);
  }
  const ok = validateJudge(withField({ main_principle: "Perpetual Peace teaches that lasting peace needs public law binding everyone." }), CHECK);
  assert.equal(ok.status, "done", "a sentence that mentions a book is fine");
});
