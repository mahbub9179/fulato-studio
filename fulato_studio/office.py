"""A printable PDF, made by the browser that also makes the exports."""
import html
import re


def to_html(md: str) -> str:
    """The small part of Markdown the sheets use: headings, lists, tables, bold and paragraphs."""
    line = lambda s: re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", html.escape(s))
    out, table, items = [], [], []

    def flush():
        if table:
            head, *rest = [[c.strip() for c in r.strip().strip("|").split("|")] for r in table if not re.fullmatch(r"[\s|:-]+", r)]
            out.append("<table><tr>" + "".join(f"<th>{line(c)}</th>" for c in head) + "</tr>"
                       + "".join("<tr>" + "".join(f"<td>{line(c)}</td>" for c in r) + "</tr>" for r in rest) + "</table>")
            table.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{line(x)}</li>" for x in items) + "</ul>")
            items.clear()
    for s in md.splitlines():
        if s.lstrip().startswith("|"):
            table.append(s)
            continue
        if s.lstrip().startswith(("- ", "* ")):
            items.append(s.lstrip()[2:])
            continue
        flush()
        h = len(s) - len(s.lstrip("#"))
        if 1 <= h <= 4 and s[h:h + 1] == " ":
            out.append(f"<h{h}>{line(s[h + 1:])}</h{h}>")
        elif s.strip():
            out.append(f"<p>{line(s)}</p>")
    flush()
    return "\n".join(out)


CSS = ("body{font:11pt 'Segoe UI','Nirmala UI',Arial,sans-serif;color:#1c2330}h1{font-size:20pt}h2{font-size:14pt}"
       "table{border-collapse:collapse;width:100%}th,td{border:1px solid #cfd6e0;padding:5px 8px;text-align:left}th{background:#f1f4f8}")


def build_pdf(title: str, md: str) -> bytes:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        raise ValueError("PDF needs the optional Playwright package. The other formats work without it.") from e
    body = to_html(md)
    if not body.startswith("<h1>"):
        body = f"<h1>{html.escape(title)}</h1>" + body
    with sync_playwright() as p:
        b = p.chromium.launch()
        try:
            pg = b.new_page()
            pg.set_content(f"<!doctype html><meta charset='utf-8'><title>{html.escape(title)}</title><style>{CSS}</style>{body}", wait_until="load")
            return pg.pdf(format="A4", print_background=True, margin={"top": "16mm", "bottom": "16mm", "left": "14mm", "right": "14mm"})
        finally:
            b.close()
