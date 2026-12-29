// "Try again" for one advocate (SPEC §5): reruns that advocate alone on the charge
// sheet. Relative .ts imports so tests can load this route directly.
import { ADVOCATES, type AdvocateId } from "../../../../lib/roles.ts";
import { extractFacts, NO_FACTS_ERROR } from "../../../../lib/facts.ts";
import { callModel, configProblem } from "../../../../lib/llm.ts";
import { readPrompt } from "../../../../lib/prompts.ts";
import { safeModel } from "../../../../lib/safe-model.ts";
import { redact } from "../../../../lib/secrets.ts";
import { runAdvocate } from "../../../../lib/tribunal.ts";

export const runtime = "nodejs";
export const maxDuration = 90; // one advocate: up to 60 s, plus overhead

/** POST { chargeSheet, advocate } → { result, model? }. Sees no other advocate's argument. */
export async function POST(request: Request) {
  const problem = configProblem();
  if (problem) return Response.json({ error: problem }, { status: 500 });

  let body: { chargeSheet?: unknown; advocate?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  const { chargeSheet, advocate } = body;
  if (typeof chargeSheet !== "string" || !chargeSheet.trim()) {
    return Response.json({ error: "Paste a charge sheet to begin." }, { status: 400 });
  }
  if (extractFacts(chargeSheet).length === 0) {
    return Response.json({ error: NO_FACTS_ERROR }, { status: 400 });
  }
  if (typeof advocate !== "string" || !ADVOCATES.some((r) => r.id === advocate)) {
    return Response.json({ error: "Unknown advocate" }, { status: 400 });
  }

  try {
    const { result, model } = await runAdvocate({ advocate: advocate as AdvocateId, chargeSheet, callModel, loadPrompt: readPrompt });
    if (result.status !== "done") console.error(`[tribunal] ${advocate} failed (try again)`);
    const safe = result.status === "done" ? result : { status: result.status, reason: redact(result.reason) };
    const shownModel = safeModel(model);
    return Response.json({ result: safe, ...(shownModel ? { model: shownModel } : {}) });
  } catch {
    console.error("[tribunal] try-again error");
    return Response.json({ error: "Server error: the advocate could not be run." }, { status: 500 });
  }
}
