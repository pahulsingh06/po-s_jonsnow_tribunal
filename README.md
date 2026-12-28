# The Tribunal

Put one decision on trial: four AI advocates argue it, three AI judges rule on it separately, and the final judgment stays with you.

**Live app:** https://po-s-jonsnow-tribunal.vercel.app/

## What it does

The Tribunal runs one case, TRB-JS-001: was Jon Snow justified in killing Daenerys Targaryen? (from the TV series *Game of Thrones*).

- **Four advocates** argue the case: two for the defence (Jon Snow, Tyrion Lannister) and two for the prosecution (Daenerys Targaryen, Grey Worm). Each one is a separate call to Gemini and sees only its own profile, the evidence rules and the charge sheet.
- **Three judges** then rule separately: Judge A (Duty and Right, based on Kant), Judge B (Harm and Liberty, based on Mill) and Judge C (Power and Responsibility, based on Arendt). Each judge sees the four arguments but never another judge's ruling.
- **The three verdicts are shown side by side and never combined.** Every reply must be valid JSON in the required format. A reply that isn't is shown as FAILED with a reason, never as a verdict.

**Current status:** the full Tribunal runs. All 4 advocates run in parallel, then, if all 4 succeed, the 3 judges run in parallel and their verdicts are shown in 3 separate boxes. A full run takes about 20–30 seconds. Gemini's free tier is sometimes overloaded: an advocate that still fails after the retries is shown as FAILED, and the judges are then marked "Not run: an advocate failed." Just run it again. See [DECISIONS.md](DECISIONS.md).

## Run it locally

You need Node.js 23 or later, and your own Gemini API key from [Google AI Studio](https://aistudio.google.com/).

1. Install the dependencies:
   ```
   npm install
   ```
2. Copy `.env.example` to `.env.local`, then fill in your own values:
   ```
   GEMINI_API_KEY=your-key
   GEMINI_MODEL=a-gemini-flash-lite-model-id
   ```
   Copy the model ID exactly as Google AI Studio shows it. `.env.local` is in `.gitignore`, so never commit it.
3. Start the app, then open http://localhost:3000:
   ```
   npm run dev
   ```
4. Run the tests (these make no calls to Gemini):
   ```
   npm test
   ```

## Project documents

- [SPEC.md](SPEC.md): the specification and the source of truth.
- [DECISIONS.md](DECISIONS.md): the audit trail for each build turn (what was asked, what was done, what was checked).

## How it is built

Next.js (App Router, TypeScript) with plain CSS. Gemini is called only on the server, through `@google/genai` in `app/api/tribunal/route.ts`. The prompt text lives in `prompts/`, extracted from the asset pack in `docs/` by `scripts/extract-docx.py` and `scripts/build-prompts.py`. The run order (4 advocates in parallel, then 3 judges in parallel) is in `lib/tribunal.ts`, validation in `lib/validate.ts`, the retry policy in `lib/retry.ts`, and the tests in `tests/`. The API route streams one status line per role, so the page shows each role's progress live.
