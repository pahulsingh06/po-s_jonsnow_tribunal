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

## 2026-12-22 · Housekeeping: removed the .pptx from docs/

**Asked:** Remove `docs/Session 4_ the Tribunal, agentic workflow, design and documentation.pptx` from the folder and from git tracking, and keep the `.docx`.

**Done:** `git rm` on the .pptx. `docs/` now holds only the asset pack `.docx`, which is the only source the prompt files are built from.

**Note:** The .pptx is still in the history of the first commit (`5c680dc`), which is already on GitHub. Removing it from history would mean rewriting history and force-pushing, which this project doesn't do.

## 2026-12-22 · Turn 2: Jon Snow advocate end to end

**Asked:** Get one advocate (Jon Snow) working end to end: a Gemini call in `lib/llm.ts` (env vars, JSON output, 60 s timeout), validation of the reply in `lib/validate.ts` (SPEC §6), `app/api/tribunal/route.ts` running only Jon, and an enabled Run button that shows "running…", then Jon's argument or a red FAILED card, plus a clear error if the key or model is missing.

**Done:**
- Added `@google/genai` (3.12.0) and `server-only`.
- `prompts/output/advocate-json.md` (new, approved by the user): "Reply with JSON only" plus the advocate JSON template copied from SPEC §6. It's needed because the profiles describe the output in prose but don't give the JSON key names, and prompt text may not live in code.
- `lib/llm.ts` (server only):
  - `callGemini({ system, input, jsonSchema })` reads `GEMINI_API_KEY` and `GEMINI_MODEL` from `process.env` and sets `responseMimeType: "application/json"` plus `responseJsonSchema`.
  - It has a 60 s timeout (AbortController plus a race, so it fires even if the SDK ignores the abort) and never throws: every problem comes back as `{ ok: false, reason }`.
  - Error text is scrubbed of the API key and cut to 300 characters. `missingEnv()` reports variable names only.
  - It uses API version `v1beta`, because the SDK defaults to `v1`, where newer models and `responseJsonSchema` may not be available.
- `lib/validate.ts`:
  - `validateAdvocate(text)` returns `{ status: "done", data }` or `{ status: "failed", reason }`.
  - A reply fails if it isn't strict JSON (no fence stripping), isn't an object, has a missing or empty field (including `strongest_point_against.objection/answer`), has an `argument` with other than exactly 3 non-empty points, or has a `closing` over 120 words (split on whitespace).
  - Extra fields are ignored and no defaults are filled in.
  - `ADVOCATE_SCHEMA` (structure only, no descriptions) is sent to Gemini.
- `app/api/tribunal/route.ts` (POST `{ chargeSheet }`, `runtime = "nodejs"`, `maxDuration = 60`):
  - A missing key or model returns `500 { error: "Server is missing …" }` without calling Gemini. An empty charge sheet returns `400`.
  - Otherwise: system = `evidence-rules.md` + `advocates/jon-snow.md` + `output/advocate-json.md`, input = the charge sheet, and the response is `{ roles: { jon } }`.
  - Failures are logged by reason only.
- `next.config.ts`: `outputFileTracingIncludes` bundles `prompts/**` with the API route for Vercel.
- `app/TribunalRunner.tsx` (client):
  - Editable textarea. The Run button is disabled while running or when the box is empty, with the hint "Paste a charge sheet to begin."
  - Status chip for Jon (waiting / running… / done / failed). The defence column shows Jon's argument card (position, 3 points, strongest point against with its answer, doubt, closing) or a red FAILED card with the role and reason.
  - Server errors (missing key or model) and network errors show as a red banner at the top. The missing-key error appears after clicking Run, not on page load (approved in the plan).
- `scripts/test-validate.ts` (excluded from `tsconfig.json` because it imports with a `.ts` extension).

**Checked (how it was tested):**
- `node scripts/test-validate.ts`: 13/13 pass. Cases: valid, not JSON, JSON in code fences, empty string, array instead of object, missing field, empty field, 2 points, 4 points, empty point, missing `answer`, 120-word closing (passes), 121-word closing (fails).
- `npm run build`: succeeds; `/api/tribunal` is dynamic and `/` is static.
- Production server (`next start`, which loads `.env.local` itself; the agent never opened it), POST with the full charge sheet:
  - A real Gemini call came back in about 1 s as `FAILED: API error: 404 models/gemini-3.8-flash-lite is not found…`, on both `v1` and `v1beta`. So the API-error path works and the key doesn't appear in the reason. But the configured model ID isn't valid for this key.
  - With `GEMINI_MODEL` blanked in the server's environment, the route returned `500 {"error":"Server is missing GEMINI_MODEL"}` and made no call.
  - After the user corrected `GEMINI_MODEL`, the first call returned `FAILED: API error: 503 … high demand` (a temporary Google-side overload, shown correctly as FAILED). A retry about 20 s later returned `done` in about 3 s: a one-sentence position, 3 argument points, an objection with its answer, a doubt, and a 103-word closing. It passed validation unchanged.

**Open issues:**
- The free-tier model can return 503 "high demand". Per SPEC it is shown as FAILED, and the app does not retry automatically. Retries could be added later if the SPEC is changed to allow them.
- Still to do: the user's check in the browser, then the commit and push.
- The Vercel deploy will need `GEMINI_API_KEY` and `GEMINI_MODEL` set in the project's environment variables. `maxDuration` will need to grow when the judges run after the advocates (two phases of up to 60 s each).

## 2026-12-22 · Retry on Gemini overload (503) and rate limit (429)

**Asked:** In the browser, Jon failed with `503 UNAVAILABLE: This model is currently experiencing high demand`. In testing, 2 of 6 calls to the configured Flash-Lite model failed this way. With 7 calls per full run, most runs would not complete. The user approved retrying 503/429 only, and changing SPEC §6 to match.

**Done:**
- SPEC §6 validation rule now reads: "the API call errors or times out (60 s). A temporary overload (503) or rate limit (429) is retried up to 2 times within the 60 s limit before the role fails."
- `lib/retry.ts` (new, no SDK dependency so it can be tested):
  - `withRetry` retries only when the status is 503 or 429, waiting 2 s and then 5 s, for at most 3 attempts.
  - Every other failure stops at once and is never retried: 400, 403, 404, 500, network errors with no status, empty replies, invalid JSON, validation failures.
  - It stops when the 60 s timeout aborts, including during a wait.
  - `describeApiError` turns the SDK's JSON error into one line, e.g. `Gemini is overloaded (503 UNAVAILABLE) after 3 attempts: This model is …`.
- `lib/llm.ts`:
  - Each request now goes through `withRetry`. The status comes from the SDK's `ApiError.status`.
  - The existing 60 s timeout covers all attempts and waits together.
  - Each retry is logged as `[gemini] 503, retry 1 in 2 s`: status only, no prompt text, no key. The final reason is still scrubbed of the key.
  - Empty replies are still reported as "Empty reply from the model" and are not retried.
- `scripts/test-retry.ts` (new): fake attempts and a fake sleep, no LLM calls.

**Checked:**
- `node scripts/test-retry.ts`: 14 checks pass:
  - success on the first try
  - 503 then success (one 2 s wait)
  - 429, 503, then success (2 s + 5 s)
  - 503 three times: fails after 3 attempts with no 4th, and the reason text is exact
  - 400 / 403 / 404 / 500 / network error: no retry
  - timeout firing during a wait: no further attempt
  - the onRetry log hook, the 429 reason text, and plain-text error messages
- `node scripts/test-validate.ts`: still 13/13. `npm run build`: succeeds.
- Live, production server:
  - With `GEMINI_MODEL=does-not-exist` in the server's environment: `FAILED: API error (404 NOT_FOUND): models/does-not-exist is not found …` in 1.0 s, with no retry. This shows real SDK errors carry the status code.
  - 5 runs with the configured model: all `done`, 3 points each, closings of 80–113 words, 4–10 s each. The server log showed no retries, so Google returned no 503 during this test and the slower runs were just model latency. The retry path itself is covered by the unit tests, not by a live 503.

**Open issues:**
- If the model stays overloaded for more than about 10 s, the role still fails (as SPEC requires). With several roles in parallel later, 429 rate limits may become more likely. That is the case the 429 retry is for.

## 2026-12-22 · Tests folder, npm test and README

**Asked:** The repo checker couldn't find the tests and reported no README. Move the two test scripts into `tests/` as `*.test.ts`, add `npm test`, and write a README with the live link.

