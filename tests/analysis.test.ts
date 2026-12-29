// Reading the profile × model grid (lib/analysis.ts). No LLM calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readGrid, type CrossedGrid, type Ruling } from "../lib/analysis.ts";

const J: Ruling = { status: "done", verdict: "JUSTIFIED", main_principle: "p", reasonFacts: [["F1"]], doubt: "d" };
const N: Ruling = { ...J, verdict: "NOT JUSTIFIED" } as Ruling;
const F: Ruling = { status: "failed", reason: "Rate limit reached (429) after 3 attempts" };

function grid(rows: Ruling[][][]): CrossedGrid {
  const k = ["judgeA", "judgeB", "judgeC"] as const;
  const cells = Object.fromEntries(k.map((p, i) => [p, Object.fromEntries(k.map((m, j) => [m, rows[i][j]]))])) as CrossedGrid["cells"];
  return { generatedAt: "", runsPerCell: 1, pauseMs: 5000, note: "", stoppedEarly: null, models: {}, cells };
}

test("rows uniform → the profile decides; columns uniform → the model decides", () => {
  assert.equal(readGrid(grid([[[N], [N], [N]], [[J], [J], [J]], [[N], [N], [N]]])), "profile");
  assert.equal(readGrid(grid([[[N], [J], [N]], [[N], [J], [N]], [[N], [J], [N]]])), "model");
  assert.equal(readGrid(grid([[[N], [N], [N]], [[N], [N], [N]], [[N], [N], [N]]])), "both");
  assert.equal(readGrid(grid([[[N], [J], [N]], [[J], [J], [N]], [[N], [N], [J]]])), "mixed");
});

test("a cell with no valid ruling (not run, or only FAILED) leaves the grid incomplete", () => {
  assert.equal(readGrid(grid([[[F], [N], [N]], [[J], [J], [J]], [[N], [N], [N]]])), "incomplete");
  assert.equal(readGrid(grid([[[], [N], [N]], [[J], [J], [J]], [[N], [N], [N]]])), "incomplete");
});
