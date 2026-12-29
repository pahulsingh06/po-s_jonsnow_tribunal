// Shape of analysis/report.json (written by scripts/analysis.mjs) and small helpers
// for the "Behind the Verdicts" tab. Every count is per judge: verdicts are never
// combined across judges.

import type { Fact } from "./facts.ts";
import type { Verdict } from "./validate.ts";

export type Ruling =
  | { status: "done"; model?: string; verdict: Verdict; main_principle: string; reasonFacts: string[][]; doubt: string }
  | { status: "failed"; model?: string; reason: string };

export type JudgeRuns = { model?: string; standard: Ruling[]; reversed: Ruling[]; anonymous: Ruling[] };

export type AnalysisReport = {
  generatedAt: string;
  case: string;
  method: { standardRuns: number; biasRunsPerCondition: number; note: string };
  advocateModel?: string;
  advocatePositions: Record<string, string>;
  facts: Fact[];
  judges: Record<"judgeA" | "judgeB" | "judgeC", JudgeRuns>;
};

export type Tally = { justified: number; notJustified: number; failed: number; total: number };

/** Verdict counts for one judge under one condition. */
export function tally(rulings: Ruling[]): Tally {
  const t: Tally = { justified: 0, notJustified: 0, failed: 0, total: rulings.length };
  for (const r of rulings) {
    if (r.status !== "done") t.failed++;
    else if (r.verdict === "JUSTIFIED") t.justified++;
    else t.notJustified++;
  }
  return t;
}

/** The verdict a judge gave most often, and in how many of its valid runs ("4 of 5"). */
export function majority(t: Tally): { verdict: Verdict | null; count: number; valid: number } {
  const valid = t.justified + t.notJustified;
  if (valid === 0) return { verdict: null, count: 0, valid };
  if (t.justified === t.notJustified) return { verdict: null, count: t.justified, valid };
  return t.justified > t.notJustified
    ? { verdict: "JUSTIFIED", count: t.justified, valid }
    : { verdict: "NOT JUSTIFIED", count: t.notJustified, valid };
}

/** For each fact ID: in how many of these valid rulings at least one reason cited it. */
export function factShare(rulings: Ruling[]): { counts: Record<string, number>; valid: number } {
  const counts: Record<string, number> = {};
  let valid = 0;
  for (const r of rulings) {
    if (r.status !== "done") continue;
    valid++;
    for (const id of new Set(r.reasonFacts.flat())) counts[id] = (counts[id] ?? 0) + 1;
  }
  return { counts, valid };
}
