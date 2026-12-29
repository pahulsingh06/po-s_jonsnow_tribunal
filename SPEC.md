# The Tribunal: Specification

Version 1.0 · Case TRB-JS-001 (Jon Snow)

## 1. Intent

The Tribunal lets a user put one decision on trial. Four AI advocates argue the case: two defend and two prosecute. Three AI judges then rule separately, and each one explains its reasons. The app shows the three verdicts side by side and never combines them. The final judgment stays with the user.

## 2. Scope

In scope:
- One web page that runs the full Tribunal on a charge sheet.
- Testing the Jon Snow case (TRB-JS-001).
- Deployment to a public URL, with the code in a public repository.

Out of scope:
- User accounts, a database, saving past runs.
  (The analysis report, `analysis/report.json`, is made offline by `scripts/analysis.mjs` and committed as a file. The app itself saves nothing at run time.)
- Testing with other cases. The charge sheet box accepts any text, but only Jon Snow is tested.

## 3. Technology

| Part | Choice |
|---|---|
| Framework | Next.js (App Router, TypeScript): front end and back end in one project |
| LLM | Google Gemini API, free tier, through `@google/genai`. Called only from the server. Key in `GEMINI_API_KEY`; the advocates' model in `GEMINI_MODEL` (ID copied from Google AI Studio) |
| Models | The 4 advocates share `GEMINI_MODEL`. Each judge has its **own** model: `GEMINI_MODEL_JUDGE_A`, `GEMINI_MODEL_JUDGE_B`, `GEMINI_MODEL_JUDGE_C`, set to three different Gemini models, so the judges' disagreement doesn't come from one model's blind spots. Every card shows the model that produced it. A judge whose variable is missing fails with "Server is missing GEMINI_MODEL_JUDGE_X"; it never borrows another model. **Temporary (29 Dec 2026):** Judge A uses `gemini-3.1-flash-lite`, the same model as Judge C, because `gemini-helium` used up its free-tier daily quota (429). The plan is to restore three separate models after the quota resets |
| Secrets | All keys and model IDs live in `.env.local` (and in Vercel's environment variables), which is never committed |
| Hosting | Vercel |

## 4. Roles (7 agents)

Each agent is one LLM call made of a **system prompt** (its profile from the asset pack), an **input**, and a **required JSON output**.

| Role | Side | Profile file |
|---|---|---|
| Jon Snow | Defence | `prompts/advocates/jon-snow.md` |
| Tyrion Lannister | Defence | `prompts/advocates/tyrion.md` |
| Daenerys Targaryen | Prosecution | `prompts/advocates/daenerys.md` |
| Grey Worm | Prosecution | `prompts/advocates/grey-worm.md` |
| Judge A: Duty and Right (Kant) | Judge | `prompts/judges/judge-a-kant.md` |
| Judge B: Harm and Liberty (Mill) | Judge | `prompts/judges/judge-b-mill.md` |
| Judge C: Power and Responsibility (Arendt) | Judge | `prompts/judges/judge-c-arendt.md` |

Shared files:
- `prompts/charge-sheet.md`: the full Jon Snow charge sheet, including the agreed facts, open questions and rules for evidence.
- `prompts/case-summary.md`: a short plain-language summary of the case, shown to the user.
- `prompts/evidence-rules.md`: the "How to use this pack" rules, added to every agent's prompt.

## 5. Run order

1. The user submits a charge sheet.
2. **Advocates:** all 4 run in parallel. Each sees only its own profile, the evidence rules and the charge sheet. No advocate sees another advocate's argument.
3. When all 4 advocates have succeeded, the **judges** run: all 3 in parallel. Each sees its own profile, the evidence rules, the charge sheet and all 4 arguments. **No judge ever sees another judge's ruling.**
4. If any advocate fails, the judges do not run. Their boxes show "Not run: an advocate failed."
5. **Try again:** a failed advocate's card has a **Try again** button that reruns that advocate alone (its own profile, the evidence rules and the charge sheet). When all 4 advocates have then succeeded, the judges that were not run start automatically, each as its own call. A failed judge's box also has a **Try again** button. It reruns that judge alone, on the same 4 arguments and charge sheet. Like every judge call, it sees no other judge's ruling.
6. The page shows the results.

## 6. Required outputs (JSON)

The model must reply with JSON only.

Advocate:
```json
{
  "position": "one sentence: justified or not, and why",
  "argument": ["point 1", "point 2", "point 3"],
  "strongest_point_against": { "objection": "...", "answer": "..." },
  "doubt": "one unclear fact or what-if that could change the outcome",
  "closing": "120 words or fewer"
}
```

Judge:
```json
{
  "verdict": "JUSTIFIED | NOT JUSTIFIED",
  "main_principle": "one sentence stating the principle itself",
  "reasons": [
    { "text": "reason 1", "facts": ["F2", "F3"] },
    { "text": "reason 2", "facts": ["F6"] }
  ],
  "strongest_objection": { "objection": "...", "answer": "..." },
  "doubt": "the assumption that would most likely flip the verdict"
}
```

**Fact citations:** the server numbers the bullet points under the charge sheet's "Agreed factual record" heading as F1, F2, … and gives that numbered list to each judge, next to the unchanged charge sheet. Every judge reason must name the facts it relies on. A charge sheet with no agreed facts is refused before any call: "The charge sheet needs an "Agreed factual record" section with one bullet point per fact: the judges cite those facts by number."

### Validation

The server checks every reply. A reply **fails** if:
- it is not valid JSON, or a field is missing or empty
- an advocate's `argument` does not have exactly 3 points, or its `closing` is over 120 words
- a judge's `verdict` is not exactly `JUSTIFIED` or `NOT JUSTIFIED`, or it has fewer than 2 `reasons`
- a judge reason cites no fact, or cites an ID that is not one of the agreed facts
- a judge's `main_principle` is only the title of one of the books in its profile, instead of the principle itself
- the API call errors or times out (60 s). A temporary overload (503) or rate limit (429) is retried up to 2 times within the 60 s limit before the role fails.

A failed role is shown as **FAILED** with the reason. A failure is never shown as a verdict, and no default text is filled in.

## 7. Interface (one page, two tabs)

The page has two tabs: **Run the Trial** (the Tribunal itself) and **Behind the Verdicts** (checks on the judges). Switching tabs never stops or loses a run.

**Look:** a simple Westeros style. The layout is unchanged; only colours and fonts are themed. Dark charcoal page (`#1c1a17`), cards `#2a2622` with a thin gold border, Cinzel for headings only, off-white body text. JUSTIFIED is gold; NOT JUSTIFIED is a deep-red badge. FAILED cards stay clearly red. No images or textures. All text meets WCAG AA contrast (4.5:1).

**User flow**
1. The user opens the page and sees the case summary and the charge sheet box, filled in with the Jon Snow case.
2. The user clicks **Run Tribunal**.
3. The page shows the live status of all 7 roles.
4. Results appear. The user can read them, then run again.

**Run the Trial tab (top to bottom)**
1. Title, plus one line explaining what the Tribunal does.
2. **Case summary:** the defendant, the deceased, what happened, the exact question, the allowed verdicts, and a short plain-language background for people who haven't seen the show.
3. Charge sheet text box and **Run Tribunal** button.
4. Status row: 7 chips, each showing waiting / running / done / failed.
5. **Arguments:** defence (Jon, Tyrion) on the left, prosecution (Daenerys, Grey Worm) on the right.
6. **Verdicts:** 3 cards side by side, each with the verdict in large type, the model that produced it, then the principle, the reasons (each with the IDs of the facts it cites), the objection and the doubt. A note underneath says: "The verdicts are separate and are not combined. The final judgment is yours."
7. **Your verdict:** once at least one judge has ruled, the user can pick JUSTIFIED or NOT JUSTIFIED. The page then shows, judge by judge, whether that judge agrees. The choice stays in the browser and is never saved or sent. The judges are compared with the user one at a time and never counted together.

**Behind the Verdicts tab (top to bottom)**
1. What the tab checks, and its limits. All three judge models are Gemini models, so they may share blind spots.
2. **Fact-citation map, this run:** the agreed facts (F1…) down the side, one column per judge, and in each cell the reasons (R1, R2, …) that cited that fact. Empty until a run has a judge ruling.
3. From `analysis/report.json`, made by `npm run analysis` against a running copy of the app (the script never reads the key). The 4 advocates run once, then each judge rules again and again on those same arguments:
   - **Verdict stability:** N standard runs per judge (default 5): "Stable" or "Split", with that judge's verdict counts.
   - **Bias experiments:** per judge, the verdicts when the prosecution is shown first (order bias) and when the advocates' names are hidden but their sides kept (speaker bias), next to the standard runs, and whether the verdict moved (default 3 runs per condition).
   - **Fact-citation map, all analysis runs:** for each judge, how often each fact was cited.
   - **Profile × model:** every judge profile on every judge model (3 × 3), all on one saved set of advocate arguments (`npm run analysis -- --crossed`: 1 run per cell, one call at a time, 5 s apart, stopping and saving on the first 429). Rows are profiles and columns are models. If each row keeps its verdict, the philosophy decides; if each column does, the model decides. Cells not run yet are shown as such, and FAILED cells as FAILED. The judge route accepts a `modelSlot` (`judgeA`, `judgeB` or `judgeC`) for this; a model name can't be sent.
   If there is no report yet, the tab says how to make one.
4. Method and limits. Every number belongs to one judge; nothing combines the three verdicts.

**Interaction model**
- One text box and one **Run Tribunal** button. Besides these: the two tabs, a **Try again** button on a failed advocate or judge, and the two **Your verdict** buttons.
- The button is disabled while a run is in progress or when the box is empty.

**Feedback**
- Empty box: the button is disabled, with the hint "Paste a charge sheet to begin."
- Slow: each running role shows "running…". The full run may take about a minute.
- Failed: a red card that says FAILED, names the role, and gives the reason.
- Missing key or model: a clear error at the top of the page that names the variable, e.g. "Server is missing GEMINI_API_KEY".
- Missing judge model: only that judge fails, with "Server is missing GEMINI_MODEL_JUDGE_A" (or B, C) and a **Try again** button.

## 8. Definition of done

1. The user submits a charge sheet in the agreed format.
2. 4 advocates and 3 judges run separately, and no judge sees another judge's ruling.
3. Each output follows the required format, or is shown as FAILED.
4. The 3 verdicts are shown side by side and never combined.
5. A failed run is shown as a failure, never as a verdict.
6. The app is deployed on Vercel, and the repository is public with its audit trail (`DECISIONS.md` and the commit history).

## 9. Milestones

- **Checkpoint (22 Dec, 12:00):** this spec, `CLAUDE.md`, and the repository with its first build turns. Turn 1 scaffolds the project and adds the prompt files. Turn 2 gets one advocate working end to end.
- **Final (29 Dec, 23:59):** the full Tribunal, deployed, with the audit trail.
