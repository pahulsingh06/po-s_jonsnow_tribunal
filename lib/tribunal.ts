// Runs the Tribunal (SPEC §5). Has no access to Gemini or the file system itself:
// the API route passes in `callModel` and `loadPrompt`, so tests can use fakes.
// Imports use .ts extensions so `node --test` can load this file directly.

import {
  ADVOCATES,
  FILES,
  JUDGES,
  NOT_RUN_REASON,
  type AdvocateId,
  type JudgeId,
  type RoleId,
} from "./roles.ts";
import { bookTitles, extractFacts, NO_FACTS_ERROR, numberedFacts } from "./facts.ts";
import {
  ADVOCATE_SCHEMA,
  JUDGE_SCHEMA,
  validateAdvocate,
  validateJudge,
  type Advocate,
  type Judge,
  type RoleResult,
} from "./validate.ts";

export type ModelReply = ({ ok: true; text: string } | { ok: false; reason: string }) & { model?: string };
/** `slot` picks the model: the advocates share one, each judge has its own (SPEC §3). */
export type CallModel = (req: {
  system: string;
  input: string;
  jsonSchema: unknown;
  slot: "advocates" | JudgeId;
}) => Promise<ModelReply>;
export type LoadPrompt = (file: string) => Promise<string>;

/** One line of the NDJSON stream the API route sends to the page. */
export type TribunalEvent =
  | { type: "status"; role: RoleId; status: "running" }
  | { type: "result"; role: RoleId; result: RoleResult<unknown>; model?: string }
  | { type: "error"; message: string }
  | { type: "end" };

export type Prompt = { system: string; input: string };

/**
 * How the 4 arguments are shown to a judge. "standard" is the normal order
 * (defence first, with names). The other two exist only for the bias experiments
 * in the analysis tab: "reversed" puts the prosecution first, and "anonymous"
 * hides the advocates' names (sides are kept).
 */
export type Variant = "standard" | "reversed" | "anonymous";
export const VARIANTS: readonly Variant[] = ["standard", "reversed", "anonymous"];

/** Advocate prompt: system = evidence rules + own profile + output format; input = charge sheet. */
export function buildAdvocatePrompt(
  parts: { evidenceRules: string; profile: string; outputFormat: string },
  chargeSheet: string,
): Prompt {
  return {
    system: [parts.evidenceRules, parts.profile, parts.outputFormat].join("\n\n"),
    input: chargeSheet,
  };
}

/**
 * Judge prompt: system = evidence rules + own profile + output format;
 * input = prompts/judge-input.md filled with the charge sheet and the 4 arguments.
 * It takes advocate outputs only: there is no way to pass it another judge's ruling.
 */
export function buildJudgePrompt(
  parts: { evidenceRules: string; profile: string; outputFormat: string; inputTemplate: string },
  chargeSheet: string,
  advocates: Record<AdvocateId, Advocate>,
  variant: Variant = "standard",
): Prompt {
  for (const slot of ["{{charge_sheet}}", "{{facts}}", "{{arguments}}"]) {
    if (!parts.inputTemplate.includes(slot)) throw new Error(`judge-input.md is missing ${slot}`);
  }
  const order = variant === "reversed" ? [...ADVOCATES].reverse() : [...ADVOCATES];
  const args = order.map((role, i) => ({
    advocate: variant === "anonymous" ? `Advocate ${i + 1}` : role.name,
    side: role.side,
    ...advocates[role.id],
  }));
  const values: Record<string, string> = {
    charge_sheet: chargeSheet.trim(),
    facts: numberedFacts(extractFacts(chargeSheet)),
    arguments: JSON.stringify(args, null, 2),
  };
  // One pass, with a function, so text inside the charge sheet is never re-substituted.
  const input = parts.inputTemplate.replace(/\{\{(charge_sheet|facts|arguments)\}\}/g, (_, key: string) => values[key]);
  return {
    system: [parts.evidenceRules, parts.profile, parts.outputFormat].join("\n\n"),
    input,
  };
}

export type Answer<T> = { result: RoleResult<T>; model?: string };

async function ask<T>(
  prompt: Prompt,
  jsonSchema: unknown,
  slot: "advocates" | JudgeId,
  validate: (text: string) => RoleResult<T>,
  callModel: CallModel,
): Promise<Answer<T>> {
  const reply = await callModel({ ...prompt, jsonSchema, slot });
  if (!reply.ok) return { result: { status: "failed", reason: reply.reason }, model: reply.model };
  return { result: validate(reply.text), model: reply.model };
}

/** The shared prompt files every run needs. */
async function loadShared(loadPrompt: LoadPrompt) {
  const [evidenceRules, advocateFormat, judgeFormat, judgeInput] = await Promise.all([
    loadPrompt(FILES.evidenceRules),
    loadPrompt(FILES.advocateFormat),
    loadPrompt(FILES.judgeFormat),
    loadPrompt(FILES.judgeInput),
  ]);
  return { evidenceRules, advocateFormat, judgeFormat, judgeInput };
}

