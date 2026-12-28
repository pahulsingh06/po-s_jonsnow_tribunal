// Runs the Tribunal (SPEC §5). Has no access to Gemini or the file system itself:
// the API route passes in `callModel` and `loadPrompt`, so tests can use fakes.
// Imports use .ts extensions so `node --test` can load this file directly.

import { ADVOCATES, FILES, type AdvocateId, type RoleId } from "./roles.ts";
import { ADVOCATE_SCHEMA, validateAdvocate, type Advocate, type RoleResult } from "./validate.ts";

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

async function runAdvocate(
  prompt: Prompt,
  callModel: CallModel,
): Promise<RoleResult<Advocate>> {
  const reply = await callModel({ ...prompt, jsonSchema: ADVOCATE_SCHEMA });
  if (!reply.ok) return { status: "failed", reason: reply.reason };
  return validateAdvocate(reply.text);
}

export async function runTribunal(opts: {
  chargeSheet: string;
  callModel: CallModel;
  loadPrompt: LoadPrompt;
  emit: (event: TribunalEvent) => void;
}): Promise<{ advocates: Record<AdvocateId, RoleResult<Advocate>> }> {
  const { chargeSheet, callModel, loadPrompt, emit } = opts;

  const [evidenceRules, advocateFormat] = await Promise.all([
    loadPrompt(FILES.evidenceRules),
    loadPrompt(FILES.advocateFormat),
  ]);

  // Phase 1: the 4 advocates, in parallel. Each sees only its own profile.
  const advocateEntries = await Promise.all(
    ADVOCATES.map(async (role) => {
      const profile = await loadPrompt(role.profile);
      const prompt = buildAdvocatePrompt({ evidenceRules, profile, outputFormat: advocateFormat }, chargeSheet);
      emit({ type: "status", role: role.id, status: "running" });
      const result = await runAdvocate(prompt, callModel);
      emit({ type: "result", role: role.id, result });
      return [role.id, result] as const;
    }),
  );
  const advocates = Object.fromEntries(advocateEntries) as Record<AdvocateId, RoleResult<Advocate>>;

  return { advocates };
}
