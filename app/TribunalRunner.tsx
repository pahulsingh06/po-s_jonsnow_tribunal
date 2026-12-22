"use client";

import { useState } from "react";
import type { Advocate, RoleResult } from "@/lib/validate";

type Status = "waiting" | "running" | "done" | "failed";
type RoleState = { status: Status; data?: Advocate; reason?: string };

const JON = { key: "jon", name: "Jon Snow", side: "Defence" } as const;

function StatusChip({ name, status }: { name: string; status: Status }) {
  const label = status === "running" ? "running…" : status;
  return (
    <span className={`chip chip-${status}`}>
      {name}: {label}
    </span>
  );
}

function FailedCard({ name, reason }: { name: string; reason: string }) {
  return (
    <div className="card failed-card">
      <p className="failed-label">FAILED</p>
      <p>
        <strong>{name}</strong>
      </p>
      <p>{reason}</p>
    </div>
  );
}

function AdvocateCard({ name, side, data }: { name: string; side: string; data: Advocate }) {
  return (
    <div className="card advocate-card">
      <p className="side">{side}</p>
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

export default function TribunalRunner({ initialChargeSheet }: { initialChargeSheet: string }) {
  const [chargeSheet, setChargeSheet] = useState(initialChargeSheet);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jon, setJon] = useState<RoleState>({ status: "waiting" });

  const empty = chargeSheet.trim().length === 0;

  async function run() {
    setRunning(true);
    setError(null);
    setJon({ status: "running" });
    try {
      const res = await fetch("/api/tribunal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chargeSheet }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.roles) {
        setError(body?.error ?? `Request failed (HTTP ${res.status})`);
        setJon({ status: "waiting" });
        return;
      }
      const result = body.roles[JON.key] as RoleResult<Advocate> | undefined;
      if (!result) {
        setJon({ status: "failed", reason: "No result returned for this role" });
      } else if (result.status === "done") {
        setJon({ status: "done", data: result.data });
      } else {
        setJon({ status: "failed", reason: result.reason });
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setJon({ status: "waiting" });
    } finally {
      setRunning(false);
    }
  }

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
        </div>
      </section>

      <section className="status-row" aria-live="polite">
        <StatusChip name={JON.name} status={jon.status} />
      </section>

      {(jon.status === "done" || jon.status === "failed") && (
        <section>
          <h2>Arguments</h2>
          <div className="columns">
            <div>
              {jon.status === "done" && jon.data && (
                <AdvocateCard name={JON.name} side={JON.side} data={jon.data} />
              )}
              {jon.status === "failed" && <FailedCard name={JON.name} reason={jon.reason ?? ""} />}
            </div>
            <div />
          </div>
        </section>
      )}
    </>
  );
}
