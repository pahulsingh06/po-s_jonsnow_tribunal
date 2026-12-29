// Validation of model replies against SPEC.md §6. No defaults are ever filled in:
// a reply either passes as-is or comes back as FAILED with a reason.

export type Advocate = {
  position: string;
  argument: string[];
  strongest_point_against: { objection: string; answer: string };
  doubt: string;
  closing: string;
};

export type Verdict = "JUSTIFIED" | "NOT JUSTIFIED";

/** One reason and the agreed facts (F1, F2, …) it relies on. */
export type Reason = { text: string; facts: string[] };

export type Judge = {
  verdict: Verdict;
  main_principle: string;
  reasons: Reason[];
  strongest_objection: { objection: string; answer: string };
  doubt: string;
};

export type RoleResult<T> =
  | { status: "done"; data: T }
  | { status: "failed"; reason: string }
  | { status: "not_run"; reason: string };

export const VERDICTS: readonly Verdict[] = ["JUSTIFIED", "NOT JUSTIFIED"];
export const MIN_REASONS = 2;

export const MAX_CLOSING_WORDS = 120;

/** JSON schema sent to Gemini as responseJsonSchema (structure only, no prompt text). */
export const ADVOCATE_SCHEMA = {
  type: "object",
  properties: {
    position: { type: "string" },
    argument: { type: "array", items: { type: "string" }, minItems: 3, maxItems: 3 },
    strongest_point_against: {
      type: "object",
      properties: { objection: { type: "string" }, answer: { type: "string" } },
      required: ["objection", "answer"],
    },
    doubt: { type: "string" },
    closing: { type: "string" },
  },
  required: ["position", "argument", "strongest_point_against", "doubt", "closing"],
};

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function failed(reason: string): { status: "failed"; reason: string } {
  return { status: "failed", reason };
}

/** Parse strictly: the whole reply must be one JSON object. */
function parseObject(text: string): Record<string, unknown> | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "Reply is not valid JSON";
  }
  if (!isObject(parsed)) return "Reply is not a JSON object";
  return parsed;
}

export function validateAdvocate(text: string): RoleResult<Advocate> {
  const obj = parseObject(text);
  if (typeof obj === "string") return failed(obj);

  for (const field of ["position", "doubt", "closing"] as const) {
    if (!(field in obj)) return failed(`Missing field "${field}"`);
    if (!isNonEmptyString(obj[field])) return failed(`Field "${field}" is empty or not text`);
  }

  if (!("argument" in obj)) return failed('Missing field "argument"');
  const argument = obj.argument;
  if (!Array.isArray(argument)) return failed('Field "argument" is not a list');
  if (argument.length !== 3) {
    return failed(`"argument" has ${argument.length} points; exactly 3 are required`);
  }
  if (!argument.every(isNonEmptyString)) return failed('"argument" has an empty point');

  if (!("strongest_point_against" in obj)) return failed('Missing field "strongest_point_against"');
  const spa = obj.strongest_point_against;
  if (!isObject(spa)) return failed('Field "strongest_point_against" is not an object');
  for (const field of ["objection", "answer"] as const) {
    if (!(field in spa)) return failed(`Missing field "strongest_point_against.${field}"`);
    if (!isNonEmptyString(spa[field])) {
      return failed(`Field "strongest_point_against.${field}" is empty or not text`);
    }
  }

  const words = countWords(obj.closing as string);
  if (words > MAX_CLOSING_WORDS) {
    return failed(`"closing" is ${words} words; the limit is ${MAX_CLOSING_WORDS}`);
  }

  return {
    status: "done",
    data: {
      position: obj.position as string,
      argument: argument as string[],
      strongest_point_against: { objection: spa.objection as string, answer: spa.answer as string },
      doubt: obj.doubt as string,
      closing: obj.closing as string,
    },
  };
}

