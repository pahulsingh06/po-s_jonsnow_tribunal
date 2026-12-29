// "Try again" for one judge (SPEC §5): runs that judge alone on the 4 arguments the
// page already has. Relative .ts imports so tests can load this route directly.
import { ADVOCATES, JUDGES, type AdvocateId, type JudgeId } from "../../../../lib/roles.ts";
import { callModel, configProblem } from "../../../../lib/llm.ts";
import { readPrompt } from "../../../../lib/prompts.ts";
import { safeModel } from "../../../../lib/safe-model.ts";
import { redact } from "../../../../lib/secrets.ts";
import { extractFacts, NO_FACTS_ERROR } from "../../../../lib/facts.ts";
import { runJudge, VARIANTS, type Variant } from "../../../../lib/tribunal.ts";
import { validateAdvocate, type Advocate } from "../../../../lib/validate.ts";

export const runtime = "nodejs";
export const maxDuration = 90; // one judge: up to 60 s, plus overhead

/**
 * POST { chargeSheet, judge, advocates, variant? } → { result, model? }.
 * The 4 arguments come back from the browser, so each one is validated again
 * exactly like a model reply; anything else in the body is ignored. The judge
 * sees no other judge's ruling: there is no field for one.
 */
export async function POST(request: Request) {
  const problem = configProblem();
  if (problem) return Response.json({ error: problem }, { status: 500 });

  let body: { chargeSheet?: unknown; judge?: unknown; advocates?: unknown; variant?: unknown; modelSlot?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  const { chargeSheet, judge } = body;
  if (typeof chargeSheet !== "string" || !chargeSheet.trim()) {
    return Response.json({ error: "Paste a charge sheet to begin." }, { status: 400 });
  }
  if (extractFacts(chargeSheet).length === 0) {
    return Response.json({ error: NO_FACTS_ERROR }, { status: 400 });
  }
  if (typeof judge !== "string" || !JUDGES.some((r) => r.id === judge)) {
    return Response.json({ error: "Unknown judge" }, { status: 400 });
  }
  // Optional, for the bias experiments in scripts/analysis.mjs; the page never sends it.
  const variant = body.variant ?? "standard";
  if (typeof variant !== "string" || !(VARIANTS as readonly string[]).includes(variant)) {
    return Response.json({ error: "Unknown variant" }, { status: 400 });
  }
  // Optional, for the profile × model grid: one of the three configured judge models,
  // by slot name only. A model name can't be sent; the page never sends this.
  const modelSlot = body.modelSlot ?? judge;
  if (typeof modelSlot !== "string" || !JUDGES.some((r) => r.id === modelSlot)) {
    return Response.json({ error: "Unknown model slot" }, { status: 400 });
  }
  const given = (body.advocates ?? {}) as Record<string, unknown>;
  const advocates = {} as Record<AdvocateId, Advocate>;
  for (const role of ADVOCATES) {
    const checked = validateAdvocate(JSON.stringify(given[role.id] ?? null));
    if (checked.status !== "done") {
      return Response.json({ error: `The ${role.name} argument is missing or invalid: run the full Tribunal again.` }, { status: 400 });
    }
    advocates[role.id] = checked.data;
  }

  try {
    const { result, model } = await runJudge({
      judge: judge as JudgeId,
      chargeSheet,
      advocates,
      callModel,
      loadPrompt: readPrompt,
      variant: variant as Variant,
      modelSlot: modelSlot as JudgeId,
    });
    if (result.status !== "done") console.error(`[tribunal] ${judge} failed (try again)`);
    const safe = result.status === "done" ? result : { status: result.status, reason: redact(result.reason) };
    const shownModel = safeModel(model);
    return Response.json({ result: safe, ...(shownModel ? { model: shownModel } : {}) });
  } catch {
    console.error("[tribunal] try-again error");
    return Response.json({ error: "Server error: the judge could not be run." }, { status: 500 });
  }
}
