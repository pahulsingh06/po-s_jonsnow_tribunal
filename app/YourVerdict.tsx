"use client";

import { useState } from "react";
import { JUDGES, type JudgeId } from "@/lib/roles";
import type { Verdict } from "@/lib/validate";

/**
 * "Your verdict" (SPEC §7): after reading the rulings, the user picks a verdict
 * and sees, judge by judge, where they agree. Kept in the browser only, never
 * stored or sent. The judges are compared with the user one at a time and are
 * never counted together.
 */
export default function YourVerdict({ judges }: { judges: Record<JudgeId, { status: string; verdict?: Verdict }> }) {
  const [mine, setMine] = useState<Verdict | null>(null);
  return (
    <section className="card your-verdict">
      <h2>Your verdict</h2>
      <p>You have read the arguments and the three rulings. Was Jon Snow justified?</p>
      <div className="run-row" role="group" aria-label="Your verdict">
        {(["JUSTIFIED", "NOT JUSTIFIED"] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={`choice ${mine === v ? "choice-active" : ""}`}
            aria-pressed={mine === v}
            onClick={() => setMine(v)}
          >
            {v}
          </button>
        ))}
      </div>
      {mine && (
        <ul className="agree-list">
          {JUDGES.map((j) => {
            const s = judges[j.id];
            const text =
              s.status !== "done" || !s.verdict
                ? "no ruling to compare (FAILED or not run)"
                : s.verdict === mine
                  ? `${s.verdict}: agrees with you`
                  : `${s.verdict}: disagrees with you`;
            const cls = s.verdict === mine ? "agree" : s.verdict ? "disagree" : "";
            return (
              <li key={j.id} className={cls}>
                <strong>{j.name}</strong>: {text}
              </li>
            );
          })}
        </ul>
      )}
      <p className="hint">Your choice stays in this browser tab. It is not saved or sent anywhere.</p>
    </section>
  );
}
