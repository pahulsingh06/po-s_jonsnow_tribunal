import { readPrompt } from "@/lib/prompts";
import CaseSummary from "./CaseSummary";

export default async function Home() {
  const [caseSummary, chargeSheet] = await Promise.all([
    readPrompt("case-summary.md"),
    readPrompt("charge-sheet.md"),
  ]);

  return (
    <main>
      <header>
        <h1>The Tribunal</h1>
        <p className="tagline">
          Four AI advocates argue the case, two for the defence and two for the
          prosecution. Three AI judges then rule separately. Their verdicts are
          never combined: the final judgment is yours.
        </p>
      </header>

      <CaseSummary markdown={caseSummary} />

      <section className="card">
        <h2>
          <label htmlFor="charge-sheet">Charge sheet</label>
        </h2>
        <textarea
          id="charge-sheet"
          name="chargeSheet"
          defaultValue={chargeSheet}
          rows={20}
          spellCheck={false}
        />
        <button type="button" disabled>
          Run Tribunal
        </button>
      </section>
    </main>
  );
}
