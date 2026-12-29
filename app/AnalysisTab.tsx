import { JUDGES, type JudgeId } from "@/lib/roles";
import { factShare, majority, readGrid, tally, type AnalysisReport, type CrossedGrid, type Ruling, type Tally } from "@/lib/analysis";
import type { Fact } from "@/lib/facts";
import type { Judge } from "@/lib/validate";

/** The judges of the run on the "Run the Trial" tab, as far as it got. */
export type LiveRun = {
  facts: Fact[];
  judges: Record<JudgeId, { status: string; data?: Judge; model?: string }>;
};

const CONDITIONS = [
  { key: "standard", label: "Standard", hint: "defence first, names shown" },
  { key: "reversed", label: "Prosecution first", hint: "order bias" },
  { key: "anonymous", label: "Names hidden", hint: "speaker bias" },
] as const;

const short = (v: string | null) => (v === "JUSTIFIED" ? "J" : v === "NOT JUSTIFIED" ? "NJ" : "–");

function TallyBar({ t }: { t: Tally }) {
  const pct = (n: number) => (t.total ? (100 * n) / t.total : 0);
  return (
    <div className="tally">
      <div className="tally-bar" role="img" aria-label={`${t.justified} justified, ${t.notJustified} not justified, ${t.failed} failed`}>
        <span className="seg seg-j" style={{ width: `${pct(t.justified)}%` }} />
        <span className="seg seg-nj" style={{ width: `${pct(t.notJustified)}%` }} />
        <span className="seg seg-f" style={{ width: `${pct(t.failed)}%` }} />
      </div>
      <p className="tally-legend">
        <span className="key key-j" /> JUSTIFIED {t.justified} · <span className="key key-nj" /> NOT JUSTIFIED {t.notJustified}
        {t.failed > 0 && (
          <>
            {" "}
            · <span className="key key-f" /> FAILED {t.failed}
          </>
        )}
      </p>
    </div>
  );
}