**Done:**
- `git mv scripts/test-validate.ts tests/validate.test.ts` and `git mv scripts/test-retry.ts tests/retry.test.ts`. The test code is unchanged apart from the "Run:" comment, and the imports (`../lib/...`) still resolve.
- `package.json`: `"test": "node --test tests/*.test.ts"`. This uses Node's built-in test runner, so there's no new dependency. Each file is one test and fails if it exits non-zero.
- `tsconfig.json`: added `tests` to `exclude` (the tests import with a `.ts` extension, which Next's type check rejects).
- `README.md`: name, one-line description, what the Tribunal does, current status (only Jon Snow runs so far), how to run it locally (`npm install`, `.env.local` from `.env.example` with your own key and model, `npm run dev`, `npm test`), links to SPEC.md and DECISIONS.md, and the live app at https://po-s-jonsnow-tribunal.vercel.app/ (deployed by the user).
- Left as is, by the user's choice: `package.json` has no `"type": "module"`, so Node prints a harmless "module type not specified" warning when the tests run.

**Checked:**
- `npm test`: 2/2 files pass (retry: 14 checks, validate: 13 checks).
- `npm run build`: succeeds.
- The live link returns HTTP 200. No Tribunal run was made on the live app.

**Open issues:**
- The README's "current status" line must be updated as more roles are added.

## 2026-12-28 · Step 2: all 4 advocates in parallel

**Asked:** Run Jon, Tyrion, Daenerys and Grey Worm in parallel. Each sees only its own profile, the evidence rules and the charge sheet, and all use the same validator. Page: 4 status chips, defence on the left and prosecution on the right. One failed advocate shows FAILED while the others still show. Add a test that each advocate prompt holds only its own profile.

**Done:**
- `lib/roles.ts`: the 7 roles (id, name, side, profile file) and the shared prompt file paths. Names and paths only, no prompt text.
- `lib/tribunal.ts`:
  - `buildAdvocatePrompt` (system = evidence rules + own profile + `output/advocate-json.md`; input = the charge sheet) and `runTribunal`.
  - `runTribunal` takes `callModel` and `loadPrompt` as parameters, so the tests run it with a fake model and no Gemini calls.
  - The 4 advocates run with `Promise.all`, each validated by `validateAdvocate`.
- `app/api/tribunal/route.ts` now streams NDJSON events (approved in the plan, for SPEC §7 "live status"): `status` when a role starts, `result` when it finishes, then `end`, or `error` if the run itself throws.
  - A missing key or model and an empty charge sheet still return a plain JSON error before anything runs.
- `app/TribunalRunner.tsx`:
  - Reads the stream and updates the 4 chips live. Defence column (Jon, Tyrion) and prosecution column (Daenerys, Grey Worm). Each advocate shows its own card or its own red FAILED card.
  - If the stream ends while a role is still running, that role is shown as FAILED ("the run ended before this role finished"), never as an answer.
  - Adds the hint "The full run may take about a minute." while running (SPEC §7).
- `tsconfig.json`: `allowImportingTsExtensions: true` (approved), so `lib/tribunal.ts` can import `./roles.ts` and `./validate.ts` in a way both Next.js and `node --test` accept.
- `tests/advocates.test.ts` (node:test):
  - (1) with the real prompt files, each advocate's system prompt contains its own profile, the evidence rules and the output format, contains none of the other 3 advocate profiles and none of the 3 judge profiles, and its input is exactly the charge sheet
  - (2) `runTribunal` calls each advocate exactly once with only its own profile
  - (3) one advocate returning invalid JSON is FAILED and the other 3 are done, and each advocate reports "running" once and one result

**Checked:**
- `npm test`: 5/5 files and tests pass. `npm run build`: succeeds.
- Live run 1 (production server, real Gemini): all 4 chips went to running at 0.1 s.
  - Daenerys: done (4 s).
  - Grey Worm: FAILED, `"closing" is 129 words; the limit is 120` (the validator working on a real reply).
  - Jon and Tyrion: FAILED, `Gemini is overloaded (503 UNAVAILABLE) after 3 attempts`.
  - The server log showed the retries (`503, retry 1 in 2 s`, `retry 2 in 5 s`). This was the first live 503 retry.
- Live run 2, 30 s later: Tyrion, Jon and Grey Worm done (3–15 s); Daenerys FAILED with a 503 after 3 attempts.
- Every advocate succeeded at least once across the two runs.

**Open issues:**
- Google's free tier is often overloaded right now: 3 of 8 live advocate calls tonight failed with a 503 even after retries. Because the judges need all 4 advocates (SPEC §5), a full run will often stop after phase 1. Longer waits between retries (still within the 60 s) are possible without changing the SPEC. They are left for the user to decide.
- The model sometimes writes closings over 120 words. Per SPEC that is FAILED, and it isn't trimmed or fixed.

## 2026-12-28 · Step 3: judge output format and validator

**Asked:** Add a judge JSON format file in `prompts/output/` and a judge validator per SPEC §6 (verdict exactly `JUSTIFIED` or `NOT JUSTIFIED`, at least 2 reasons, all fields non-empty), with tests.

**Done:**
- `prompts/output/judge-json.md`: "Reply with JSON only" plus the judge JSON template copied from SPEC §6, written the same way as `advocate-json.md`.
- `lib/validate.ts`:
  - `Judge` type and `validateJudge(text)`.
  - A reply fails if it isn't strict JSON, isn't an object, or has a missing field. It also fails if `verdict` isn't exactly one of the two strings (case-sensitive, no trimming: `Justified`, `" JUSTIFIED"` and `PARTLY JUSTIFIED` all fail), if `main_principle` or `doubt` is empty, if `reasons` isn't a list of at least 2 non-empty strings (more than 2 is allowed), or if `strongest_objection.objection/answer` is missing or empty.
  - `JUDGE_SCHEMA` (structure only, verdict as an enum) for Gemini's `responseJsonSchema`.
  - `RoleResult` gains a `not_run` status for step 4.
- `tests/judge-validate.test.ts`: 6 tests covering both verdicts, 9 wrong verdict strings, a non-string verdict, 0/1/empty reasons, every missing or empty field, non-JSON, fenced JSON, an empty reply, an array, and that the format file and schema use exactly the SPEC §6 keys.

**Checked:** `npm test`: 11/11 pass. `npm run build`: succeeds. No live calls (judges aren't wired in until step 4).

## 2026-12-28 · Step 4: the 3 judges

**Asked:** Run the 3 judges in parallel, only after all 4 advocates succeed. Each judge gets its own profile, the evidence rules, the charge sheet and the 4 arguments, never another judge's ruling. Add a test proving no judge prompt contains another judge's output. If any advocate failed, every judge shows "Not run: an advocate failed." Add 3 judge status chips, 7 in total.

**Done:**
- `prompts/judge-input.md` (new, approved in the plan): a two-heading template, "Charge sheet" with `{{charge_sheet}}` and "The four advocates' arguments" with `{{arguments}}`. The arguments go in as JSON: one object per advocate, with its name, side and validated reply, in the order Jon, Tyrion, Daenerys, Grey Worm.
- `lib/roles.ts`: paths for `judge-json.md` and `judge-input.md`, plus `NOT_RUN_REASON = "Not run: an advocate failed."`.
- `lib/tribunal.ts`:
  - `buildJudgePrompt(parts, chargeSheet, advocates)`. It accepts advocate outputs only, so there is no parameter through which a judge's ruling could reach it.
  - It fills the template in one pass with a function, so text inside the charge sheet is never re-substituted. It throws if the template lacks a slot.
  - Phase 2 in `runTribunal`: if any advocate isn't `done`, all 3 judges get `{ status: "not_run", reason: NOT_RUN_REASON }` and no judge call is made. Otherwise the 3 judges run with `Promise.all` and are validated with `validateJudge` (`JUDGE_SCHEMA` is sent to Gemini).
  - Judge results are collected only after all 3 have finished.
- Page: 7 status chips. A skipped judge's chip shows "not run" in grey, which is more accurate than "waiting" or "failed". The verdict boxes come in step 5.
- `tests/judges.test.ts` (6 tests, fake model that puts a unique marker in every reply, with the judges finishing in staggered order A → B → C):
  - no judge's system prompt or input contains any judge's marker
  - each judge prompt has its own profile only, the evidence rules, the judge format, the charge sheet and all 4 advocates' markers and names
  - judges start only after all 4 advocates finished, and all 3 are in flight at once
  - one failed advocate means 0 judge calls, 3 × `not_run` with the exact text, and no judge ever marked running
  - one failed judge leaves the other two `done`
  - the template is filled once and checked for missing slots
- `tests/advocates.test.ts`: the fake model now also answers judge calls (phase 2 runs when all advocates succeed).

**Checked:**
- `npm test`: 17/17 pass. `npm run build`: succeeds.
- Live full runs (production server, real Gemini):
  - Run 1: Daenerys FAILED (503 after 3 attempts), so all 3 judges were `not_run` with "Not run: an advocate failed." and no judge calls were made.
  - Runs 2 and 3: all 7 roles `done`, in 21 s and 29 s. Verdicts both times: Judge A NOT JUSTIFIED, Judge B JUSTIFIED, Judge C NOT JUSTIFIED, each with 2 reasons.

**Open issues:**
- In one run Judge A's `main_principle` was a book title ("Groundwork of the Metaphysics of Morals") rather than a principle. It passes validation because SPEC §6 only requires the field to be non-empty. It isn't corrected, since profiles and replies aren't rewritten.

## 2026-12-28 · Step 5: verdict display

**Asked:** Show the 3 verdicts in 3 separate boxes side by side (one per judge, never one shared box). Each box has the judge's name, the verdict in large type, then the main principle, reasons, strongest objection and doubt. A failed judge shows its own red FAILED box. Under the boxes: "The verdicts are separate and are not combined. The final judgment is yours." The boxes may stack on narrow screens but stay separate.

**Done:**
- `app/VerdictBox.tsx`: one `<article class="verdict-box">` per judge. It never sees or counts the other judges' verdicts. Four states:
  - **done:** name, the verdict in 1.9 rem bold type, then main principle, reasons (numbered), strongest objection (objection and answer), doubt
  - **failed:** its own red box with the name, FAILED and the reason
  - **not run:** its own grey box with the name and "Not run: an advocate failed."
  - **waiting / running…:** a grey placeholder box, so each judge's box is visible as soon as phase 2 starts
- `app/TribunalRunner.tsx`: a "Verdicts" section with the 3 boxes in a `.verdicts` grid (`repeat(3, 1fr)`), and the note in exactly the SPEC wording underneath. There is no tally, majority or combined verdict anywhere.
- `app/globals.css`: below 900 px the grid becomes one column, so the boxes stack but stay 3 boxes with their own borders. JUSTIFIED is shown in dark green and NOT JUSTIFIED in dark red.
- Fixed in the same step: `.verdict-box` came after `.failed-card` in the CSS and would have turned a failed judge's red box white. A `.verdict-box.failed-card` rule now keeps it red.

**Checked:**
- `npm test`: 17/17 pass. `npm run build`: succeeds.
- The built client bundle contains the exact note text, and the built CSS contains the 3-column grid.
- No new live Gemini run in this step: the API didn't change since step 4's two complete 7-role runs. The agent has no browser, so the visual check is for the user (listed in the final report).

## 2026-12-28 · Step 6: Vercel duration, README, summary of tonight

**Asked:** A full run is 2 phases of up to 60 s each, so raise the route's `maxDuration` to fit. Check what the Vercel Hobby plan allows. Update the README status line and add a final entry for tonight.

**Done:**
- Vercel limits, from Vercel's docs ("Configuring maximum duration", updated 2026-12-16, and "Functions limitations", updated 2026-12-11):
  - Hobby with Fluid compute: default **300 s**, maximum **300 s**. Fluid compute is enabled by default for new projects.
  - The limit includes the time spent streaming the response. A function that runs over gets a 504 `FUNCTION_INVOCATION_TIMEOUT`.
  - The docs give no Hobby figure with Fluid compute switched off, and don't say whether a too-large `maxDuration` is capped or rejected.
- `app/api/tribunal/route.ts`: `maxDuration = 150`. The worst case is 60 s for the advocates (the timeout covers all retries) + 60 s for the judges + reading the prompt files, about 2 minutes, with headroom. This is well under the 300 s Hobby maximum.
- `README.md`: the status line now describes the full Tribunal, the typical 20–30 s run, and what an overloaded free tier looks like (FAILED advocate, judges "Not run", run again). "How it is built" now mentions `lib/tribunal.ts` and the live status stream.

**Checked:**
- `npm test`: 17/17 pass. `npm run build`: succeeds.
- After the push, Vercel redeployed automatically. One run on the live app (https://po-s-jonsnow-tribunal.vercel.app/api/tribunal) streamed NDJSON. The 4 advocates went running at 1 s and were done by 3.6 s. The 3 judges then went running and were done by 5.5 s: Judge A NOT JUSTIFIED, Judge B JUSTIFIED, Judge C NOT JUSTIFIED.
- This confirms that on Vercel the prompt files are bundled, the stream reaches the client, and the key and model are set.

**Tonight in summary (steps 1–6, one commit each):** 4 advocates in parallel with live status chips; judge format and validator; 3 judges in parallel only after all 4 advocates succeed, with no judge ever seeing another's ruling (tested with marker replies); 3 separate verdict boxes with the "not combined" note; `maxDuration` 150 s. Two live 7-role runs completed in 21 s and 29 s. Other live runs showed FAILED advocates (503 overload, a 129-word closing) and the judges correctly "Not run".

**Open issues:**
- **Free-tier overload:** about 4 of 20 live advocate calls tonight failed with a 503 even after 2 retries, and any one advocate failure skips the judges. Options for the user to decide: longer waits between retries (still within 60 s, no SPEC change), or a less busy model in `GEMINI_MODEL`.
- **Not checked by the agent:** the page in a real browser (layout of the 3 boxes, stacking on a narrow screen). The user is checking this.

## 2026-12-29 · Key security is structural, not prompt-based

Telling a model or agent not to print the API keys is not enough, because a model cannot be relied on to obey. Key safety must come from the system's structure: what code can reach the keys, what leaves the server, what git accepts, and tests that prove it.

**Measures (put in place by the commits that follow this entry):**
- **What code can reach the keys:**
  - The keys are read in one place only, `lib/secrets.ts`, which is marked `import "server-only"` so it can never be bundled for the browser. Both providers get their key from it.
  - A test fails if any other file in `app/` or `lib/` contains `process.env`.
- **One `redact()`:** it removes both key values, plus anything shaped like a Gemini or OpenRouter key, from any error text before it is logged or returned. Every error goes through it.
- **What leaves the server:**
  - API responses to the browser contain only results and FAILED reasons. The reasons are fixed messages chosen by status code ("API key rejected (401)", "Provider overloaded (503) after 3 attempts", …).
  - Provider error text and request headers are never forwarded, so even a gap in `redact()` would have nothing to leak.
- **Logs:** they show role names, status codes and attempt numbers only, never prompts, headers or keys.
- **Agent permissions:** the `.claude/settings.json` deny rules were checked for all `.env*.local` files. Gaps are reported to the user, who changes that file themselves.
- **What git accepts:** a committed pre-commit hook (`.githooks/pre-commit` → `scripts/check-secrets.mjs`) blocks any commit that stages a `.env*` file other than `.env.example`, or a file containing something shaped like an API key. It reports the file and line only, never the match.
- **Tests that prove it:**
  - With fake keys and a stubbed `fetch`, every error path is forced for both providers and through the API route: bad key (401), 404, 429, 503, timeout, bad JSON, empty reply and network error. The tests assert the fake key appears in no response, no error message and no log output.
  - A bundle test scans `.next/static` after the build for key names and key-shaped values.

## 2026-12-29 · Second LLM provider: OpenRouter (SPEC §3)

**Asked:** Let the provider be chosen by `LLM_PROVIDER` (`gemini` | `openrouter`), with OpenRouter using `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`.

**Why:** On the Gemini free tier, about 4 in 20 live advocate calls failed with `503 UNAVAILABLE` ("high demand") even after 2 retries (see the 2026-12-28 entries). Because any advocate failure skips all 3 judges (SPEC §5), many full runs ended without verdicts. A second provider lets the user switch without code changes. Gemini stays the default and keeps working.

**Done:**
- SPEC §3 now lists `LLM_PROVIDER` (default `gemini`), the Gemini and OpenRouter variables, and where secrets live.
- SPEC §7: the missing-key error names the chosen provider's variable.
- CLAUDE.md (approved in the plan): the Stack line and rule 1 mention both providers, and rule 1 says the variables are read in `lib/secrets.ts` only.

**Checked:** `npm run build` and `npm test` pass. No code changed in this step; the code follows in the next commits.

## 2026-12-29 · Structural key security (measures in place)

**Asked:** Make key safety structural: keys read in one server-only module, one `redact()`, only results and FAILED reasons to the browser, status-code-only logs, a check of the agent's deny rules, a pre-commit secret check, and tests with fake keys on every error path plus a scan of the browser bundle.

**Done:**
- **a. One reader of the keys:**
  - `lib/secrets.ts` (`import "server-only"`) is the only file that reads `process.env`. It exports `providerName()` (`LLM_PROVIDER`, default `gemini`), `configProblem()` (names variables, never values), `providerConfig()` and `redact()`.
  - The Gemini code moved from `lib/llm.ts` to `lib/gemini.ts`, which receives the key as an argument. `lib/llm.ts` passes it from `secrets.ts` to the provider.
- **b. One `redact()`:** it removes the values of `GEMINI_API_KEY` and `OPENROUTER_API_KEY`, plus anything shaped like `AIza…`, `sk-or-v1-…`, `sk-…` or `Bearer …`. All log lines (`lib/llm-core.ts`) and all browser-bound reasons and errors (the route's `safeEvent`) go through it.
- **c. What reaches the browser:**
  - `lib/retry.ts` no longer carries provider error text at all: a failed attempt keeps only its HTTP status. `describeFailure()` turns that into a fixed reason: "API key rejected (401)", "Model not found (404)", "Rate limit reached (429) after 3 attempts", "Provider overloaded (503) after 3 attempts", "Provider server error (5xx)", "Could not reach the provider", "Timed out after 60 s", "Empty reply from the model".
  - The route sends only results and `{ status, reason }` for failures. An exception becomes the fixed "Server error: the run could not be completed."
  - The judge validator now quotes at most 40 characters of a wrong verdict.
  - The page loses Google's own wording ("high demand"), as accepted in the plan.
- **d. Logs:** `[llm] gemini 503, retry 1 in 2 s`, `[llm] gemini request failed: 404 (attempts: 1)`, `[tribunal] jon failed`. Status codes, roles and attempt numbers only, never prompts, replies, headers or keys.
- **e. `.claude/settings.json` deny rules (checked, not edited):**
  - `Read(./.env)` and `Read(./.env.*)` cover every `.env*` file in the project root, including `.env.local`, `.env.development.local` and `.env.production.local`.
  - `Read(./**/.env.local)` covers `.env.local` in subfolders.
  - **Gap:** a nested `.env.development.local` or `.env.production.local` (e.g. `sub/.env.production.local`) is not covered. Adding `Read(./**/.env*.local)` would close it.
  - **Gap:** `Bash(cat .env*)` and `Bash(cat ./.env*)` stop only `cat`. Other shell commands (`head`, `tail`, `grep`, `type`, `less`) and scripts are not blocked.
  - Side effect: `Read(./.env.*)` also blocks `.env.example`, which holds no secrets. That is why the agent can't write it.
  - Also during this step, a one-off scan of all tracked files run by the agent read `.env.example` through a script. It printed only "no findings", never the contents, and the agent now leaves `.env` files out of its own scans.
- **f. Pre-commit check:**
  - `.githooks/pre-commit` runs `scripts/check-secrets.mjs`. It blocks staged `.env*` files other than `.env.example` (never reading them), and files with a line that looks like a Google, OpenRouter or `sk-` key, a Bearer token, or `…API_KEY/SECRET/TOKEN/PASSWORD = <20+ chars>`. It reports the file, line and kind only.
  - `"prepare": "node scripts/install-hooks.mjs"` sets `core.hooksPath=.githooks` on `npm install`, and does nothing where there is no `.git` (Vercel).
- **g. Tests:**
  - `npm test` now runs `node --conditions=react-server --test …`, so server-only modules load outside Next.
  - `tests/key-safety.test.ts`, with fake keys and a stubbed `fetch` that echoes the key back in the URL, headers, error bodies and exceptions:
    - for the Gemini provider: 401, 403, 400, 404, 429, 503, 500, timeout, network error and empty reply each give the exact fixed reason, with no key in the reason or any log line, and no prompt or header in the logs
    - the same error paths through the real API route: no key, no provider text, no request details in the stream, and failures carry only `status` and `reason`
    - bad JSON through the route fails validation with no key
    - missing or unknown provider settings name variables only, and the unknown value isn't echoed
    - `redact()` removes both keys and key shapes
    - only `lib/secrets.ts` contains `process.env`; the key modules start with `import "server-only"`; no client file imports them
    - the test also checks the stub actually saw the fake key, so it can't pass vacuously
  - `tests/bundle.test.ts`: after `npm run build`, nothing in `.next/static` contains `API_KEY`, a provider variable name, or a key-shaped value. Skipped if there is no build.
  - `tests/check-secrets.test.ts`: env-file names, key shapes found by line without echoing the value, no false alarms on normal text such as `GEMINI_API_KEY=`, `process.env…`, sha512 integrity strings, fake test keys and `.env.example`; hook installed.
  - Timeouts and retry waits are shortened only through `setTimingForTests()`. The SPEC values (60 s; 2 s, 5 s) remain the defaults.

**Checked:**
- `npm run build` succeeds. `npm test`: 31/31 pass, including the bundle scan on the fresh build.
- Hook, live: staging a file with a fake Google-shaped key → "Commit blocked … tmp-hook-check.ts:1: looks like a Google API key", without the value. Staging a dummy `tmpcheck/.env.production` → blocked. Both were unstaged and deleted afterwards.
- Real Gemini run after the refactor (production server): all 7 roles done in 15.7 s, nothing logged.

**Open issues:**
- The deny-rule gaps above are for the user to decide on. The agent does not edit `.claude/settings.json`.
- The hook runs only where `core.hooksPath` is set (`npm install` does it). `git commit --no-verify` skips it; that is git's design.

## 2026-12-29 · OpenRouter provider and the provider switch

**Asked:** Add `lib/openrouter.ts` (JSON output, 60 s timeout, the same 429/503 retry). `lib/llm.ts` picks the provider from `LLM_PROVIDER`, defaulting to `gemini`. Add tests for the switch, with no real API calls.

**Done:**
- OpenRouter's docs (api-reference overview, structured outputs, errors; read 2026-12-29):
  - endpoint `POST https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer <key>`
  - JSON output through `response_format` (`json_schema` or `json_object`)
  - `provider.require_parameters: true` routes only to endpoints that support it
  - text in `choices[0].message.content`
  - errors are `{ error: { code, message } }`, and **can also come back inside an HTTP 200**, at the top level or on `choices[0]`
- `lib/openrouter.ts` (`import "server-only"`, plain `fetch`, no new dependency):
  - Sends a system message (evidence rules + profile + format) and a user message (the input).
  - Uses `response_format: { type: "json_schema", json_schema: { name: "tribunal_reply", strict: false, schema } }`, or `json_object` without a schema, plus `provider: { require_parameters: true }`.
  - `strict: false` because our schemas use `minItems`/`maxItems` and no `additionalProperties: false`, which strict mode on some endpoints rejects. Our own validator is the real check either way.
  - Goes through the same `callWithPolicy` as Gemini: 60 s timeout, 429/503 retry (2 s, 5 s), fixed reasons, status-only logs.
  - A non-2xx response, or an `error` object inside a 200, becomes a failed attempt carrying only the status (`error.code`, or 502 if missing). The error message is never read.
- `lib/llm.ts`: `callModel` switches on `providerConfig().provider` (`gemini` → `lib/gemini.ts`, `openrouter` → `lib/openrouter.ts`). The value is trimmed and case-insensitive, empty means `gemini`, and an unknown value means no call and "Server has an unknown LLM_PROVIDER".
- `.gitattributes`: `.githooks/*` and `*.sh` keep LF line endings, so the hook's `#!/bin/sh` line still works after a Windows checkout (`core.autocrlf` would otherwise turn it into CRLF).

**Checked:**
- `npm run build` succeeds. `npm test`: 46/46 pass.
- `tests/provider-switch.test.ts` (new, stubbed `fetch` recording each request):
  - unset, empty, `gemini` and ` GEMINI ` → Gemini URL (`v1beta/models/<model>:generateContent`) with the Gemini key in `x-goog-api-key` and never the OpenRouter key
  - `openrouter` and `OpenRouter` → OpenRouter URL, `Bearer` header, model, system and user messages, `json_schema` with our schema, `require_parameters`, and no key in the body
  - no schema → `json_object`
  - an unknown provider and a missing key for the chosen provider → no request at all, with the right message
  - for both providers: 503 then 429 then success = 3 requests, and 404 = 1 request with "Model not found (404)"
  - OpenRouter: errors inside a 200 (429 at the top level, 503 on the choice) are retried, and a 401 inside a 200 fails at once with "API key rejected (401)"
- `tests/key-safety.test.ts` now runs every error path for **both** providers, directly and through the route, plus the OpenRouter-only error-in-200 case. No fake key appears anywhere.

**Open issues:**
- OpenRouter has not been called live: the agent has no OpenRouter key and doesn't read `.env.local`. The first real run is the user's (see README).
- Free OpenRouter models (`:free`) allow 20 requests/min and 50/day for accounts with under 10 credits bought. A full run is 7 requests, so about 7 runs a day.
- With `require_parameters: true`, a model whose endpoints don't support `response_format` fails with an error instead of replying in free text. Pick a model that lists "structured outputs" on openrouter.ai.

## 2026-12-29 · .env.example and README for two providers

**Asked:** Add the new variable names (empty) to `.env.example`, or give the user the exact lines if the deny rule blocks it. Update the README with how to choose a provider and a short "Key security" section.

**Done:**
- `.env.example`: the agent's write was refused by the `Read(./.env.*)` deny rule, as expected. The user adds these exact lines themselves:
  ```
  LLM_PROVIDER=
  GEMINI_API_KEY=
  GEMINI_MODEL=
  OPENROUTER_API_KEY=
  OPENROUTER_MODEL=
  ```
- `README.md`:
  - "Run it locally" covers both providers, says `npm install` also turns on the secret check, and says to build before `npm test` (the bundle test).
  - New "Choosing a provider" section: a table of `LLM_PROVIDER` values and their variables, structured-output and free-tier notes, and an OpenRouter `.env.local` example with placeholder values.
  - New "Key security" section: one reader of the keys, nothing raw leaves the server, status-code-only logs, the pre-commit check, and the tests.
  - "How it is built" mentions both providers.

**Checked:** `npm run build` and `npm test` (46/46) pass. The README's placeholder values don't trip the pre-commit secret check.

**Open issues:**
- `.env.example` still has only the two Gemini lines until the user updates it.
- To use OpenRouter on the live app, `LLM_PROVIDER`, `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` must also be set in Vercel → Project → Settings → Environment Variables, followed by a redeploy.

## 2026-12-29 · Fluid compute turned on in vercel.json

**Asked:** Make sure Fluid compute is on for this project via `vercel.json` (`"fluid": true`), so the 150 s `maxDuration` works on the Hobby plan.

**Done:**
- New `vercel.json`, the project's only Vercel config file:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "fluid": true
  }
  ```
  This is the snippet from Vercel's Fluid compute docs (updated 2026-11-19). The project configuration docs list `fluid` as "Enable fluid compute for functions". `$schema` is optional and only gives editors validation.
- The comment next to `maxDuration` in the route now points to `vercel.json`.
- Why it matters: with Fluid compute, Hobby allows a default and maximum function duration of 300 s. The route needs up to 150 s (two phases of up to 60 s). Fluid compute has been on by default for new projects since 2025-04-23, but the project setting now lives in the repository instead of depending on the dashboard toggle.

**Checked:** `vercel.json` is valid JSON. `npm run build` and `npm test` pass.

## 2026-12-29 · User updates: .env.example, deny rules, switch to OpenRouter; first OpenRouter run

**Asked:** The user updated `.env.example` and `.claude/settings.json` and switched `.env.local` to OpenRouter. Record this, including the first OpenRouter test result, then commit and push.

**Done (by the user):**
- `.env.example` now lists the five variables with empty values (`LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`), as given in the previous entry. The agent did not open the file; `git diff --stat` shows +4/−1 lines, consistent with going from 2 lines to 5. The pre-commit check scans it when staged.
- `.claude/settings.json` deny rules now cover:
  - `Read(./**/.env*)`, which closes the nested `.env*.local` gap reported earlier
  - `cat`, `head`, `tail`, `grep`, `less`, `more` and `type` on any `*.env*` path, plus `printenv` and `env`
  - `Read(./.env)` and `Read(./.env.*)` are kept
- `.env.local` switched to `LLM_PROVIDER=openrouter` with an OpenRouter key and model. The agent did not open it.

**Done (by the agent):** the agent's own end-of-step check for staged env files now uses a git pathspec instead of piping file names to `grep`, so it stays clear of the new `grep *.env*` deny rule. It still never reads env file contents.

**First OpenRouter test result (2026-12-29, local production server, real OpenRouter call):**
- All 4 advocates went running at 0.4 s and all came back **FAILED at 1.0 s: "Model not found (404)"**. The 3 judges were correctly `not_run` ("Not run: an advocate failed.").
- The server log showed only `[llm] openrouter request failed: 404 (attempts: 1)` and `[tribunal] <role> failed`, one pair per advocate. That means no retry on a 404, as designed, and no key, prompt or provider text.
- So the request reached OpenRouter and was refused with 404. Because provider error text is deliberately never read (see "Key security is structural"), the exact cause isn't visible to the app. There are two likely causes:
  1. `OPENROUTER_MODEL` isn't a valid OpenRouter model ID (it must be copied exactly, e.g. `vendor/model-name` or `vendor/model-name:free`), or
  2. the model is valid but none of its endpoints supports `response_format`. With `provider.require_parameters: true`, OpenRouter then answers 404 ("no endpoints found") instead of ignoring the JSON request.

**Checked:** `npm run build` and `npm test` pass.

**Open issues:**
- OpenRouter doesn't work yet. Next: check the model ID against OpenRouter's public model list, and whether that model lists structured outputs or `response_format` among its supported parameters. The model ID isn't secret, but it lives in `.env.local`, so the user supplies it.
- The fixed reason "Model not found (404)" is accurate for Gemini but too narrow for OpenRouter, where a 404 can also mean "no endpoint supports these parameters". Changing that wording is left for the user to decide.

## 2026-12-29 · OpenRouter did not work: removed from the code, back to Gemini only

**Asked:** The user could not get OpenRouter working, so the app goes back to the user's Gemini key. Record why OpenRouter failed, keep the earlier OpenRouter entries as history, and remove OpenRouter completely from the code. The user removed the OpenRouter settings from `.env.local` themselves.

**Why OpenRouter did not work:**
- **Locally, with several models.** Every run failed before any advocate produced an argument. All 4 advocates came back FAILED within about a second with "Model not found (404)", and the judges were then "Not run". The user tried more than one OpenRouter model and got the same result each time, so a single mistyped model ID does not explain it. The most likely cause is in how the app called OpenRouter: it required structured JSON output (`response_format` with a JSON schema) and set `provider.require_parameters: true`, so that OpenRouter would never quietly fall back to free text. When none of a model's providers supports every requested parameter, OpenRouter answers 404 ("no endpoints found") rather than running the request. The SPEC needs JSON-only replies, so dropping that requirement was not an option.
- **On Vercel: "API key rejected (401)".** On the deployed app, all 4 advocates failed with 401. OpenRouter refused the key stored in Vercel's environment variables, even though the local key had passed authentication (it got as far as the 404). The likely cause is the Vercel copy of the key, for example extra characters, the wrong environment (Preview instead of Production), or no redeploy after setting it. It was never fixed because the user chose Gemini instead.
- **Why the exact cause can't be confirmed:** by design the app never reads or logs provider error text (see "Key security is structural"). The only evidence is the status codes: 404 locally and 401 on Vercel.
- **Decision:** the user falls back to their Gemini key, which completed full runs both locally and on Vercel. OpenRouter is removed so that there is no unused key path to maintain or secure.

**Done:**
- Deleted `lib/openrouter.ts` and `tests/provider-switch.test.ts`, and removed the `LLM_PROVIDER` switch. `lib/secrets.ts` now reads only `GEMINI_API_KEY` and `GEMINI_MODEL`, and `lib/llm.ts` always calls Gemini.
- `lib/retry.ts`: removed the 402 "no credit" reason, which only OpenRouter used.
- Secret checks: removed the OpenRouter-specific key pattern from `scripts/check-secrets.mjs` and `tests/bundle.test.ts`. OpenRouter-style keys are still caught by the general `sk-` pattern. The bundle test now looks for `GEMINI_API_KEY` and `GEMINI_MODEL` names.
- `tests/key-safety.test.ts`: covers Gemini only. Every error path still has to give a fixed reason, with no key in any reason, stream or log line.
- SPEC §3 and §7, CLAUDE.md (stack and rule 1) and README: Gemini only.
- History scan: `git grep` over all 18 commits found no key-shaped text (Google `AIza…`, OpenRouter `sk-or-v1-…`, other `sk-…`) and no committed env file except `.env.example`. This command printed only file names and counts, never the matches.
- `AGENTS.md` (written by `next dev`) is committed so the tree stays clean.

**Kept as history:** the earlier OpenRouter entries above stay unchanged. They are the audit trail.

**For the user:** update `.env.example` to:
```
GEMINI_API_KEY=
GEMINI_MODEL=
GEMINI_MODEL_JUDGE_A=
GEMINI_MODEL_JUDGE_B=
GEMINI_MODEL_JUDGE_C=
```
(the judge variables come from the next step). In Vercel, delete `LLM_PROVIDER`, `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`.

**Checked:** `npm test` passes (31 tests). `grep -i openrouter` over `lib/`, `app/`, `tests/`, `scripts/` and the config files finds nothing.

**Open issues:** older commits still contain the OpenRouter code. Removing it from history would need a history rewrite and force-push. The user has allowed a force-push for this case only. What a rewrite can and cannot remove is being confirmed with the user before anything is rewritten.

## 2026-12-29 · A different Gemini model for each judge, and "Try again" on a failed judge

**Asked:** Use a different Gemini model for each judge. A judge without its model should fail with a clear message and offer "Try again".

**Done:**
- `lib/secrets.ts`: model slots. The advocates share `GEMINI_MODEL`, and the judges read `GEMINI_MODEL_JUDGE_A`, `GEMINI_MODEL_JUDGE_B` and `GEMINI_MODEL_JUDGE_C`. `slotProblem()` names a missing variable. A judge never falls back to another model, because that would quietly make two judges the same model.
- `lib/llm.ts` picks the model by slot and returns the model ID with the result. `lib/tribunal.ts` passes each call's slot and adds `model` to every `result` event. It also has a new `runJudge()` that runs one judge on its own (its profile, the charge sheet and the 4 arguments only). The full run, "Try again" and the analysis script all use it.
- New route `app/api/tribunal/judge`: "Try again" for one judge. The 4 arguments come back from the browser, so each one is validated again exactly like a model reply, and there is no field for another judge's ruling. The model ID only leaves the server if it looks like a model ID (`lib/safe-model.ts`).
- Page: every card shows "Model: …". A failed judge box has a **Try again** button, which appears once all 4 arguments exist and no run is in progress.
- SPEC §3 (Models), §5.5 (Try again) and §7 (missing judge model).

**Why it matters (course, Session 9: "different models, not different runs"):** three prompts on one model share that model's blind spots, so their disagreement is weaker evidence. All three models are still Gemini, though: this is less independent than using different vendors, and the analysis tab says so.

**Suggested models** (free tier, listed as stable on Google's models page on 2026-12-29; to be checked live):
- `GEMINI_MODEL_JUDGE_A=gemini-3.8-flash`
- `GEMINI_MODEL_JUDGE_B=gemini-3.6-flash`
- `GEMINI_MODEL_JUDGE_C=gemini-3.1-flash-lite`

The advocates keep `GEMINI_MODEL`. `gemini-2.5-flash` and `gemini-2.5-pro` are deprecated and now route to other models, so they are not used.

**Checked:** new `tests/judge-models.test.ts` (fake key, stubbed fetch). The advocates call `GEMINI_MODEL` and each judge calls only its own model, which shows on its result. A missing judge variable fails only that judge, with "Server is missing GEMINI_MODEL_JUDGE_B", and no other model is called. "Try again" calls only that judge's model. Bad arguments and unknown judges are refused. `npm test`: 36/36 pass. `tsc --noEmit` is clean.

**Open issues:** the three judge models haven't been tried live yet. They need the user to add the three variables to `.env.local` and Vercel.

## 2026-12-29 · Judge quality, and fact citations on every judge reason

**Asked:** Improve judge quality (Judge A sometimes gave a book title as its main principle, and doubts were generic). Add the fact-citation map: every judge reason names the agreed facts it relies on.

**Done:**
- `lib/facts.ts`: `extractFacts()` numbers the bullets under "Agreed factual record" as F1–F8 for the Jon Snow sheet, and the open questions are not counted. `bookTitles()` reads the book titles from a judge profile's "books behind this judge" table.
- `prompts/judge-input.md` has a new section, "The agreed facts, numbered for citation" (`{{facts}}`). The charge sheet text itself is unchanged: the numbers exist only in the judges' input. The template is still filled in one pass.
- `prompts/output/judge-json.md`: `reasons` are now `{ "text", "facts": ["F2", …] }`. It also adds guidance for each field:
  - `main_principle` must state the principle itself in one sentence, never only a book title or a thinker's name.
  - `doubt` must name one specific fact or assumption from this case.
  - A reason that rests on a prediction must say so (from the evidence rules).

  The judge profiles are **unchanged** (rule 4). The profile asks to "name the principle from your profile", and its books table is probably why the model sometimes answered with a title, so the output format now spells this out.
- `lib/validate.ts`: a judge reply fails if:
  - a reason isn't an object
  - a reason cites no fact
  - a cited ID isn't one of the agreed facts (only 12 characters of the bad ID are shown)
  - `main_principle` is only one of the judge's own book titles (case, punctuation, a "(Kant)" or "by …" suffix ignored)

  IDs are trimmed and de-duplicated. A sentence that mentions a book still passes.
- Both routes refuse a charge sheet with no agreed facts before any call, with a clear message (SPEC §6).
- Page: each reason shows its fact IDs as small chips. Hovering a chip shows the fact.
- SPEC §6: judge JSON, fact citations, two new validation rules.

**Why:** "grounded in the record" becomes something the server checks, not something we hope for (course, Session 7: verification before trust). It also gives the analysis tab its data, showing which facts each judge relied on.

**Checked:** new `tests/facts.test.ts` checks F1–F8, that open questions are excluded, that the numbered facts are in the judge input with the charge sheet unchanged, and the book titles. `tests/judge-validate.test.ts` gains tests for citations and book-title principles. The other judge tests now use the new format. `npm test`: 42/42 pass. `tsc --noEmit` is clean.

**Open issues:** Not checked live yet: whether the real models cite facts reliably, or whether the new rules make more judge replies FAILED. A judge that fails can now be tried again on its own.

## 2026-12-29 · Two tabs, "Your verdict", and the Tribunal Analysis (stability, bias experiments, fact-citation map)

**Asked:** Split the site into two tabs:
- **Run the Trial**, with a Game of Thrones background that the user will upload, and "Your verdict".
- **Tribunal Analysis**, with the stability check, the bias experiments and the fact-citation map.

The cost ledger is dropped, and so is the downloadable JSON record.

**Done:**
- `app/TribunalApp.tsx`: the two tabs, with accessible tab roles. Both panels stay mounted, so switching tabs never stops a run. The trial tab passes its judges' latest state to the analysis tab.
- `app/YourVerdict.tsx`: once a judge has ruled, the user picks JUSTIFIED or NOT JUSTIFIED and sees, judge by judge, whether that judge agrees. It stays in the browser only, nothing is stored or sent, and the judges are never counted together. It resets on every new run.
- `app/AnalysisTab.tsx` + `lib/analysis.ts`:
  - a live fact-citation map for the current run (facts × judges, with the citing reasons in each cell)
  - verdict stability per judge ("Stable" / "Split" with counts)
  - the bias table (standard / prosecution first / names hidden, and "Did the verdict move?")
  - a fact-citation heat map over all analysis runs
  - method and limits

  Every number is per judge.
- Bias variants: `buildJudgePrompt(…, variant)`. "reversed" puts the prosecution first, and "anonymous" shows "Advocate 1–4" with sides kept. The try-again route accepts `variant` for the script. The page never sends it.
- `scripts/analysis.mjs` (`npm run analysis`) talks to a running copy of the app over HTTP, so the key stays inside Next.js and the script never reads `.env.local`.
  - It runs the 4 advocates once (up to 3 tries), then each judge N times on those same arguments (default 5 standard, 3 per bias condition).
  - It writes `analysis/report.json`, which the page reads when it is built.
- Background: `.panel-trial` uses `public/images/trial-background.jpg` under a light wash, so the cards stay readable. Without the file, the plain page colour shows. **The user adds the picture.**
- SPEC §2 (the report is a committed file, not saved runs) and §7 (two tabs, Your verdict, the analysis tab).

**Choosing the judge models (live, 2026-12-29):** with the free-tier key, judged one at a time on the same 4 arguments.

| Model | Result |
|---|---|
| `gemini-3.8-flash` | 503 once, then timed out after 60 s |
| `gemini-3.6-flash` | timed out after 60 s, then 503 |
| `gemini-4-hydrogen` | 503 |
| `gemini-3-flash-preview` | timed out after 60 s |
| `gemini-helium` | valid ruling in 22 s |
| `gemini-3.1-flash-lite` | valid ruling |
| `gemini-3.5-flash-lite` | valid (used by the advocates all day) |

Chosen: **Judge A `gemini-helium`, Judge B `gemini-3.5-flash-lite`, Judge C `gemini-3.1-flash-lite`**. These are three different models. Judge B shares its model with the advocates, which doesn't matter for independence between judges. For these runs the model IDs were given on the command line of the local server. They are not secrets, and `.env.local` was not touched.

**Analysis results (`analysis/report.json`):** one full run, then 5 standard and 3+3 bias runs per judge. Two full runs were lost to 503s on Tyrion. 32 of 33 judge rulings were valid. The one failure was Judge A, names hidden, with a 429.
- **Stability:** every judge was **Stable**:
  - Judge A (Kant): NOT JUSTIFIED 5/5
  - Judge B (Mill): JUSTIFIED 5/5
  - Judge C (Arendt): NOT JUSTIFIED 5/5
- **Bias:** no judge's verdict moved with the prosecution first (3/3 each) or with the names hidden (A 2/2 valid, B 3/3, C 3/3).
- **Facts:** the judges rest on different facts, in line with their profiles:
  - Judge B cites F2 (the bells, then the attack), F4 (the speech) and F5 (Tyrion's warning) in 11/11 runs.
  - Judge C cites F6 (alone, no trial, no warning) in 11/11.
  - Judge A cites **every** fact in every run (10/10 for F1–F8). That is citation padding: the validator accepts it, since every ID is real, and the map makes it visible.

**Checked:**
- `tests/facts.test.ts` checks the bias variants (order and anonymity).
- `npm test`: 43/43 pass, including the browser-bundle key scan after `npm run build`.
- The built page contains the report: three "Stable" labels, the bias table, the heat map and the models.
- A live run through `/api/tribunal` before the judge models were set gave "Server is missing GEMINI_MODEL_JUDGE_A/B/C" on the three judges only, as designed.
- Not checked in a browser by the agent: the tab switching and how the page looks. The user should check these.

**Open issues:**
- Judge A's citation padding. A cap on IDs per reason would force it to choose. Left for the user to decide, because it would make more replies FAILED.
- The analysis runs are few, because of free-tier limits.
- "Names hidden" can't hide an advocate who argues in the first person.
- The user needs to:
  - set `GEMINI_MODEL_JUDGE_A/B/C` in `.env.local` and on Vercel
  - remove the OpenRouter variables on Vercel
  - redeploy
  - add the background picture

## 2026-12-29 · README brought up to date

**Asked:** Polish the README status.

**Done:**
- "What it does" now covers both tabs, the per-judge models, fact citations, Try again and Your verdict.
- "Current status" gives the analysis results.
- "Settings" lists the five Gemini variables, with the models chosen today.
- New sections: "Making the analysis report" and "Background picture".
- "How it is built" lists the new files.

**Checked:** the links and file names in the README exist in the repo. `npm test`: 43/43 pass.

## 2026-12-29 · Design: a simple Westeros look

**Asked:** Change only the colours and fonts, and keep the layout:
- dark charcoal background `#1c1a17`
- cards `#2a2622` with a thin gold border
- Cinzel for headings only, off-white body text
- JUSTIFIED in gold, NOT JUSTIFIED in deep red, FAILED still clearly red
- no images or textures
- check that text contrast is readable and that mobile still works

**Decided with the user:** leave the git history as it is, with no force-push. No secret is in it, and rewriting it would break the audit trail. Trying OpenRouter and then dropping it is an honest step, and it is logged above. Skip the background picture.

**Done:**
- `app/globals.css` rewritten around colour variables. Every class keeps its name, so the layout and components are unchanged.
- Cinzel comes through Next's built-in `next/font/google` (no new package). It applies to h1–h4 and the "Stable/Split" label. The font is downloaded at build time and served from this site (`.next/static/media/*.woff2`). The built page has no `fonts.googleapis`/`fonts.gstatic` URL, so visitors' browsers never contact Google.
- **NOT JUSTIFIED is a deep-red badge** (`#8b1e1e`) with off-white text, rather than deep-red text. Deep-red text on the dark card has a contrast of only 1.65:1.
- FAILED cards: red border `#e5484d`, dark red background, light red text and a bright red "FAILED" label.
- Heat map: a gold wash from 6% to 42%, with off-white text at every level.
- Removed the background-picture code (`.panel-trial`) and its mentions in SPEC §7 and the README. SPEC §7 now describes the look.
- Mobile: the tabs and button rows now wrap. Arguments stack below 700 px and verdicts below 900 px, as before. Tables scroll sideways inside their card, and the fact column narrows below 600 px. Next adds the viewport meta tag.

**Contrast check (WCAG AA, 4.5:1 for normal text), computed for every text/background pair:**

| Pair | Ratio |
|---|---|
| body text on page | 13.97 |
| body text on card | 12.08 |
| muted text on card | 6.47 |
| muted text on darker boxes | 5.65 |
| gold on card (JUSTIFIED, headings) | 8.27 |
| NOT JUSTIFIED badge | 8.44 |
| FAILED text | 9.22 |
| FAILED label | 6.17 |
| done chip | 8.73 |
| button and active tab text | 9.57 |
| "moved" in the bias table | 5.95 |
| heat map, lowest level | 4.59 |

All pass. A first heat-map range dropped to 3.49 around 50%, so it was narrowed.

**Checked:** `npm run build` and `npm test` (43/43) pass. The built HTML has the Cinzel font class on `<html>` and the viewport tag. Not checked in a browser by the agent: please check both tabs on the live site and on a phone.

## 2026-12-29 · Second tab renamed "Behind the Verdicts"

**Asked:** Rename the second tab from "Tribunal Analysis" to "Behind the Verdicts".

**Done:** renamed the tab label, the tab's heading, SPEC §7, the README, and the comments in `lib/analysis.ts` and `scripts/analysis.mjs`. Earlier DECISIONS.md entries keep the old name as history.

**Checked:** no "Tribunal Analysis" is left in `app/`, `lib/`, `scripts/`, SPEC or README. The built page shows "Behind the Verdicts". `npm run build` and `npm test` (43/43) pass.

## 2026-12-29 · Caveat: the judges' models differ

**Asked:** Record that the judges use different models, so verdict differences may partly come from the model and not only the philosophy.

**Note:** Judges use different models (chosen to fit free-tier limits), so verdict differences may partly come from the model, not only the philosophy.

The words were agreed with the user. Using different models was a deliberate design choice, so the judges don't share one model's blind spots. The free-tier limits decided *which* models: the larger Flash models timed out or were overloaded (see "Choosing the judge models" above). The trade-off is that the analysis can't fully separate the profile from the model. For example, Judge B (Mill, `gemini-3.5-flash-lite`) is the only one to rule JUSTIFIED. That fits a harm-based profile, but part of it may be the model. A fair test would run all three profiles on one model, or one profile on all three models. This is not done yet, because of the free-tier quota.

**Done:** the same sentence is now in "Method and limits" on the Behind the Verdicts tab, so visitors see it too.

**Checked:** `npm run build` and `npm test` (43/43) pass. The built page contains the sentence.

## 2026-12-29 · Tighter closing instruction for the advocates

**Asked:** Cut the "closing is too long" failures. A live run had an advocate fail, so the judges were "Not run". Earlier today one advocate failed with "closing is 135 words; the limit is 120". Tighten the closing instruction in `prompts/output/advocate-json.md`, keep the profiles unchanged, and keep the 120-word check strict.

**Done:**
- The template value for `closing` is now "at most 120 words; aim for about 100".
- An added line says the 120-word limit is hard, that a longer closing makes the whole reply fail, and to aim for about 100 words in one short paragraph.
- The advocate profiles and the validator are unchanged: a closing of more than 120 words still fails (SPEC §6).

**Checked:**
- `npm run build` and `npm test` (43/43) pass.
- Live, with 2 full runs on the local server (judge models given on the command line as before), all 7 roles succeeded both times. The 8 closings were 91–108 words: Jon 102/96, Tyrion 108/95, Daenerys 104/105, Grey Worm 91/98.

**Open issues:** free-tier 503s can still fail an advocate (3 of 6 full runs earlier today), and the only fix is to run again. A "Try again" button for a failed advocate was suggested but not asked for.

## 2026-12-29 · Tag v1-submission; "Try again" on a failed advocate

**Asked:** Tag the current commit as `v1-submission` and push the tag. Then add "Try again" on failed advocates only. It reruns that advocate, and the judges run once all 4 have succeeded.

**Done:**
- Annotated tag `v1-submission` on `ac6310c` (the last commit before this change), pushed to GitHub.
- `lib/tribunal.ts`: new `runAdvocate()` (its own profile, the evidence rules and the charge sheet only). The full run now uses it too.
- New route `app/api/tribunal/advocate`, which takes `{ chargeSheet, advocate }` and returns `{ result, model }`. It refuses unknown advocates and sheets without agreed facts. Reasons are redacted and the model ID is checked, as in the judge route.
- Page: a failed advocate card has **Try again**, hidden while a full run is in progress, and shows "running…" while it retries. When all 4 advocates have succeeded, the judges that were "Not run" start automatically, each through the existing judge route as its own call, seeing only the 4 arguments. A retry that finishes later still sees the results of other retries.
- SPEC §5.5 and §7.

**Why:** a single 503 on one advocate used to throw away the other three arguments and all three judges (seen on the live site today: Jon failed with "Provider overloaded (503)"). Now one call fixes it.

**Checked:**
- New tests in `tests/judge-models.test.ts`:
  - one call, on `GEMINI_MODEL`, sending Tyrion's own profile and not Jon's
  - unknown advocate and no-facts sheet refused, with no call made
  - a reply with the wrong number of argument points comes back FAILED, never as a result
- `npm test` 46/46 and `npm run build` pass.
- Not clicked through in a browser by the agent.

## 2026-12-29 · Profile × model grid (started; stopped on a 429)

**Asked:** The user asked: to measure the judges fairly, shouldn't they run on the same model, or on all three models each (9 combinations)? Build the 9-combination test and run it locally:
- 1 run per new combination first
- 5 s between calls, no parallel calls
- stop and save on any 429

**The point:** the stability check is still valid as it stands, because it repeats one judge (one profile on one model) on fixed arguments. But *comparing* judges was confounded: Judge B is the only one to rule JUSTIFIED, and its profile and its model always changed together. Crossing all 3 profiles with all 3 models separates the two.

**Done:**
- `runJudge({ …, modelSlot })` and the judge route's optional `modelSlot`. It is limited to `judgeA`, `judgeB` or `judgeC`, the three models configured on the server, so a model name can never be sent. The page never sends it.
- `npm run analysis -- --crossed`:
  - Strictly sequential, 5 s apart, 1 run per cell by default.
  - It stops and saves on the first 429, and keeps the rest of `analysis/report.json`.
  - The saved report only had the advocates' positions, not their full arguments. So the script runs the 4 advocates one by one through the advocate route, saves those arguments in the report, and runs all 9 cells on them (13 calls). The 3 original combinations are run again too, because a grid with two different sets of arguments would not be a fair comparison.
- Behind the Verdicts gets a new "Profile × model" grid (profiles × models, with each judge's own model marked) and a one-line reading:
  - profile decides, model decides, neither, mixed, or "can't be read yet"
  - cells not run show "not run yet"
  - FAILED cells show FAILED, never a verdict
  - the "Stopped early" reason is shown

  The model caveat in "Method and limits" now points to the grid and says whether it is complete.
- SPEC §7 and the README.

**Run (2026-12-29, 22:37, local):** all 4 advocates succeeded. The first grid call (Judge A's profile on `gemini-helium`) returned **429 after 3 attempts**, so the script stopped and saved as instructed. `gemini-helium`'s free-tier quota is very likely used up for today after all of today's runs. The grid now shows that cell as FAILED and the other 8 as "not run yet". The 4 arguments are saved in `report.crossed.advocates`.

**Checked:**
- New tests:
  - `modelSlot` runs a profile on another configured judge model and calls only that model
  - unknown slots (including a raw model name) are refused with no call
  - the grid reading (profile / model / both / mixed / incomplete) in `tests/analysis.test.ts`
- `npm test` 49/49 and `npm run build` pass. The built page shows the grid, the "not run yet" cells and the stop reason.

**Planned next:**
- Once the quota resets (RPD resets at midnight Pacific time), rerun `npm run analysis -- --crossed` to fill the 9 cells.
- Then consider 3 runs per cell. Teaching the script to reuse the saved arguments would save the 4 advocate calls.
- If the rows stay uniform, the philosophy is what separates the judges. If the columns do, the model drives the verdicts.

## 2026-12-29 · Judge A switched to gemini-3.1-flash-lite (helium quota used up)

**Asked:** The user changed `GEMINI_MODEL_JUDGE_A` to `gemini-3.1-flash-lite` in `.env.local` and on Vercel, because `gemini-helium` hit its daily free-tier quota (429). Record this. No other changes.

**Done (by the user):** `GEMINI_MODEL_JUDGE_A=gemini-3.1-flash-lite`. The agent did not open `.env.local`.

**What this means:**
- **Judge A and Judge C now share a model tonight** (`gemini-3.1-flash-lite`). Judge B stays on `gemini-3.5-flash-lite`. Live runs now differ between A and C only by profile, not by model.
- **The "Behind the Verdicts" results were made with `gemini-helium` for Judge A.** This covers the stability, bias and fact-citation report in `analysis/report.json`, generated 2026-12-29 16:29 UTC. The tab shows the model each report used, so it still says `gemini-helium` for Judge A. That is correct for that report, but no longer the model the live Judge A uses. Judge A's citation padding (citing every fact) was measured on `gemini-helium` and may not hold on the new model.
- The model on each live verdict card comes from the server, so live rulings show `gemini-3.1-flash-lite` for Judge A.

**Checked:** only DECISIONS.md changed. No code, SPEC or report change, as asked.

**Open issues:**
- SPEC §3 says the three judge models are set to three different Gemini models. Tonight that is true for two of the three. Switch Judge A back to `gemini-helium` (or another free model) once its quota resets at midnight Pacific time, or update SPEC §3 if the shared model stays.
- The planned profile × model grid run would also make clear how much of Judge A's behaviour came from the model.

## 2026-12-29 · Live results after the switch: everything works; Judge A keeps its verdict on a new model

**Asked:** Record the results of the live run after Judge A's model switch: everything works. Add a short line saying that Judge A still ruling NOT JUSTIFIED after its model changed means the verdict comes from the judge's instructions, not the model, which is a good thing.

**Live run (29 Dec 2026, after Judge A moved to `gemini-3.1-flash-lite`):** all 7 roles done, with no FAILED card and no retry needed.

| Role | Model | Result | Facts cited |
|---|---|---|---|
| Jon Snow (defence) | gemini-3.5-flash-lite | "a tragic last resort" | n/a |
| Tyrion Lannister (defence) | gemini-3.5-flash-lite | "fully justified" | n/a |
| Daenerys Targaryen (prosecution) | gemini-3.5-flash-lite | not justified | n/a |
| Grey Worm (prosecution) | gemini-3.5-flash-lite | not justified | n/a |
| Judge A (Kant) | gemini-3.1-flash-lite | **NOT JUSTIFIED** | R1 F6, R2 F6 |
| Judge B (Mill) | gemini-3.5-flash-lite | **JUSTIFIED** | R1 F2+F3, R2 F4+F5 |
| Judge C (Arendt) | gemini-3.1-flash-lite | **NOT JUSTIFIED** | R1 F6, R2 F6+F7 |

- Every judge principle is a full sentence, not a book title. Every doubt names a specific alternative or assumption, for example "an attempt to capture and detain the ruler".
- The fact-citation map, model tags, the Your verdict panel and the two tabs all show correctly.
- The Behind the Verdicts report is unchanged and still shows `gemini-helium` for Judge A, because that is the model it was made with. The Profile × model grid still shows the stopped first attempt (1 FAILED cell, 8 "not run yet").

**What the run shows:**
1. **Judge A's verdict held across models.** It was NOT JUSTIFIED on `gemini-helium` (5/5 standard runs, plus every bias run) and NOT JUSTIFIED on `gemini-3.1-flash-lite`. This suggests the verdict comes from the Kant profile's instructions, not from the model, which is what the design wants. It is **one run** on the new model, so it is a hint, not proof. The full Profile × model grid is the proper test.
2. **Judge A's citation padding went away with the model.** On `gemini-helium` it cited all 8 facts in every analysis run. On `gemini-3.1-flash-lite` it cited only F6 ("alone, no trial, no warning"), the fact a duty-and-lawful-authority profile should rest on. So the padding looks like a habit of `gemini-helium`, not of the profile. Again this is one run.
3. **Judge B still differs from A and C**, and it still cites harm facts (F2–F5) while A and C cite F6. Judges A and C now share a model and still differ from B. That fits "the profile drives the verdict", but B's model is also different, so only the grid can separate the two.

**Done:** one line on Behind the Verdicts, under the Profile × model grid's "Reading":

> **First sign:** Judge A ruled NOT JUSTIFIED on `gemini-helium` (every analysis run) and again after it moved to `gemini-3.1-flash-lite` (live run, 29 Dec). Its verdict seems to come from its instructions (the Kant profile), not from the model. That's a good sign. It is one run on the new model, so it's a hint, not proof.

I added the "one run, hint not proof" wording so the page doesn't claim more than the evidence shows.

**Checked:** `npm run build` and `npm test` (49/49) pass. The built page contains the line.

## 2026-12-29 · Final link, SPEC tidy-up

**Asked:** Add the final live link. Remove the Milestones section from SPEC.md. Tidy DECISIONS.md wording. Add a project description on GitHub.

**Done:**
- README "Live app": https://po-s-jonsnow-tribunal-pbmkx5fke-po-e545.vercel.app/
- SPEC.md: removed §9 Milestones. The SPEC now ends with §8 Definition of done.
- DECISIONS.md:
  - wording tidied
  - corrected two places that used "herself" for the user to "themselves"
- GitHub description: the `gh` CLI isn't installed here, and the agent did not take the GitHub token from the credential manager. The user sets the description in the repository settings.

**Checked:** `npm run build` and `npm test` pass.

## 2026-12-29 · README live link set to the public production address

**Asked:** Point the README's "Live app" line at the public address.

**Done:** "Live app" is now https://po-s-jonsnow-tribunal.vercel.app/ (Vercel's production address for the project). The deployment-specific address used before sends visitors who are not logged into Vercel to a Vercel login page (Deployment Protection), so it is not publicly accessible.

**Checked:** without logging in, https://po-s-jonsnow-tribunal.vercel.app/ answers 200 and serves the current version (Behind the Verdicts, the Profile × model grid and the Judge A note are on the page).

## 2026-12-29 · The coding agent is named: Claude Code

**Asked:** Make it explicit that the project was built with Claude Code.

**Done:**
- README: new "Coding agent" section. It says the project was built by directing **Claude Code** (Anthropic), with `CLAUDE.md` as its context file from the first day, and describes the working loop: plan, approval, change, tests, DECISIONS.md entry, commit and push.
- `CLAUDE.md`: the heading now reads "Context for the coding agent (Claude Code)". No rules changed.

**Checked:** documentation only. `npm test` and `npm run build` pass.
