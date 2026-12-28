import { callGemini, missingEnv } from "@/lib/llm";
import { readPrompt } from "@/lib/prompts";
import { runTribunal, type TribunalEvent } from "@/lib/tribunal";

export const runtime = "nodejs";
// A full run is 2 phases (advocates, then judges) of up to 60 s each, plus overhead.
// Vercel Hobby allows up to 300 s with Fluid compute (on by default); see DECISIONS.md.
export const maxDuration = 150;

/**
 * POST { chargeSheet } → a stream of NDJSON events (one JSON object per line):
 * "status" when a role starts, "result" when it finishes, then "end".
 * A missing key/model or an empty charge sheet is answered with a plain JSON error.
 */
export async function POST(request: Request) {
  const missing = missingEnv();
  if (missing.length > 0) {
    return Response.json({ error: `Server is missing ${missing.join(" and ")}` }, { status: 500 });
  }

  let chargeSheet: unknown;
  try {
    ({ chargeSheet } = await request.json());
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof chargeSheet !== "string" || !chargeSheet.trim()) {
    return Response.json({ error: "Paste a charge sheet to begin." }, { status: 400 });
  }
  const sheet = chargeSheet;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TribunalEvent) => {
        if (event.type === "result" && event.result.status === "failed") {
          console.error(`[tribunal] ${event.role} failed: ${event.result.reason}`);
        }
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        await runTribunal({ chargeSheet: sheet, callModel: callGemini, loadPrompt: readPrompt, emit });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[tribunal] run error: ${message}`);
        emit({ type: "error", message: `Server error: ${message}` });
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
