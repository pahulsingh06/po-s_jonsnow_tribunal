# Context for the coding agent

## Project
The Tribunal: a Next.js web app that runs 4 AI advocates and 3 AI judges on a charge sheet and shows 3 separate verdicts. **`SPEC.md` is the source of truth. Read it before every task.**

## Stack
- Next.js (App Router), TypeScript, plain CSS or Tailwind. Keep dependencies minimal.
- LLM chosen by `LLM_PROVIDER` (`gemini` by default, or `openrouter`), called **only on the server** (an API route). Gemini via the official `@google/genai` package; OpenRouter via its HTTP API.
- Deploy target: Vercel.

## Folder layout
- `app/`: the page and the API route (`app/api/tribunal/route.ts`)
- `lib/`: LLM call, prompt building, JSON validation
- `prompts/`: the profiles, charge sheet, case summary and evidence rules, as markdown files. **The prompt text lives only here, never inside code.**
- `docs/`: the source asset pack (read only)
- `DECISIONS.md`: the audit trail

## Rules
1. **Never open, read, print or log `.env.local` or the API key**, and don't ask the user for it. Never hard-code or commit secrets. The key may only be read in server code via `process.env`, and must never reach the browser or the logs. Read `LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` from the environment, in `lib/secrets.ts` only. `.env.local` must be in `.gitignore`. Keep a `.env.example` with empty values.
2. Each of the 7 roles is a **separate** API call. A judge's prompt must never contain another judge's output.
3. Ask the model for JSON only, and validate every reply against the rules in SPEC.md §6. On any failure, return a FAILED result with a reason. **Never invent a default or placeholder answer.**
4. Copy the profile text from the asset pack faithfully. Don't rewrite or "improve" the profiles.
5. Work in small steps. Before writing code for a task, show a short numbered plan and wait for approval.
6. After each task:
   - Add an entry to `DECISIONS.md` (date, what was asked, what you did, what was checked, any open issues).
   - At the end of each build turn, commit (no Co-Authored-By line) and push to GitHub.
7. If something in SPEC.md is unclear or seems wrong, ask. Don't guess.
8. If the folder is not yet a git repository, run `git init` once.
9. Don't add features that aren't in SPEC.md (accounts, databases, history, extra styling libraries).
