"use client";

import { useEffect, useRef, useState } from "react";
import { ADVOCATES, JUDGES, type AdvocateId, type JudgeId, type RoleId } from "@/lib/roles";
import type { TribunalEvent } from "@/lib/tribunal";
import type { Advocate, Judge } from "@/lib/validate";
import { extractFacts } from "@/lib/facts";
import type { LiveRun } from "./AnalysisTab";
import VerdictBox from "./VerdictBox";
import YourVerdict from "./YourVerdict";

type Status = "waiting" | "running" | "done" | "failed" | "not_run";
type RoleState = { status: Status; data?: unknown; reason?: string; model?: string };
type States = Record<RoleId, RoleState>;

const ALL_ROLES: readonly { id: RoleId; name: string }[] = [...ADVOCATES, ...JUDGES];

function initialStates(): States {
  return Object.fromEntries(ALL_ROLES.map((r) => [r.id, { status: "waiting" }])) as States;
}

function StatusChip({ name, status }: { name: string; status: Status }) {
  const label = status === "running" ? "running…" : status === "not_run" ? "not run" : status;
  return (
    <span className={`chip chip-${status}`}>
      {name}: {label}
    </span>
  );
}

function FailedCard({ name, reason, onRetry }: { name: string; reason: string; onRetry?: () => void }) {
  return (
    <div className="card failed-card">
      <p className="failed-label">FAILED</p>
      <p>
        <strong>{name}</strong>
      </p>
      <p>{reason}</p>
      {onRetry && (
        <button type="button" className="retry-button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

function AdvocateCard({ name, side, data, model }: { name: string; side: string; data: Advocate; model?: string }) {
  return (
    <div className="card advocate-card">
      <p className="side">{side}</p>
      {model && <p className="model-tag">Model: {model}</p>}
      <h3>{name}</h3>
      <p className="position">{data.position}</p>
      <h4>Argument</h4>
      <ol>
        {data.argument.map((point, i) => (
          <li key={i}>{point}</li>
        ))}
      </ol>
      <h4>Strongest point against</h4>
      <p>
        <strong>Objection:</strong> {data.strongest_point_against.objection}
      </p>
      <p>
        <strong>Answer:</strong> {data.strongest_point_against.answer}
      </p>
      <h4>Doubt</h4>
      <p>{data.doubt}</p>
      <h4>Closing</h4>
      <p>{data.closing}</p>
    </div>
  );
}

function AdvocateSlot({ id, states, onRetry }: { id: AdvocateId; states: States; onRetry?: (id: AdvocateId) => void }) {
  const role = ADVOCATES.find((r) => r.id === id)!;
  const s = states[id];
  if (s.status === "done") return <AdvocateCard name={role.name} side={role.side} data={s.data as Advocate} model={s.model} />;
  if (s.status === "failed") {
    return <FailedCard name={role.name} reason={s.reason ?? ""} onRetry={onRetry ? () => onRetry(id) : undefined} />;
  }
  if (s.status === "running") {
    return (
      <div className="card pending-box">
        <p>
          <strong>{role.name}</strong>
        </p>
        <p className="hint">running…</p>
      </div>
    );
  }
  return null;
}

export default function TribunalRunner({
  initialChargeSheet,
  onJudges,
}: {
  initialChargeSheet: string;
  /** Called with the judges' latest state, for the analysis tab's live fact map. */
  onJudges?: (run: LiveRun) => void;
}) {
  const [chargeSheet, setChargeSheet] = useState(initialChargeSheet);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [states, setStates] = useState<States>(initialStates);
  // The charge sheet the last run used, so "Try again" judges the same case.
  const [ranWith, setRanWith] = useState(initialChargeSheet);
  // Starts a fresh "Your verdict" on every new run.
  const [runCount, setRunCount] = useState(0);

  const empty = chargeSheet.trim().length === 0;
  const setRole = (id: RoleId, next: RoleState) => setStates((prev) => ({ ...prev, [id]: next }));

  function handle(event: TribunalEvent) {
    if (event.type === "status") setRole(event.role, { status: "running" });
    else if (event.type === "result") {
      const r = event.result;
      if (r.status === "done") setRole(event.role, { status: "done", data: r.data, model: event.model });
      else setRole(event.role, { status: r.status, reason: r.reason, model: event.model });
    } else if (event.type === "error") setError(event.message);
  }

  /** The 4 arguments from this run, or null if any advocate did not succeed. */
  function currentArguments(): Record<AdvocateId, Advocate> | null {
    const out = {} as Record<AdvocateId, Advocate>;
    for (const r of ADVOCATES) {
      const s = states[r.id];
      if (s.status !== "done") return null;
      out[r.id] = s.data as Advocate;
    }
    return out;
  }

  /** "Try again" on one failed judge: reruns that judge alone on the same 4 arguments. */
  // The latest rendered states, so a "Try again" that finishes later sees other retries' results.
  const statesRef = useRef(states);
  statesRef.current = states;

  /**
   * "Try again" on one failed advocate: reruns that advocate alone. If all 4 have
   * then succeeded, the judges that were not run start, each as its own call.
   */
  async function retryAdvocate(id: AdvocateId) {
    setRole(id, { status: "running" });
    let next: RoleState;
    try {
      const res = await fetch("/api/tribunal/advocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chargeSheet: ranWith, advocate: id }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.result) next = { status: "failed", reason: body?.error ?? `Request failed (HTTP ${res.status})` };
      else if (body.result.status === "done") next = { status: "done", data: body.result.data, model: body.model };
      else next = { status: "failed", reason: body.result.reason, model: body.model };
    } catch {
      next = { status: "failed", reason: "Could not reach the server. Check your connection and try again." };
    }
    setRole(id, next);
    if (next.status !== "done") return;
    const latest = { ...statesRef.current, [id]: next };
    const args = {} as Record<AdvocateId, Advocate>;
    for (const r of ADVOCATES) {
      if (latest[r.id].status !== "done") return; // judges wait until all 4 succeed
      args[r.id] = latest[r.id].data as Advocate;
    }
    for (const j of JUDGES) {
      if (latest[j.id].status === "not_run" || latest[j.id].status === "waiting") void retryJudge(j.id, args);
    }
  }

  async function retryJudge(id: JudgeId, given?: Record<AdvocateId, Advocate>) {
    const advocates = given ?? currentArguments();
    if (!advocates) return;
    setRole(id, { status: "running" });
    try {
      const res = await fetch("/api/tribunal/judge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chargeSheet: ranWith, judge: id, advocates }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.result) {
        setRole(id, { status: "failed", reason: body?.error ?? `Request failed (HTTP ${res.status})` });
        return;
      }
      const r = body.result;
      if (r.status === "done") setRole(id, { status: "done", data: r.data, model: body.model });
      else setRole(id, { status: "failed", reason: r.reason, model: body.model });
    } catch {
      setRole(id, { status: "failed", reason: "Could not reach the server. Check your connection and try again." });
    }
  }

  async function run() {
    setRunCount((n) => n + 1);
    setRanWith(chargeSheet);
    setRunning(true);
    setError(null);
    setStates(initialStates());
    let ended = false;
    try {
      const res = await fetch("/api/tribunal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chargeSheet }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? `Request failed (HTTP ${res.status})`);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const event = JSON.parse(line) as TribunalEvent;
          if (event.type === "end") ended = true;
          handle(event);
        }
      }
      if (!ended) setError("The connection to the server ended before the run finished.");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      // A role still "running" here never got a result: show that as a failure, never as an answer.
      setStates((prev) => {
        const next = { ...prev };
        for (const id of Object.keys(next) as RoleId[]) {
          if (next[id].status === "running") {
            next[id] = { status: "failed", reason: "No result: the run ended before this role finished" };
          }
        }
        return next;
      });
      setRunning(false);
    }
  }

  const facts = extractFacts(ranWith);
  const judgeStates = Object.fromEntries(
    JUDGES.map((r) => [r.id, { status: states[r.id].status, data: states[r.id].data as Judge | undefined, model: states[r.id].model }]),
  ) as LiveRun["judges"];
  const judgesKey = JSON.stringify(judgeStates);
  useEffect(() => {
    onJudges?.({ facts: extractFacts(ranWith), judges: JSON.parse(judgesKey) });
  }, [judgesKey, ranWith, onJudges]);
  const anyJudgeDone = JUDGES.some((r) => states[r.id].status === "done");
  const anyArgument = ADVOCATES.some((r) => ["done", "failed"].includes(states[r.id].status));
  const judgesStarted = JUDGES.some((r) => states[r.id].status !== "waiting");

  return (
    <>
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <h2>
          <label htmlFor="charge-sheet">Charge sheet</label>
        </h2>
        <textarea
          id="charge-sheet"
          name="chargeSheet"
          value={chargeSheet}
          onChange={(e) => setChargeSheet(e.target.value)}
          rows={20}
          spellCheck={false}
        />
        <div className="run-row">
          <button type="button" onClick={run} disabled={running || empty}>
            Run Tribunal
          </button>
          {empty && <span className="hint">Paste a charge sheet to begin.</span>}
          {running && <span className="hint">The full run may take about a minute.</span>}
        </div>
      </section>

      <section className="status-row" aria-live="polite">
        {ALL_ROLES.map((r) => (
          <StatusChip key={r.id} name={r.name} status={states[r.id].status} />
        ))}
      </section>

      {anyArgument && (
        <section>
          <h2>Arguments</h2>
          <div className="columns">
            <div className="column">
              <h3 className="column-title">Defence</h3>
              <AdvocateSlot id="jon" states={states} onRetry={running ? undefined : retryAdvocate} />
              <AdvocateSlot id="tyrion" states={states} onRetry={running ? undefined : retryAdvocate} />
            </div>
            <div className="column">
              <h3 className="column-title">Prosecution</h3>
              <AdvocateSlot id="daenerys" states={states} onRetry={running ? undefined : retryAdvocate} />
              <AdvocateSlot id="greyworm" states={states} onRetry={running ? undefined : retryAdvocate} />
            </div>
          </div>
        </section>
      )}

      {judgesStarted && (
        <section>
          <h2>Verdicts</h2>
          <div className="verdicts">
            {JUDGES.map((r) => {
              const s = states[r.id];
              return (
                <VerdictBox
                  key={r.id}
                  name={r.name}
                  status={s.status}
                  data={s.data as Judge | undefined}
                  reason={s.reason}
                  model={s.model}
                  facts={facts}
                  onRetry={s.status === "failed" && !running && currentArguments() ? () => retryJudge(r.id) : undefined}
                />
              );
            })}
          </div>
          <p className="verdict-note">
            The verdicts are separate and are not combined. The final judgment is yours.
          </p>
        </section>
      )}

      {anyJudgeDone && !running && (
        <YourVerdict
          key={ranWith + String(runCount)}
          judges={Object.fromEntries(
            JUDGES.map((r) => [r.id, { status: states[r.id].status, verdict: (states[r.id].data as Judge | undefined)?.verdict }]),
          ) as Record<JudgeId, { status: string; verdict?: Judge["verdict"] }>}
        />
      )}
    </>
  );
}