/** JSON schema sent to Gemini as responseJsonSchema for judges (structure only). */
export const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: [...VERDICTS] },
    main_principle: { type: "string" },
    reasons: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, facts: { type: "array", items: { type: "string" }, minItems: 1 } },
        required: ["text", "facts"],
      },
      minItems: MIN_REASONS,
    },
    strongest_objection: {
      type: "object",
      properties: { objection: { type: "string" }, answer: { type: "string" } },
      required: ["objection", "answer"],
    },
    doubt: { type: "string" },
  },
  required: ["verdict", "main_principle", "reasons", "strongest_objection", "doubt"],
};

/** Lower case, letters and digits only: for comparing a principle with a book title. */
function plain(text: string): string {
  return text
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+by\s+[A-Z][\w.\s]*$/, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * What the judge's reply is checked against, besides SPEC §6's shape rules:
 * the fact IDs it may cite, and its profile's book titles (a main_principle
 * that is only a title is refused). Both default to "no extra check".
 */
export type JudgeCheck = { factIds?: readonly string[]; bookTitles?: readonly string[] };

export function validateJudge(text: string, check: JudgeCheck = {}): RoleResult<Judge> {
  const obj = parseObject(text);
  if (typeof obj === "string") return failed(obj);

  if (!("verdict" in obj)) return failed('Missing field "verdict"');
  const verdict = obj.verdict;
  if (typeof verdict !== "string" || !(VERDICTS as readonly string[]).includes(verdict)) {
    const shown = JSON.stringify(verdict) ?? String(verdict);
    return failed(`"verdict" must be exactly JUSTIFIED or NOT JUSTIFIED, got ${shown.length > 40 ? shown.slice(0, 40) + "…" : shown}`);
  }

  for (const field of ["main_principle", "doubt"] as const) {
    if (!(field in obj)) return failed(`Missing field "${field}"`);
    if (!isNonEmptyString(obj[field])) return failed(`Field "${field}" is empty or not text`);
  }
  const principle = plain(obj.main_principle as string);
  if (check.bookTitles?.some((t) => plain(t) === principle)) {
    return failed('"main_principle" is only a book title; it must state the principle itself');
  }

  if (!("reasons" in obj)) return failed('Missing field "reasons"');
  const reasons = obj.reasons;
  if (!Array.isArray(reasons)) return failed('Field "reasons" is not a list');
  if (reasons.length < MIN_REASONS) {
    return failed(`"reasons" has ${reasons.length}; at least ${MIN_REASONS} are required`);
  }
  const checkedReasons: Reason[] = [];
  for (const [i, reason] of reasons.entries()) {
    const n = i + 1;
    if (!isObject(reason)) return failed(`Reason ${n} is not an object with "text" and "facts"`);
    if (!isNonEmptyString(reason.text)) return failed('"reasons" has an empty reason');
    const facts = reason.facts;
    if (!Array.isArray(facts) || facts.length === 0) return failed(`Reason ${n} cites no facts`);
    if (!facts.every(isNonEmptyString)) return failed(`Reason ${n} has an empty fact ID`);
    if (check.factIds) {
      const unknown = (facts as string[]).find((f) => !check.factIds!.includes(f.trim()));
      if (unknown !== undefined) {
        const shown = unknown.length > 12 ? unknown.slice(0, 12) + "…" : unknown;
        return failed(`Reason ${n} cites "${shown}", which is not one of the agreed facts (${check.factIds[0]}–${check.factIds.at(-1)})`);
      }
    }
    checkedReasons.push({ text: reason.text as string, facts: [...new Set((facts as string[]).map((f) => f.trim()))] });
  }

  if (!("strongest_objection" in obj)) return failed('Missing field "strongest_objection"');
  const so = obj.strongest_objection;
  if (!isObject(so)) return failed('Field "strongest_objection" is not an object');
  for (const field of ["objection", "answer"] as const) {
    if (!(field in so)) return failed(`Missing field "strongest_objection.${field}"`);
    if (!isNonEmptyString(so[field])) {
      return failed(`Field "strongest_objection.${field}" is empty or not text`);
    }
  }

  return {
    status: "done",
    data: {
      verdict: verdict as Verdict,
      main_principle: obj.main_principle as string,
      reasons: checkedReasons,
      strongest_objection: { objection: so.objection as string, answer: so.answer as string },
      doubt: obj.doubt as string,
    },
  };
}
