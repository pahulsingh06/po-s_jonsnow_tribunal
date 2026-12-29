import type { Fact } from "@/lib/facts";
import type { Judge } from "@/lib/validate";

type Props = {
  name: string;
  status: "waiting" | "running" | "done" | "failed" | "not_run";
  data?: Judge;
  reason?: string;
  model?: string;
  /** The run's numbered agreed facts, so each cited ID can show its text on hover. */
  facts?: Fact[];
  /** Shown as a "Try again" button on a failed judge when the 4 arguments are available. */
  onRetry?: () => void;
};

/**
 * One judge's own box (SPEC §7). Each judge always gets a separate box:
 * a verdict, a red FAILED box, a grey "Not run" box, or a "running…" box.
 * Nothing here looks at, counts or combines the other judges' verdicts.
 */
export default function VerdictBox({ name, status, data, reason, model, facts = [], onRetry }: Props) {
  const modelTag = model ? <p className="model-tag">Model: {model}</p> : null;
  if (status === "failed") {
    return (
      <article className="verdict-box failed-card" aria-label={`${name}: failed`}>
        <h3>{name}</h3>
        {modelTag}
        <p className="failed-label">FAILED</p>
        <p>{reason}</p>
        {onRetry && (
          <button type="button" className="retry-button" onClick={onRetry}>
            Try again
          </button>
        )}
      </article>
    );
  }
  if (status === "not_run") {
    return (
      <article className="verdict-box not-run-box" aria-label={`${name}: not run`}>
        <h3>{name}</h3>
        <p className="not-run-label">{reason}</p>
      </article>
    );
  }
  if (status !== "done" || !data) {
    return (
      <article className="verdict-box pending-box" aria-label={`${name}: ${status}`}>
        <h3>{name}</h3>
        <p className="hint">{status === "running" ? "running…" : "waiting"}</p>
      </article>
    );
  }
  const cls = data.verdict === "JUSTIFIED" ? "verdict-justified" : "verdict-not-justified";
  return (
    <article className="verdict-box" aria-label={`${name}: ${data.verdict}`}>
      <h3>{name}</h3>
      {modelTag}
      <p className={`verdict ${cls}`}>{data.verdict}</p>
      <h4>Main principle</h4>
      <p>{data.main_principle}</p>
      <h4>Reasons</h4>
      <ol>
        {data.reasons.map((r, i) => (
          <li key={i}>
            {r.text}{" "}
            <span className="fact-cites">
              {r.facts.map((id) => (
                <abbr key={id} className="fact-chip" title={facts.find((f) => f.id === id)?.text ?? id}>
                  {id}
                </abbr>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <h4>Strongest objection</h4>
      <p>
        <strong>Objection:</strong> {data.strongest_objection.objection}
      </p>
      <p>
        <strong>Answer:</strong> {data.strongest_objection.answer}
      </p>
      <h4>Doubt</h4>
      <p>{data.doubt}</p>
    </article>
  );
}
