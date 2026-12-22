// Checks lib/validate.ts against the SPEC §6 rules. No LLM calls.
// Run: npm test   (or: node tests/validate.test.ts; Node 23+ runs TypeScript directly)
import { validateAdvocate } from "../lib/validate.ts";

const good = {
  position: "Justified: it was the last way to stop a foreseeable massacre.",
  argument: ["Point one.", "Point two.", "Point three."],
  strongest_point_against: { objection: "She was unarmed.", answer: "Her power was not." },
  doubt: "Whether arrest was possible.",
  closing: "A short closing.",
};

const cases: Array<[string, string, "done" | "failed"]> = [
  ["valid reply", JSON.stringify(good), "done"],
  ["not JSON", "Here is my argument: ...", "failed"],
  ["JSON in code fences", "```json\n" + JSON.stringify(good) + "\n```", "failed"],
  ["empty string", "", "failed"],
  ["JSON array, not object", "[]", "failed"],
  ["missing doubt", JSON.stringify({ ...good, doubt: undefined }), "failed"],
  ["empty position", JSON.stringify({ ...good, position: "  " }), "failed"],
  ["2 points", JSON.stringify({ ...good, argument: ["a", "b"] }), "failed"],
  ["4 points", JSON.stringify({ ...good, argument: ["a", "b", "c", "d"] }), "failed"],
  ["empty point", JSON.stringify({ ...good, argument: ["a", "", "c"] }), "failed"],
  ["missing answer", JSON.stringify({ ...good, strongest_point_against: { objection: "x" } }), "failed"],
  ["closing 120 words", JSON.stringify({ ...good, closing: Array(120).fill("w").join(" ") }), "done"],
  ["closing 121 words", JSON.stringify({ ...good, closing: Array(121).fill("w").join(" ") }), "failed"],
];

let failures = 0;
for (const [name, input, expected] of cases) {
  const result = validateAdvocate(input);
  const ok = result.status === expected;
  if (!ok) failures++;
  const detail = result.status === "failed" ? ` (${result.reason})` : "";
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} → ${result.status}${detail}`);
}
console.log(`\n${cases.length - failures}/${cases.length} passed`);
process.exit(failures ? 1 : 0);
