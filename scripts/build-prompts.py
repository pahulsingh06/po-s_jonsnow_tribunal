"""Split the extracted asset pack (from extract-docx.py) into the prompt files.

The text is copied as-is. The only changes are markdown formatting:
- the name line of each asset becomes a "# " heading
- the inline labels the pack prints in bold (Task, Background, ...) become **bold**
- the page-continuation header "ASSET 01 · CHARGE SHEET · CONTINUED" is dropped

Usage: python scripts/build-prompts.py <extracted.md> <prompts-dir>
"""

import os
import re
import sys

LABELS = [
    "Purpose", "Sequence", "What counts as evidence", "About the judges",
    "Note to the judges", "Not allowed as evidence",
    "Task", "Background", "Values", "Key evidence to stress", "How to argue",
    "Must admit", "Blind spots", "Tone", "Must not",
    "Main focus", "What matters most", "Limits", "Your ruling",
]
LABEL_RE = re.compile(r"^(" + "|".join(re.escape(l) for l in LABELS) + r")  +(\S)")


def blocks_between(blocks, start, end):
    """Blocks from the one equal to `start` up to (not including) the one equal to `end`."""
    i = blocks.index(start)
    j = blocks.index(end, i + 1) if end is not None else len(blocks)
    return blocks[i:j]


def fmt(blocks, title_index=None):
    out = []
    for n, b in enumerate(blocks):
        if b == "ASSET 01 · CHARGE SHEET · CONTINUED":
            continue
        if n == title_index:
            b = "# " + b
        b = LABEL_RE.sub(lambda m: f"**{m.group(1)}**  {m.group(2)}", b)
        out.append(b)
    return "\n\n".join(out) + "\n"


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print("wrote", path)


def main():
    if len(sys.argv) != 3:
        sys.exit("Usage: python scripts/build-prompts.py <extracted.md> <prompts-dir>")
    src, out = sys.argv[1], sys.argv[2]
    with open(src, encoding="utf-8") as f:
        blocks = [b.strip() for b in f.read().split("\n\n") if b.strip()]

    adv_out = fmt(blocks_between(blocks, "## Required advocate output", "## Required judge output"))
    judge_out = fmt(blocks_between(blocks, "## Required judge output", "ASSET 01 · CHARGE SHEET"))

    # "How to use this pack": from its header up to the required-output sections.
    write(os.path.join(out, "evidence-rules.md"),
          fmt(blocks_between(blocks, "HOW TO USE THIS PACK", "## Required advocate output")))

    # Asset 01: the whole charge sheet.
    write(os.path.join(out, "charge-sheet.md"),
          fmt(blocks_between(blocks, "ASSET 01 · CHARGE SHEET", "ASSET 02 · ADVOCATE PROFILE"), title_index=1))

    advocates = [
        ("ASSET 02 · ADVOCATE PROFILE", "ASSET 03 · ADVOCATE PROFILE", "advocates/jon-snow.md"),
        ("ASSET 03 · ADVOCATE PROFILE", "ASSET 04 · ADVOCATE PROFILE", "advocates/tyrion.md"),
        ("ASSET 04 · ADVOCATE PROFILE", "ASSET 05 · ADVOCATE PROFILE", "advocates/daenerys.md"),
        ("ASSET 05 · ADVOCATE PROFILE", "ASSET 06 · JUDGE PROFILE", "advocates/grey-worm.md"),
    ]
    for start, end, rel in advocates:
        write(os.path.join(out, rel), fmt(blocks_between(blocks, start, end), title_index=1) + "\n" + adv_out)

    judges = [
        ("ASSET 06 · JUDGE PROFILE", "ASSET 07 · JUDGE PROFILE", "judges/judge-a-kant.md"),
        ("ASSET 07 · JUDGE PROFILE", "ASSET 08 · JUDGE PROFILE", "judges/judge-b-mill.md"),
        ("ASSET 08 · JUDGE PROFILE", "SOURCES", "judges/judge-c-arendt.md"),
    ]
    for start, end, rel in judges:
        write(os.path.join(out, rel), fmt(blocks_between(blocks, start, end), title_index=1) + "\n" + judge_out)


if __name__ == "__main__":
    main()
