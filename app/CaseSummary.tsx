import type { ReactNode } from "react";

/** Render **bold** spans as <strong>, everything else as plain text (no raw HTML). */
function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      part
    ),
  );
}

/** Show prompts/case-summary.md: paragraphs separated by blank lines, with **bold** labels. */
export default function CaseSummary({ markdown }: { markdown: string }) {
  const paragraphs = markdown
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <section className="card">
      <h2>Case summary</h2>
      {paragraphs.map((p, i) => (
        <p key={i}>{renderInline(p)}</p>
      ))}
    </section>
  );
}
