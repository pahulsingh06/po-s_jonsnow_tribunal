import type { Judge } from "@/lib/validate";

type Props = {
  name: string;
  status: "waiting" | "running" | "done" | "failed" | "not_run";
  data?: Judge;
  reason?: string;
};

/**
 * One judge's own box (SPEC §7). Each judge always gets a separate box:
 * a verdict, a red FAILED box, a grey "Not run" box, or a "running…" box.
 * Nothing here looks at, counts or combines the other judges' verdicts.
 */
export default function VerdictBox({ name, status, data, reason }: Props) {
  if (status === "failed") {
    return (
      <article className="verdict-box failed-card" aria-label={`${name}: failed`}>
        <h3>{name}</h3>
        <p className="failed-label">FAILED</p>
        <p>{reason}</p>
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
      <p className={`verdict ${cls}`}>{data.verdict}</p>
      <h4>Main principle</h4>
      <p>{data.main_principle}</p>
      <h4>Reasons</h4>
      <ol>
        {data.reasons.map((r, i) => (
          <li key={i}>{r}</li>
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
