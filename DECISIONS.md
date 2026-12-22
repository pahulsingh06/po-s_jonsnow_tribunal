# Decisions (audit trail)

## 2026-12-22 · Turn 1: project scaffold and prompt files

**Asked:** Set up the project (git on branch `main`, remote `origin` → GitHub, Next.js App Router + TypeScript), update CLAUDE.md rule 6 to commit and push each build turn, add `.gitignore` and `.env.example`, extract the asset pack `.docx` into the prompt files listed in SPEC §4, write a ~120-word case summary, and build a basic page (title, case summary, charge sheet text box, disabled "Run Tribunal" button). No LLM calls yet.

**Done:**
- `git init`, branch renamed to `main`, remote `origin` set to `https://github.com/pahulsingh06/po-s_jonsnow_tribunal`.
- CLAUDE.md rule 6 now reads: "At the end of each build turn, commit (no Co-Authored-By line) and push to GitHub." (Earlier it said to commit but never push.) The user also set `includeCoAuthoredBy: false` in `.claude/settings.json`.
- Scaffolded Next.js by hand instead of `create-next-app`, because the folder already held `SPEC.md`, `CLAUDE.md`, `.claude/` and `docs/` and those must not be overwritten. Dependencies: `next`, `react`, `react-dom`; dev: `typescript`, `@types/*`. No Tailwind, no ESLint, and no `@google/genai` yet (it isn't needed until the first LLM call).
- `.gitignore` covers `node_modules`, `.next`, `.env`, `.env.local`, `.env*.local` and `.vercel`.
- `.env.example` (empty `GEMINI_API_KEY=` and `GEMINI_MODEL=`) was created by the user: the project's `Read(./.env.*)` deny rule also stops the agent from writing that file.
- `scripts/extract-docx.py` (Python standard library only) turns the `.docx` into markdown, keeping headings, lists and tables. `scripts/build-prompts.py` slices that text into the prompt files using the pack's own section markers (`ASSET 0n · …`, `## Required … output`, `SOURCES`). To regenerate:
  `python scripts/extract-docx.py "docs/The Tribunal_ the Jon Snow case asset pack.docx" <tmp>.md` then `python scripts/build-prompts.py <tmp>.md prompts`.
- Prompt files:
  - `prompts/evidence-rules.md`: "How to use this pack" (Purpose, Sequence, What counts as evidence, About the judges).
  - `prompts/charge-sheet.md`: all of Asset 01 (case record table, agreed facts, open questions, note to the judges, rules for using evidence, what's not allowed as evidence).
  - `prompts/advocates/{jon-snow,tyrion,daenerys,grey-worm}.md`: Assets 02–05, each followed by "Required advocate output".
  - `prompts/judges/{judge-a-kant,judge-b-mill,judge-c-arendt}.md`: Assets 06–08 with each judge's book table, each followed by "Required judge output".
  - `prompts/case-summary.md`: written by hand from the charge sheet only. Covers defendant, deceased, background, what happened, the question and the allowed verdicts.
- Formatting changes only, no changes to wording: each asset's name line became a `#` heading, the inline labels (Task, Background, …) became **bold**, and the page-break header "ASSET 01 · CHARGE SHEET · CONTINUED" was dropped.
- Page: `app/page.tsx` is a server component that reads `case-summary.md` and `charge-sheet.md` through `lib/prompts.ts` and shows the title, a one-line tagline, the case summary, the charge sheet in a textarea and a disabled "Run Tribunal" button. Plain CSS in `app/globals.css`.

**Checked:**
- A script compared every block of the 9 copied prompt files (markdown removed) with the extracted source: 0 mismatches.
- Mid-turn, the user deleted most of the generated files and `docs/`. They were restored from the git index (where they had been staged), not regenerated. Then the prompt files were regenerated from the restored `.docx` into a temp folder and diffed against `prompts/`: identical. While `.gitignore` was gone, `.env.local` showed as untracked. Nothing was committed in that state.
- Case summary: 136 words, labels included.
- `npm run build`: succeeded (Next 16.5.3, TypeScript 7.1.2). `/` prerenders as static. Next.js set `jsx: react-jsx` and added `.next/dev/types/**/*.ts` to `tsconfig.json` itself.
- The prerendered HTML contains the case summary, the charge sheet and `<button disabled>Run Tribunal`.
- `git check-ignore -v .env.local` → `.gitignore:13:.env*.local  .env.local`. `.env.local` doesn't appear in `git status`.

**Open issues:**
- The SPEC uses "defence" and the asset pack uses "Defense". The pack's spelling is kept inside the prompt files, and the page text uses the SPEC's spelling.
- On Vercel, the API route (turn 2) reads `prompts/` at runtime. If those files are missing from the serverless bundle, `outputFileTracingIncludes` will be needed in `next.config.ts`.
