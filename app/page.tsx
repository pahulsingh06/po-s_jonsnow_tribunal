import { readFile } from "node:fs/promises";
import path from "node:path";
import type { AnalysisReport } from "@/lib/analysis";
import { readPrompt } from "@/lib/prompts";
import CaseSummary from "./CaseSummary";
import TribunalApp from "./TribunalApp";

/** analysis/report.json from scripts/analysis.mjs, or null if it hasn't been generated yet. */
async function readReport(): Promise<AnalysisReport | null> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "analysis", "report.json"), "utf-8"));
  } catch {
    return null;
  }
}

export default async function Home() {
  const [caseSummary, chargeSheet, report] = await Promise.all([
    readPrompt("case-summary.md"),
    readPrompt("charge-sheet.md"),
    readReport(),
  ]);

  return (
    <main>
      <header>
        <h1>The Tribunal</h1>
        <p className="tagline">
          Four AI advocates argue the case, two for the defence and two for the
          prosecution. Three AI judges then rule separately. Their verdicts are
          never combined: the final judgment is yours.
        </p>
      </header>

      <TribunalApp caseSummary={<CaseSummary markdown={caseSummary} />} initialChargeSheet={chargeSheet} report={report} />
    </main>
  );
}
