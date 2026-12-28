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
import {
  ADVOCATE_SCHEMA,
  JUDGE_SCHEMA,
  validateAdvocate,
  validateJudge,
  type Advocate,
  type Judge,
  type RoleResult,
} from "./validate.ts";

export type ModelReply = { ok: true; text: string } | { ok: false; reason: string };
export type CallModel = (req: { system: string; input: string; jsonSchema: unknown }) => Promise<ModelReply>;
export type LoadPrompt = (file: string) => Promise<string>;

/** One line of the NDJSON stream the API route sends to the page. */
export type TribunalEvent =
  | { type: "status"; role: RoleId; status: "running" }
  | { type: "result"; role: RoleId; result: RoleResult<unknown> }
  | { type: "error"; message: string }
  | { type: "end" };

export type Prompt = { system: string; input: string };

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
): Prompt {
  for (const slot of ["{{charge_sheet}}", "{{arguments}}"]) {
    if (!parts.inputTemplate.includes(slot)) throw new Error(`judge-input.md is missing ${slot}`);
  }
  const args = ADVOCATES.map((role) => ({
    advocate: role.name,
    side: role.side,
    ...advocates[role.id],
  }));
  const values: Record<string, string> = {
    charge_sheet: chargeSheet.trim(),
    arguments: JSON.stringify(args, null, 2),
  };
  // One pass, with a function, so text inside the charge sheet is never re-substituted.
  const input = parts.inputTemplate.replace(/\{\{(charge_sheet|arguments)\}\}/g, (_, key: string) => values[key]);
  return {
    system: [parts.evidenceRules, parts.profile, parts.outputFormat].join("\n\n"),
    input,
  };
}

async function ask<T>(
  prompt: Prompt,
  jsonSchema: unknown,
  validate: (text: string) => RoleResult<T>,
  callModel: CallModel,
): Promise<RoleResult<T>> {
  const reply = await callModel({ ...prompt, jsonSchema });
  if (!reply.ok) return { status: "failed", reason: reply.reason };
  return validate(reply.text);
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

  const [evidenceRules, advocateFormat, judgeFormat, judgeInput] = await Promise.all([
    loadPrompt(FILES.evidenceRules),
    loadPrompt(FILES.advocateFormat),
    loadPrompt(FILES.judgeFormat),
    loadPrompt(FILES.judgeInput),
  ]);

  // Phase 1: the 4 advocates, in parallel. Each sees only its own profile.
  const advocateEntries = await Promise.all(
    ADVOCATES.map(async (role) => {
      const profile = await loadPrompt(role.profile);
      const prompt = buildAdvocatePrompt({ evidenceRules, profile, outputFormat: advocateFormat }, chargeSheet);
      emit({ type: "status", role: role.id, status: "running" });
      const result = await ask(prompt, ADVOCATE_SCHEMA, validateAdvocate, callModel);
      emit({ type: "result", role: role.id, result });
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

  // Phase 2: the 3 judges, in parallel. Each prompt is built before any judge
  // replies, from its own profile and the 4 arguments only.
  const judgeEntries = await Promise.all(
    JUDGES.map(async (role) => {
      const profile = await loadPrompt(role.profile);
      const prompt = buildJudgePrompt(
        { evidenceRules, profile, outputFormat: judgeFormat, inputTemplate: judgeInput },
        chargeSheet,
        arguments4,
      );
      emit({ type: "status", role: role.id, status: "running" });
      const result = await ask(prompt, JUDGE_SCHEMA, validateJudge, callModel);
      emit({ type: "result", role: role.id, result });
      return [role.id, result] as const;
    }),
  );
  const judges = Object.fromEntries(judgeEntries) as Record<JudgeId, RoleResult<Judge>>;

  return { advocates, judges };
}
