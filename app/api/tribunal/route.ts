import { NextResponse } from "next/server";
import { callGemini, missingEnv } from "@/lib/llm";
import { readPrompt } from "@/lib/prompts";
import { ADVOCATE_SCHEMA, validateAdvocate, type Advocate, type RoleResult } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 60;

/** One advocate: system = evidence rules + profile + JSON output format; input = charge sheet. */
async function runAdvocate(profileFile: string, chargeSheet: string): Promise<RoleResult<Advocate>> {
  const [evidenceRules, profile, outputFormat] = await Promise.all([
    readPrompt("evidence-rules.md"),
    readPrompt(profileFile),
    readPrompt("output/advocate-json.md"),
  ]);
  const system = [evidenceRules, profile, outputFormat].join("\n\n");

  const reply = await callGemini({ system, input: chargeSheet, jsonSchema: ADVOCATE_SCHEMA });
  if (!reply.ok) return { status: "failed", reason: reply.reason };
  return validateAdvocate(reply.text);
}

export async function POST(request: Request) {
  const missing = missingEnv();
  if (missing.length > 0) {
    return NextResponse.json(
      { error: `Server is missing ${missing.join(" and ")}` },
      { status: 500 },
    );
  }

  let chargeSheet: unknown;
  try {
    ({ chargeSheet } = await request.json());
  } catch {
    return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof chargeSheet !== "string" || !chargeSheet.trim()) {
    return NextResponse.json({ error: "Paste a charge sheet to begin." }, { status: 400 });
  }

  // Turn 2: only Jon Snow runs. The other advocates and the judges come later.
  const jon = await runAdvocate("advocates/jon-snow.md", chargeSheet);
  if (jon.status === "failed") console.error(`[tribunal] jon failed: ${jon.reason}`);

  return NextResponse.json({ roles: { jon } });
}
