# The Tribunal

Put one decision on trial: four AI advocates argue it, three AI judges rule on it separately, and the final judgment stays with you.

**Live app:** https://po-s-jonsnow-tribunal.vercel.app/

## What it does

The Tribunal runs one case, TRB-JS-001: was Jon Snow justified in killing Daenerys Targaryen? (from the TV series *Game of Thrones*). The site has two tabs.

**Run the Trial**
- **Four advocates** argue the case: two for the defence (Jon Snow, Tyrion Lannister) and two for the prosecution (Daenerys Targaryen, Grey Worm). Each one is a separate call to Gemini and sees only its own profile, the evidence rules and the charge sheet.
- **Three judges** then rule separately: Judge A (Duty and Right, based on Kant), Judge B (Harm and Liberty, based on Mill) and Judge C (Power and Responsibility, based on Arendt). Each judge sees the four arguments but never another judge's ruling, and **each judge runs on a different Gemini model**, shown on its card.
- **Every judge reason cites the agreed facts it relies on** (F1–F8, numbered from the charge sheet). The server rejects a reason that cites no fact or a fact that doesn't exist.
- **The three verdicts are shown side by side and never combined.** Every reply must be valid JSON in the required format. A reply that isn't is shown as FAILED with a reason, never as a verdict. A failed judge has a **Try again** button.
- **Your verdict:** after reading the rulings, pick your own verdict and see which judges agree with you. Nothing is saved.

**Behind the Verdicts** checks the judges rather than the case:
- **Fact-citation map:** which facts each judge relied on, for the current run and over all analysis runs.
- **Verdict stability:** each judge ruled 5 times on the same arguments. Does it keep its verdict?
- **Bias experiments:** does a judge's verdict move when the prosecution goes first (order bias), or when the advocates' names are hidden (speaker bias)?
- **Profile × model:** every judge profile on every judge model (3 × 3), to tell whether a verdict comes from the philosophy or from the model.

**Current status (29 Dec 2026):** the full Tribunal runs (a full run takes about 20–30 seconds). Latest analysis (`analysis/report.json`):
- **All three judges were stable:** Judge A NOT JUSTIFIED 5/5, Judge B JUSTIFIED 5/5, Judge C NOT JUSTIFIED 5/5.
- **No judge's verdict moved** in either bias test.
- **The judges rest on different facts.** Judge B always cites the bells, the speech and Tyrion's warning. Judge C always cites "no trial, no warning". Judge A cites every fact.

Gemini's free tier is sometimes overloaded (503): a role that still fails after the retries is shown as FAILED, so run it again or press Try again. See [DECISIONS.md](DECISIONS.md).

## Run it locally

You need Node.js 23 or later and your own Gemini API key from [Google AI Studio](https://aistudio.google.com/).

1. Install the dependencies (this also turns on the pre-commit secret check):
   ```
   npm install
   ```
2. Copy `.env.example` to `.env.local`, then fill in your own values (see below). `.env.local` is in `.gitignore`, so never commit it.
3. Start the app, then open http://localhost:3000:
   ```
   npm run dev
   ```
4. Build, then run the tests. These make no calls to Gemini; the bundle test checks the build output:
   ```
   npm run build
   npm test
   ```

## Settings

Set these in `.env.local`, and in Vercel's environment variables for the live app:

| Variable | What it is |
|---|---|
| `GEMINI_API_KEY` | Your Gemini API key. |
| `GEMINI_MODEL` | The model the 4 advocates share, e.g. `gemini-3.5-flash-lite`. Copy model IDs exactly as Google AI Studio shows them. |
| `GEMINI_MODEL_JUDGE_A` | Judge A's model, e.g. `gemini-helium`. |
| `GEMINI_MODEL_JUDGE_B` | Judge B's model, e.g. `gemini-3.5-flash-lite`. |
| `GEMINI_MODEL_JUDGE_C` | Judge C's model, e.g. `gemini-3.1-flash-lite`. |

Use three different judge models. A judge whose variable is missing fails on its own with "Server is missing GEMINI_MODEL_JUDGE_A": it never borrows another model. Restart `npm run dev` after changing `.env.local`.

## Making the analysis report

The Behind the Verdicts tab reads `analysis/report.json`. To make a new one, start the app and, in a second terminal, run:
```
npm run analysis
```
Options: `--runs 5` (standard runs per judge), `--bias-runs 3` (runs per bias condition), `--url http://localhost:3000`. The script calls the running app over HTTP, so it never sees the API key. It runs the advocates once, then calls each judge many times on the same arguments, so any change in a verdict comes from the judge alone. A run makes about 40 calls, so mind the free-tier limits. Commit the new report, then rebuild or redeploy. For the profile × model grid, run `npm run analysis -- --crossed` (1 run per cell, one call at a time, 5 s apart; it stops and saves on the first 429).

## Key security

The keys are protected by how the code is built, not by asking anyone (or any AI) to be careful:

- **One place reads the keys.** `lib/secrets.ts` is the only file that reads environment variables. It is marked server-only, so the build fails if browser code imports it. A test fails if any other file reads `process.env`.
- **Nothing raw leaves the server.** The browser receives only results and short FAILED reasons that we wrote ourselves, chosen by status code, such as "API key rejected (401)" or "Provider overloaded (503) after 3 attempts". Provider error text and request headers are never forwarded, and every message also goes through `redact()`, which removes the key and anything shaped like a key.
- **Logs show status codes only**, never prompts, replies, headers or keys.
- **Git refuses secrets.** A pre-commit check (`.githooks/pre-commit`, set up by `npm install`) blocks any commit that stages a `.env` file other than `.env.example`, or a file containing something that looks like an API key.
- **Tests prove it.** With fake keys, the tests force every error path (bad key, 404, 429, 503, timeout, network error, bad JSON) and check that the key appears in no response, error message or log line. They also scan the built browser files for key names and key-shaped values. A git-history scan found no key in any commit.

## Coding agent

This project was built by directing the coding agent **Claude Code** (Anthropic). Its context file is [CLAUDE.md](CLAUDE.md), kept from the first day and updated as the project changed. Each task followed the same loop: a numbered plan, approval, the change, tests, an entry in [DECISIONS.md](DECISIONS.md), then a commit and push.

## Project documents

- [SPEC.md](SPEC.md): the specification and the source of truth.
- [DECISIONS.md](DECISIONS.md): the audit trail for each build turn (what was asked, what was done, what was checked).

## How it is built

Next.js (App Router, TypeScript) with plain CSS. Gemini (through `@google/genai`) is called only on the server, from `app/api/tribunal/route.ts` (full run) and `app/api/tribunal/judge/route.ts` (one judge: Try again and the analysis script), via `lib/llm.ts`.
- **Prompts:** the prompt text lives in `prompts/`, extracted from the asset pack in `docs/` by `scripts/extract-docx.py` and `scripts/build-prompts.py`.
- **Run order:** 4 advocates in parallel, then 3 judges in parallel, in `lib/tribunal.ts`.
- **Validation and facts:** fact numbering is in `lib/facts.ts`, validation in `lib/validate.ts`, the retry policy in `lib/retry.ts`.
- **Page:** the tabs are in `app/TribunalApp.tsx`, the analysis view in `app/AnalysisTab.tsx` (helpers in `lib/analysis.ts`), and the report script is `scripts/analysis.mjs`.
- **Tests:** in `tests/`.

The API route streams one status line per role, so the page shows each role's progress live.
