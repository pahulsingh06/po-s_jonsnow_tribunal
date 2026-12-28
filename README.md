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

You need Node.js 23 or later, and your own API key for one of the two providers: [Google AI Studio](https://aistudio.google.com/) (Gemini) or [OpenRouter](https://openrouter.ai/).

1. Install the dependencies (this also turns on the pre-commit secret check):
   ```
   npm install
   ```
2. Copy `.env.example` to `.env.local`, then fill in your own values for the provider you want (see below). `.env.local` is in `.gitignore`, so never commit it.
3. Start the app, then open http://localhost:3000:
   ```
   npm run dev
   ```
4. Build, then run the tests. These make no calls to any provider; the bundle test checks the build output:
   ```
   npm run build
   npm test
   ```

## Choosing a provider

Set `LLM_PROVIDER` in `.env.local` (and in Vercel's environment variables for the live app). Only the chosen provider's key and model are needed.

| `LLM_PROVIDER` | Also set | Notes |
|---|---|---|
| `gemini`, or leave it empty | `GEMINI_API_KEY`, `GEMINI_MODEL` | The default. Copy the model ID exactly as Google AI Studio shows it (a Flash-Lite model). The free tier is sometimes overloaded (503). |
| `openrouter` | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Copy the model ID from openrouter.ai, e.g. `vendor/model-name`. Pick a model that supports structured outputs: the app asks for JSON and won't fall back to free text. Free `:free` models allow about 20 requests a minute and 50 a day; a full run is 7 requests. |

Example `.env.local` for OpenRouter:
```
LLM_PROVIDER=openrouter
OPENROUTER_API_KEY=your-openrouter-key
OPENROUTER_MODEL=vendor/model-name
```

Restart `npm run dev` after changing `.env.local`. If a setting is missing, the page shows which one, for example "Server is missing OPENROUTER_API_KEY".

## Key security

The keys are protected by how the code is built, not by asking anyone (or any AI) to be careful:

- **One place reads the keys.** `lib/secrets.ts` is the only file that reads environment variables. It is marked server-only, so the build fails if browser code imports it. A test fails if any other file reads `process.env`.
- **Nothing raw leaves the server.** The browser receives only results and short FAILED reasons that we wrote ourselves, chosen by status code, such as "API key rejected (401)" or "Provider overloaded (503) after 3 attempts". Provider error text and request headers are never forwarded, and every message also goes through `redact()`, which removes both keys and anything shaped like a key.
- **Logs show status codes only**, never prompts, replies, headers or keys.
- **Git refuses secrets.** A pre-commit check (`.githooks/pre-commit`, set up by `npm install`) blocks any commit that stages a `.env` file other than `.env.example`, or a file containing something that looks like an API key.
- **Tests prove it.** With fake keys, the tests force every error path (bad key, 404, 429, 503, timeout, network error, bad JSON) for both providers, and check that the key appears in no response, error message or log line. They also scan the built browser files for key names and key-shaped values.

## Project documents

- [SPEC.md](SPEC.md): the specification and the source of truth.
- [DECISIONS.md](DECISIONS.md): the audit trail for each build turn (what was asked, what was done, what was checked).

## How it is built

Next.js (App Router, TypeScript) with plain CSS. The LLM (Gemini through `@google/genai`, or OpenRouter over HTTP) is called only on the server, from `app/api/tribunal/route.ts` via `lib/llm.ts`. The prompt text lives in `prompts/`, extracted from the asset pack in `docs/` by `scripts/extract-docx.py` and `scripts/build-prompts.py`. The run order (4 advocates in parallel, then 3 judges in parallel) is in `lib/tribunal.ts`, validation in `lib/validate.ts`, the retry policy in `lib/retry.ts`, and the tests in `tests/`. The API route streams one status line per role, so the page shows each role's progress live.
