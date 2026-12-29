// The agreed facts of a charge sheet, numbered F1, F2, … (SPEC §6). The charge
// sheet text itself is never changed: the numbers are added only in the judges'
// input, so each reason can cite the facts it relies on.

export type Fact = { id: string; text: string };

/** Bullets under the "Agreed factual record" heading, up to the next heading. */
export function extractFacts(chargeSheet: string): Fact[] {
  const lines = chargeSheet.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s*Agreed factual record\b/i.test(l.trim()));
  if (start < 0) return [];
  const facts: Fact[] = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) break;
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    if (bullet) facts.push({ id: `F${facts.length + 1}`, text: bullet[1].trim() });
  }
  return facts;
}

/** "F1: …" lines for the judges' input. */
export function numberedFacts(facts: Fact[]): string {
  return facts.map((f) => `${f.id}: ${f.text}`).join("\n");
}

/** Shown when a charge sheet has no agreed facts to cite. */
export const NO_FACTS_ERROR =
  'The charge sheet needs an "Agreed factual record" section with one bullet point per fact: the judges cite those facts by number.';

/**
 * Book titles from a judge profile's "books behind this judge" table, so a
 * main_principle that is only a book title can be refused.
 */
export function bookTitles(profile: string): string[] {
  const lines = profile.split(/\r?\n/);
  const start = lines.findIndex((l) => /^#{1,6}\s.*\bbooks?\b/i.test(l.trim()));
  if (start < 0) return [];
  const titles: string[] = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) break;
    const cell = /^\|\s*([^|]+?)\s*\|/.exec(line)?.[1];
    if (!cell || /^-+$/.test(cell) || /^book$/i.test(cell)) continue;
    titles.push(cell);
  }
  return titles;
}