/**
 * One advocate on its own: its profile, the evidence rules and the charge sheet only.
 * Used by the full run and by "Try again" on a failed advocate.
 */
export async function runAdvocate(opts: {
  advocate: AdvocateId;
  chargeSheet: string;
  callModel: CallModel;
  loadPrompt: LoadPrompt;
}): Promise<Answer<Advocate>> {
  const role = ADVOCATES.find((r) => r.id === opts.advocate);
  if (!role) throw new Error("Unknown advocate");
  const { evidenceRules, advocateFormat } = await loadShared(opts.loadPrompt);
  const profile = await opts.loadPrompt(role.profile);
  const prompt = buildAdvocatePrompt({ evidenceRules, profile, outputFormat: advocateFormat }, opts.chargeSheet);
  return ask(prompt, ADVOCATE_SCHEMA, "advocates", validateAdvocate, opts.callModel);
}

/**
 * One judge on its own: its profile, the charge sheet and the 4 arguments only.
 * Used by the full run, by "Try again" on a failed judge, and by the analysis script.
 */
export async function runJudge(opts: {
  judge: JudgeId;
  chargeSheet: string;
  advocates: Record<AdvocateId, Advocate>;
  callModel: CallModel;
  loadPrompt: LoadPrompt;
  variant?: Variant;
  /**
   * Analysis only (the profile × model grid): run this judge's profile on another
   * judge's configured model. Defaults to the judge's own model.
   */
  modelSlot?: JudgeId;
}): Promise<Answer<Judge>> {
  const role = JUDGES.find((r) => r.id === opts.judge);
  if (!role) throw new Error("Unknown judge");
  const shared = await loadShared(opts.loadPrompt);
  const profile = await opts.loadPrompt(role.profile);
  const prompt = buildJudgePrompt(
    { evidenceRules: shared.evidenceRules, profile, outputFormat: shared.judgeFormat, inputTemplate: shared.judgeInput },
    opts.chargeSheet,
    opts.advocates,
    opts.variant ?? "standard",
  );
  const facts = extractFacts(opts.chargeSheet);
  if (facts.length === 0) return { result: { status: "failed", reason: NO_FACTS_ERROR } };
  const check = { factIds: facts.map((f) => f.id), bookTitles: bookTitles(profile) };
  return ask(prompt, JUDGE_SCHEMA, opts.modelSlot ?? role.id, (text) => validateJudge(text, check), opts.callModel);
}

export async function runTribunal(opts: {
  chargeSheet: string;
  callModel: CallModel;
  loadPrompt: LoadPrompt;
  emit: (event: TribunalEvent) => void;
}): Promise<{
  advocates: Record<AdvocateId, RoleResult<Advocate>>;
  judges: Record<JudgeId, RoleResult<Judge>>;
}> {
  const { chargeSheet, callModel, loadPrompt, emit } = opts;

  // Phase 1: the 4 advocates, in parallel. Each sees only its own profile.
  const advocateEntries = await Promise.all(
    ADVOCATES.map(async (role) => {
      emit({ type: "status", role: role.id, status: "running" });
      const { result, model } = await runAdvocate({ advocate: role.id, chargeSheet, callModel, loadPrompt });
      emit({ type: "result", role: role.id, result, model });
      return [role.id, result] as const;
    }),
  );
  const advocates = Object.fromEntries(advocateEntries) as Record<AdvocateId, RoleResult<Advocate>>;

  // Phase 2 runs only if all 4 advocates succeeded (SPEC §5.3–5.4).
  const arguments4 = {} as Record<AdvocateId, Advocate>;
  for (const role of ADVOCATES) {
    const r = advocates[role.id];
    if (r.status === "done") arguments4[role.id] = r.data;
  }
  if (Object.keys(arguments4).length !== ADVOCATES.length) {
    const judges = {} as Record<JudgeId, RoleResult<Judge>>;
    for (const role of JUDGES) {
      judges[role.id] = { status: "not_run", reason: NOT_RUN_REASON };
      emit({ type: "result", role: role.id, result: judges[role.id] });
    }
    return { advocates, judges };
  }

  // Phase 2: the 3 judges, in parallel. Each prompt is built from its own profile
  // and the 4 arguments only, and each judge uses its own model.
  const judgeEntries = await Promise.all(
    JUDGES.map(async (role) => {
      emit({ type: "status", role: role.id, status: "running" });
      const { result, model } = await runJudge({ judge: role.id, chargeSheet, advocates: arguments4, callModel, loadPrompt });
      emit({ type: "result", role: role.id, result, model });
      return [role.id, result] as const;
    }),
  );
  const judges = Object.fromEntries(judgeEntries) as Record<JudgeId, RoleResult<Judge>>;

  return { advocates, judges };
}
