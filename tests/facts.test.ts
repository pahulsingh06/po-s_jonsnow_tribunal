// Fact-citation map, server side (SPEC §6): the agreed facts are numbered F1… and
// given to each judge; the charge sheet text itself is unchanged. No LLM calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { bookTitles, extractFacts } from "../lib/facts.ts";
import { buildJudgePrompt } from "../lib/tribunal.ts";

const read = (f: string) => readFile(path.join(process.cwd(), "prompts", f), "utf-8");

test("the Jon Snow charge sheet has 8 agreed facts, F1–F8, and open questions are not facts", async () => {
  const facts = extractFacts(await read("charge-sheet.md"));
  assert.deepEqual(facts.map((f) => f.id), ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"]);
  assert.match(facts[1].text, /^The defenses of King’s Landing had collapsed/);
  assert.match(facts[5].text, /^Jon met Daenerys alone in the throne room/);
  assert.ok(!facts.some((f) => /Urgency|Necessity/.test(f.text)), "open questions are not facts");
});

test("a charge sheet without an agreed factual record has no facts", () => {
  assert.deepEqual(extractFacts("Was it justified?\n- a bullet, but not under the heading"), []);
});

test("each judge's input lists the numbered facts once, and the charge sheet is unchanged", async () => {
  const sheet = await read("charge-sheet.md");
  const prompt = buildJudgePrompt(
    { evidenceRules: "R", profile: "P", outputFormat: "O", inputTemplate: await read("judge-input.md") },
    sheet,
    {} as never,
  );
  assert.ok(prompt.input.includes(sheet.trim()), "charge sheet copied as is");
  assert.match(prompt.input, /^F1: Daenerys had claimed the Iron Throne\./m);
  assert.match(prompt.input, /^F8: Earlier, Daenerys had freed enslaved people\./m);
  assert.ok(!prompt.input.includes("{{"), "no unfilled slot");
});

test("book titles are read from each judge profile", async () => {
  assert.deepEqual(bookTitles(await read("judges/judge-b-mill.md")), ["Utilitarianism", "On Liberty", "Considerations on Representative Government"]);
  assert.equal(bookTitles(await read("judges/judge-c-arendt.md")).length, 3);
});
