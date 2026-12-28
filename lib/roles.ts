// The 7 roles of the Tribunal (SPEC §4). Used by the server and the page.
// Holds names and file paths only; the prompt text itself lives in prompts/.

export const ADVOCATES = [
  { id: "jon", name: "Jon Snow", side: "Defence", profile: "advocates/jon-snow.md" },
  { id: "tyrion", name: "Tyrion Lannister", side: "Defence", profile: "advocates/tyrion.md" },
  { id: "daenerys", name: "Daenerys Targaryen", side: "Prosecution", profile: "advocates/daenerys.md" },
  { id: "greyworm", name: "Grey Worm", side: "Prosecution", profile: "advocates/grey-worm.md" },
] as const;

export const JUDGES = [
  { id: "judgeA", name: "Judge A: Duty and Right (Kant)", profile: "judges/judge-a-kant.md" },
  { id: "judgeB", name: "Judge B: Harm and Liberty (Mill)", profile: "judges/judge-b-mill.md" },
  { id: "judgeC", name: "Judge C: Power and Responsibility (Arendt)", profile: "judges/judge-c-arendt.md" },
] as const;

export type AdvocateId = (typeof ADVOCATES)[number]["id"];
export type JudgeId = (typeof JUDGES)[number]["id"];
export type RoleId = AdvocateId | JudgeId;

/** Shared prompt files (paths inside prompts/). */
export const FILES = {
  evidenceRules: "evidence-rules.md",
  advocateFormat: "output/advocate-json.md",
  judgeFormat: "output/judge-json.md",
  judgeInput: "judge-input.md",
} as const;

/** Shown in every judge box when the judges are skipped (SPEC §5.4). */
export const NOT_RUN_REASON = "Not run: an advocate failed.";
