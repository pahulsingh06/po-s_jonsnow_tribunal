"use client";

import { useState, type ReactNode } from "react";
import type { AnalysisReport } from "@/lib/analysis";
import AnalysisTab, { type LiveRun } from "./AnalysisTab";
import TribunalRunner from "./TribunalRunner";

const TABS = [
  { id: "trial", label: "Run the Trial" },
  { id: "analysis", label: "Behind the Verdicts" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * The two tabs (SPEC §7). Both panels stay mounted, so switching tabs never
 * stops or loses a run; the analysis tab reads the trial tab's latest judges.
 */
export default function TribunalApp(props: {
  caseSummary: ReactNode;
  initialChargeSheet: string;
  report: AnalysisReport | null;
}) {
  const [tab, setTab] = useState<TabId>("trial");
  const [live, setLive] = useState<LiveRun | null>(null);

  return (
    <>
      <nav className="tabs" role="tablist" aria-label="The Tribunal">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className={`tab ${tab === t.id ? "tab-active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div id="panel-trial" role="tabpanel" aria-labelledby="tab-trial" hidden={tab !== "trial"} className="panel panel-trial">
        {props.caseSummary}
        <TribunalRunner initialChargeSheet={props.initialChargeSheet} onJudges={setLive} />
      </div>

      <div id="panel-analysis" role="tabpanel" aria-labelledby="tab-analysis" hidden={tab !== "analysis"} className="panel panel-analysis">
        <AnalysisTab report={props.report} live={live} />
      </div>
    </>
  );
}
