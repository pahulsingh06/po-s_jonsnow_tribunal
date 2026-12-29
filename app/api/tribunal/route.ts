// Relative .ts imports so tests can load this route directly with `node --test`.
import { callModel, configProblem } from "../../../lib/llm.ts";
import { readPrompt } from "../../../lib/prompts.ts";
import { redact } from "../../../lib/secrets.ts";
import { safeModel } from "../../../lib/safe-model.ts";
import { extractFacts, NO_FACTS_ERROR } from "../../../lib/facts.ts";
import { runTribunal, type TribunalEvent } from "../../../lib/tribunal.ts";

export const runtime = "nodejs";
// A full run is 2 phases (advocates, then judges) of up to 60 s each, plus overhead.
// Vercel Hobby allows up to 300 s with Fluid compute, turned on in vercel.json; see DECISIONS.md.
export const maxDuration = 150;

/**
 * Make an event safe for the browser: only results and FAILED reasons leave the
 * server, and every reason goes through redact().
 */
function safeEvent(event: TribunalEvent): TribunalEvent {
  if (event.type === "result") {
    const model = safeModel(event.model);
    const result =
      event.result.status === "done" ? event.result : { status: event.result.status, reason: redact(event.result.reason) };
    return { type: "result", role: event.role, result, ...(model ? { model } : {}) };
  }
  if (event.type === "error") return { type: "error", message: redact(event.message) };
  return event;
}

/**
 * POST { chargeSheet } → a stream of NDJSON events (one JSON object per line):
 * "status" when a role starts, "result" when it finishes, then "end".
 * A missing key/model or an empty charge sheet is answered with a plain JSON error.
 */
export async function POST(request: Request) {
  const problem = configProblem();
  if (problem) return Response.json({ error: problem }, { status: 500 });

  let chargeSheet: unknown;
  try {
    ({ chargeSheet } = await request.json());
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof chargeSheet !== "string" || !chargeSheet.trim()) {
    return Response.json({ error: "Paste a charge sheet to begin." }, { status: 400 });
  }
  if (extractFacts(chargeSheet).length === 0) {
    return Response.json({ error: NO_FACTS_ERROR }, { status: 400 });
  }
  const sheet = chargeSheet;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TribunalEvent) => {
        // Logs: role and status only, never reasons, prompts or replies.
        if (event.type === "result" && event.result.status === "failed") {
          console.error(`[tribunal] ${event.role} failed`);
        }
        controller.enqueue(encoder.encode(JSON.stringify(safeEvent(event)) + "\n"));
      };
      try {
        await runTribunal({ chargeSheet: sheet, callModel, loadPrompt: readPrompt, emit });
      } catch (err) {
        // Never forward or log the exception text: it could contain anything.
        const code = (err as { code?: unknown })?.code;
        console.error(`[tribunal] run error${typeof code === "string" && /^[A-Z_]{1,32}$/.test(code) ? ` (${code})` : ""}`);
        emit({ type: "error", message: "Server error: the run could not be completed." });
      }
      emit({ type: "end" });
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
