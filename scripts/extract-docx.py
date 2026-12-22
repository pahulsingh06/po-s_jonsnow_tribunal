"""Extract the text of a .docx file to markdown, using only the standard library.

Keeps headings (Heading 1-6 styles -> #), list paragraphs (-> "- "),
plain paragraphs, and tables (-> markdown tables), in document order.

Usage: python scripts/extract-docx.py <input.docx> <output.md>
"""

import re
import sys
import zipfile
import xml.etree.ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def load_styles(z):
    """Map styleId -> style name, so headings can be detected by name."""
    names = {}
    try:
        root = ET.fromstring(z.read("word/styles.xml"))
    except KeyError:
        return names
    for s in root.iter(W + "style"):
        sid = s.get(W + "styleId")
        name_el = s.find(W + "name")
        if sid and name_el is not None:
            names[sid] = name_el.get(W + "val", "")
    return names


def run_text(p):
    """Concatenate the text of a paragraph, keeping tabs and line breaks."""
    out = []
    for el in p.iter():
        if el.tag == W + "t":
            out.append(el.text or "")
        elif el.tag == W + "tab":
            out.append("\t")
        elif el.tag in (W + "br", W + "cr"):
            out.append("\n")
    return "".join(out)


def para_to_md(p, styles):
    text = run_text(p).strip()
    if not text:
        return None
    ppr = p.find(W + "pPr")
    style_name = ""
    is_list = False
    if ppr is not None:
        ps = ppr.find(W + "pStyle")
        if ps is not None:
            sid = ps.get(W + "val", "")
            style_name = styles.get(sid, sid)
        if ppr.find(W + "numPr") is not None:
            is_list = True
    m = re.match(r"(?i)heading\s*(\d)", style_name)
    if m:
        return "#" * int(m.group(1)) + " " + text
    if style_name.lower() == "title":
        return "# " + text
    if is_list or "list" in style_name.lower():
        return "- " + text
    return text


def cell_text(tc, styles):
    parts = []
    for p in tc.iter(W + "p"):
        t = run_text(p).strip()
        if t:
            parts.append(t)
    return " <br> ".join(parts).replace("|", "\\|").replace("\n", " ")


def table_to_md(tbl, styles):
    rows = []
    for tr in tbl.findall(W + "tr"):
        rows.append([cell_text(tc, styles) for tc in tr.findall(W + "tc")])
    if not rows:
        return None
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |",
             "| " + " | ".join(["---"] * width) + " |"]
    for r in rows[1:]:
        lines.append("| " + " | ".join(r) + " |")
    return "\n".join(lines)


def main():
    if len(sys.argv) != 3:
        sys.exit("Usage: python scripts/extract-docx.py <input.docx> <output.md>")
    src, dst = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(src) as z:
        styles = load_styles(z)
        body = ET.fromstring(z.read("word/document.xml")).find(W + "body")
    blocks = []
    for el in body:
        if el.tag == W + "p":
            md = para_to_md(el, styles)
        elif el.tag == W + "tbl":
            md = table_to_md(el, styles)
        else:
            md = None
        if md:
            blocks.append(md)
    with open(dst, "w", encoding="utf-8") as f:
        f.write("\n\n".join(blocks) + "\n")
    print(f"Wrote {len(blocks)} blocks to {dst}")


if __name__ == "__main__":
    main()