/** Live: which facts each judge's reasons cited in the current run. One column per judge. */
function LiveFactMap({ run }: { run: LiveRun | null }) {
  const anyDone = run && JUDGES.some((j) => run.judges[j.id]?.status === "done");
  return (
    <section className="card">
      <h2>Fact-citation map: this run</h2>
      <p className="hint">
        Every judge reason must cite the agreed facts it relies on (F1, F2, …). The server checks each ID. A cell
        shows which of that judge&apos;s reasons (R1, R2, …) cited the fact.
      </p>
      {!anyDone ? (
        <p className="empty-note">Run the trial on the first tab to see which facts each judge relied on.</p>
      ) : (
        <div className="table-wrap">
          <table className="fact-map">
            <thead>
              <tr>
                <th scope="col">Agreed fact</th>
                {JUDGES.map((j) => (
                  <th scope="col" key={j.id}>
                    {j.name.split(":")[0]}
                    <span className="th-sub">{run!.judges[j.id]?.data?.verdict ?? run!.judges[j.id]?.status}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {run!.facts.map((f) => (
                <tr key={f.id}>
                  <th scope="row">
                    <span className="fact-id">{f.id}</span> {f.text}
                  </th>
                  {JUDGES.map((j) => {
                    const data = run!.judges[j.id]?.data;
                    const cited = data ? data.reasons.flatMap((r, i) => (r.facts.includes(f.id) ? [`R${i + 1}`] : [])) : [];
                    return (
                      <td key={j.id} className={cited.length ? "cited" : "not-cited"}>
                        {data ? (cited.length ? cited.join(", ") : "–") : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Stability({ report }: { report: AnalysisReport }) {
  return (
    <section className="card">
      <h2>Verdict stability</h2>
      <p className="hint">
        Each judge ruled {report.method.standardRuns} times on the <strong>same</strong> four arguments. A judge that
        keeps its verdict is stable. A split means the verdict partly depends on chance in the model.
      </p>
      <div className="verdicts">
        {JUDGES.map((j) => {
          const runs = report.judges[j.id];
          const t = tally(runs.standard);
          const m = majority(t);
          const label =
            m.valid === 0 ? "No valid runs" : m.verdict && m.count === m.valid ? "Stable" : "Split";
          return (
            <article key={j.id} className="verdict-box analysis-box">
              <h3>{j.name}</h3>
              {runs.model && <p className="model-tag">Model: {runs.model}</p>}
              <p className={`stability-label ${label === "Stable" ? "stable" : "split"}`}>{label}</p>
              <p>
                {m.verdict
                  ? `${m.verdict} in ${m.count} of ${m.valid} valid runs.`
                  : m.valid
                    ? `Evenly split over ${m.valid} valid runs.`
                    : "Every run failed."}
              </p>
              <TallyBar t={t} />
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Bias({ report }: { report: AnalysisReport }) {
  return (
    <section className="card">
      <h2>Bias experiments</h2>
      <p className="hint">
        The same four arguments, shown to each judge in a different way. <strong>Prosecution first</strong> reverses
        the order (order bias). <strong>Names hidden</strong> replaces the advocates&apos; names with
        &quot;Advocate 1–4&quot; but keeps their sides (speaker bias: does it matter that Jon argues his own case?).
        Each cell shows that judge&apos;s verdicts under that condition.
      </p>
      <div className="table-wrap">
        <table className="bias-table">
          <thead>
            <tr>
              <th scope="col">Judge</th>
              {CONDITIONS.map((c) => (
                <th scope="col" key={c.key}>
                  {c.label}
                  <span className="th-sub">{c.hint}</span>
                </th>
              ))}
              <th scope="col">Did the verdict move?</th>
            </tr>
          </thead>
          <tbody>
            {JUDGES.map((j) => {
              const runs = report.judges[j.id];
              const per = CONDITIONS.map((c) => tally(runs[c.key] as Ruling[]));
              const leads = per.map((t) => majority(t).verdict);
              const known = leads.filter(Boolean);
              const moved =
                known.length < leads.length
                  ? "Not enough valid runs"
                  : new Set(known).size === 1
                    ? per.every((t) => t.justified === 0 || t.notJustified === 0)
                      ? "No"
                      : "Same lead, some splits"
                    : "Yes";
              return (
                <tr key={j.id}>
                  <th scope="row">{j.name.split(":")[0]}</th>
                  {per.map((t, i) => (
                    <td key={i}>
                      <span className="cell-main">
                        {short(leads[i])} {majority(t).count}/{t.justified + t.notJustified}
                      </span>
                      <span className="th-sub">
                        J {t.justified} · NJ {t.notJustified}
                        {t.failed ? ` · failed ${t.failed}` : ""}
                      </span>
                    </td>
                  ))}
                  <td className={moved === "Yes" ? "moved" : ""}>{moved}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">J = JUSTIFIED, NJ = NOT JUSTIFIED. &quot;NJ 3/3&quot; means NOT JUSTIFIED in 3 of 3 valid runs.</p>
    </section>
  );
}

const GRID_READING: Record<ReturnType<typeof readGrid>, string> = {
  incomplete: "Some cells have no valid ruling yet, so the grid can't be read yet.",
  profile: "Each row keeps its verdict on every model: the philosophy (profile) decides, not the model.",
  model: "Each column gives one verdict whatever the profile: the model decides, not the philosophy.",
  both: "Every cell gives the same verdict, so neither the profile nor the model changes it here.",
  mixed: "Neither rows nor columns are uniform: both the profile and the model affect the verdict.",
};

function ProfileByModel({ grid }: { grid: CrossedGrid | undefined }) {
  return (
    <section className="card">
      <h2>Profile × model</h2>
      <p className="hint">
        Each judge normally runs on its own model, so a difference between judges could come from the philosophy or
        from the model. Here every profile (row) runs on every judge model (column), all on the same four arguments.
        If a <strong>row</strong> keeps its verdict across models, the philosophy decides. If a <strong>column</strong>{" "}
        gives one verdict whatever the profile, the model decides.
      </p>
      {!grid ? (
        <p className="empty-note">
          Not run yet. Start the app and run <code>npm run analysis -- --crossed</code>.
        </p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="bias-table">
              <thead>
                <tr>
                  <th scope="col">Profile ↓ · Model →</th>
                  {JUDGES.map((m) => (
                    <th scope="col" key={m.id}>
                      {grid.models[m.id] ?? "model"}
                      <span className="th-sub">{m.name.split(":")[0]}&apos;s model</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {JUDGES.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.name}</th>
                    {JUDGES.map((m) => {
                      const rs = grid.cells[p.id]?.[m.id] ?? [];
                      const t = tally(rs);
                      const lead = majority(t);
                      const own = p.id === m.id;
                      return (
                        <td key={m.id} className={own ? "own-cell" : ""}>
                          {rs.length === 0 ? (
                            <span className="th-sub">not run yet</span>
                          ) : t.justified + t.notJustified === 0 ? (
                            <span className="cell-failed">FAILED</span>
                          ) : (
                            <span className="cell-main">
                              {short(lead.verdict)} {lead.count}/{t.justified + t.notJustified}
                            </span>
                          )}
                          {own && <span className="th-sub">its own model</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <strong>Reading:</strong> {GRID_READING[readGrid(grid)]}
          </p>
          <p>
            <strong>First sign:</strong> Judge A ruled NOT JUSTIFIED on <code>gemini-helium</code> (every analysis
            run) and again after it moved to <code>gemini-3.1-flash-lite</code> (live run, 29 Dec). Its verdict seems to
            come from its instructions (the Kant profile), not from the model. That&apos;s a good sign. It is one run on
            the new model, so it&apos;s a hint, not proof.
          </p>
          <p className="hint">
            {grid.runsPerCell} run per cell, one call at a time, {grid.pauseMs / 1000} s apart · {new Date(grid.generatedAt).toUTCString()}
            {grid.stoppedEarly ? ` · Stopped early: ${grid.stoppedEarly} (free-tier limit). The other cells are not run yet.` : ""}
          </p>
        </>
      )}
    </section>
  );
}

function FactReliance({ report }: { report: AnalysisReport }) {
  const shares = Object.fromEntries(
    JUDGES.map((j) => {
      const r = report.judges[j.id];
      return [j.id, factShare([...r.standard, ...r.reversed, ...r.anonymous])];
    }),
  );
  return (
    <section className="card">
      <h2>Fact-citation map: all analysis runs</h2>
      <p className="hint">
        How often each judge cited each agreed fact, over all its valid analysis runs. Darker means more often. Read
        down a column to see what one judge&apos;s ruling rests on. The columns are not added together.
      </p>
      <div className="table-wrap">
        <table className="fact-map heat">
          <thead>
            <tr>
              <th scope="col">Agreed fact</th>
              {JUDGES.map((j) => (
                <th scope="col" key={j.id}>
                  {j.name.split(":")[0]}
                  <span className="th-sub">{shares[j.id].valid} valid runs</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.facts.map((f) => (
              <tr key={f.id}>
                <th scope="row">
                  <span className="fact-id">{f.id}</span> {f.text}
                </th>
                {JUDGES.map((j) => {
                  const { counts, valid } = shares[j.id];
                  const share = valid ? (counts[f.id] ?? 0) / valid : 0;
                  return (
                    <td key={j.id} style={{ background: `rgba(224, 189, 82, ${0.06 + 0.36 * share})`, fontWeight: share >= 0.75 ? 700 : undefined }}>
                      {valid ? `${Math.round(share * 100)}%` : "–"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function AnalysisTab({ report, live }: { report: AnalysisReport | null; live: LiveRun | null }) {
  return (
    <>
      <section className="card">
        <h2>Behind the Verdicts</h2>
        <p>
          Can the verdicts be trusted? This tab checks the judges instead of the case. Does a judge give the same verdict
          every time? Does the order or the speaker&apos;s name sway it? Which agreed facts does its ruling rest on? Each
          judge runs on its own Gemini model. All three models are from the same vendor, so they may still share blind
          spots.
        </p>
        {report && (
          <p className="hint">
            Report from {new Date(report.generatedAt).toUTCString()} · case {report.case} · {report.method.standardRuns}{" "}
            standard runs and {report.method.biasRunsPerCondition} runs per bias condition, per judge
            {report.advocateModel ? ` · advocates' model: ${report.advocateModel}` : ""}. {report.method.note}
          </p>
        )}
      </section>

      <LiveFactMap run={live} />

      {report ? (
        <>
          <Stability report={report} />
          <Bias report={report} />
          <FactReliance report={report} />
          <ProfileByModel grid={report.crossed} />
        </>
      ) : (
        <section className="card">
          <h2>Stability and bias report</h2>
          <p className="empty-note">
            No analysis report yet. Start the app (<code>npm run dev</code>), run <code>npm run analysis</code>, then
            commit <code>analysis/report.json</code>.
          </p>
        </section>
      )}

      <section className="card">
        <h2>Method and limits</h2>
        <ul>
          <li>
            The report comes from <code>scripts/analysis.mjs</code>. It runs the advocates once, then calls each judge
            many times on those same arguments, so any change comes from the judge alone.
          </li>
          <li>
            Judges use different models (chosen to fit free-tier limits), so verdict differences may partly come from
            the model, not only the philosophy. The <strong>Profile × model</strong> grid tests this
            {report?.crossed && readGrid(report.crossed) !== "incomplete"
              ? `: ${GRID_READING[readGrid(report.crossed)].charAt(0).toLowerCase()}${GRID_READING[readGrid(report.crossed)].slice(1)}`
              : ", but it isn't complete yet."}
          </li>
          <li>The runs are few (free-tier limits). Treat a single flip as a warning sign, not as proof.</li>
          <li>
            &quot;Names hidden&quot; can&apos;t hide everything: an advocate who argues in the first person may still
            reveal who it is.
          </li>
          <li>Nothing here combines the three verdicts. Every number belongs to one judge.</li>
        </ul>
      </section>
    </>
  );
}
