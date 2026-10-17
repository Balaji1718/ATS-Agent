"""Text extraction for PDF, DOCX, LaTeX and plain-text inputs.

LaTeX handling is deliberately two-track:

* ``tex_to_text`` produces *readable* prose with commands stripped, used for
  analysis.
* ``read_tex`` returns the untouched source, which is never rewritten unless
  the caller explicitly asks for tailoring.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List, Tuple

# Characters that appear in extracted PDF text when the font encoding is broken.
_GARBLE_RE = re.compile(r"[\ufffd\u25a1\u2588]|\(\?\)")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


class ExtractionError(RuntimeError):
    """Raised when a document cannot be read at all."""


def detect_kind(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return "pdf"
    if suffix in (".docx", ".doc"):
        return "docx"
    if suffix in (".tex", ".latex"):
        return "tex"
    if suffix in (".txt", ".md", ".text"):
        return "txt"
    return "unknown"


def extract_text(path: Path) -> Tuple[str, str, List[str]]:
    """Return ``(text, kind, warnings)`` for any supported document."""
    path = Path(path)
    if not path.exists():
        raise ExtractionError(f"File not found: {path}")
    kind = detect_kind(path)
    warnings: List[str] = []

    if kind == "pdf":
        text, warnings = _extract_pdf(path)
    elif kind == "docx":
        text, warnings = _extract_docx(path)
    elif kind == "tex":
        raw = path.read_text(encoding="utf-8", errors="replace")
        text = tex_to_text(raw)
        if not text.strip():
            warnings.append("LaTeX file produced no readable text after stripping commands.")
    elif kind == "txt":
        text = path.read_text(encoding="utf-8", errors="replace")
    else:
        raise ExtractionError(
            f"Unsupported file type '{path.suffix}'. Supported: .pdf .docx .tex .txt"
        )

    text = _CONTROL_RE.sub(" ", text)
    if _GARBLE_RE.search(text):
        warnings.append(
            "Extracted text contains replacement/garbled characters; "
            "the PDF may use a font without a usable text layer."
        )
    return text, kind, warnings


def read_tex(path: Path) -> str:
    """Return raw LaTeX source, untouched."""
    return Path(path).read_text(encoding="utf-8", errors="replace")


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------
def _extract_pdf(path: Path) -> Tuple[str, List[str]]:
    warnings: List[str] = []
    try:
        from .pdfcompat import pymupdf

        fitz = pymupdf()
    except ImportError as exc:  # pragma: no cover
        raise ExtractionError(
            "PyMuPDF is required for PDF input. Install it with: pip install pymupdf"
        ) from exc

    try:
        with fitz.open(path) as doc:
            page_count = doc.page_count
            pages = [page.get_text("text") for page in doc]
    except Exception as exc:
        raise ExtractionError(f"Could not open PDF '{path.name}': {exc}") from exc

    text = "\n".join(pages)
    stripped = re.sub(r"\s+", "", text)
    if len(stripped) < 200:
        warnings.append(
            f"Very little text extracted from {page_count} page(s) "
            f"({len(stripped)} non-whitespace chars). The PDF is likely a scan "
            "or image-only; run OCR before analysis."
        )
    if page_count > 1:
        warnings.append(f"PDF has {page_count} pages (a one-page resume is expected).")
    return text, warnings


# ---------------------------------------------------------------------------
# DOCX
# ---------------------------------------------------------------------------
def _extract_docx(path: Path) -> Tuple[str, List[str]]:
    warnings: List[str] = []
    try:
        import docx  # python-docx
    except ImportError as exc:  # pragma: no cover
        raise ExtractionError(
            "python-docx is required for DOCX input. Install it with: pip install python-docx"
        ) from exc

    try:
        document = docx.Document(str(path))
    except Exception as exc:
        raise ExtractionError(f"Could not open DOCX '{path.name}': {exc}") from exc

    parts: List[str] = [p.text for p in document.paragraphs if p.text and p.text.strip()]
    for table in document.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text and c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    if document.tables:
        warnings.append(
            f"DOCX contains {len(document.tables)} table(s); some ATS parsers "
            "mis-read tabular layouts."
        )
    text = "\n".join(parts)
    if len(re.sub(r"\s+", "", text)) < 100:
        warnings.append("Very little text extracted from the DOCX file.")
    return text, warnings


# ---------------------------------------------------------------------------
# LaTeX -> readable text
# ---------------------------------------------------------------------------
_TEX_DROP_ENVS = re.compile(
    r"\\begin\{(?:comment|verbatim|lstlisting|minted)\}.*?\\end\{(?:comment|verbatim|lstlisting|minted)\}",
    re.DOTALL,
)
_TEX_COMMENT = re.compile(r"(?<!\\)%.*?$", re.MULTILINE)
_TEX_HEADER = re.compile(r"\\documentclass(?:\[[^\]]*\])?\{[^}]*\}|\\usepackage(?:\[[^\]]*\])?\{[^}]*\}")
_TEX_NEWCMD = re.compile(r"\\newcommand\s*\{?\\[A-Za-z@]+\}?\s*(?:\[\d+\])?\s*\{.*?\}", re.DOTALL)
_TEX_LAYOUT = re.compile(
    r"\\(?:geometry|setlength|setstretch|pagestyle|titleformat|titlespacing|"
    r"setlist|renewcommand|definecolor|hypersetup|fontsize|vspace|hspace|"
    r"small|footnotesize|scriptsize|tiny|normalsize|large|Large|LARGE|huge|Huge|"
    r"bfseries|itshape|em|raggedright|centering|noindent|clearpage|newpage|par)\b"
)
_TEX_SECTION = re.compile(r"\\(?:section|subsection|subsubsection)\*?\{([^}]*)\}")
_TEX_TEXTCMD = re.compile(r"\\(?:textbf|textit|texttt|emph|underline|textsc|textrm|textsf)\{([^{}]*)\}")
_TEX_HREF = re.compile(r"\\href\{([^}]*)\}\{([^{}]*)\}")
_TEX_URL = re.compile(r"\\url\{([^}]*)\}")
_TEX_ITEM = re.compile(r"\\item\b")
_TEX_MATH = re.compile(r"\$[^$]*\$")
_TEX_SIZECMD = re.compile(r"\\(?:fontsize|baselineskip)\s*\{[^}]*\}\s*\{[^}]*\}")

# Custom resume macros (Jake's-Resume style, which this template family uses).
# These must be mapped to real \item / itemize markup BEFORE the generic
# command-unwrapping pass, otherwise bullets vanish from the extracted text and
# every bullet-based check silently reports "no bullets".
_TEX_RESUME_MACROS = (
    (re.compile(r"\\resumeItem\s*\{"), r"\\item "),
    (re.compile(r"\\resumeSubItem\s*\{"), r"\\item "),
    (re.compile(r"\\resumeSubheading\b"), r"\\item "),
    (re.compile(r"\\resumeItemListStart\b"), r"\\begin{itemize}"),
    (re.compile(r"\\resumeItemListEnd\b"), r"\\end{itemize}"),
    (re.compile(r"\\resumeSubHeadingListStart\b"), r"\\begin{itemize}"),
    (re.compile(r"\\resumeSubHeadingListEnd\b"), r"\\end{itemize}"),
)


def tex_to_text(source: str) -> str:
    """Best-effort conversion of LaTeX source to readable plain text."""
    text = _TEX_DROP_ENVS.sub(" ", source)
    text = _TEX_COMMENT.sub("", text)
    text = _TEX_NEWCMD.sub(" ", text)
    text = _TEX_HEADER.sub(" ", text)
    text = _TEX_SIZECMD.sub(" ", text)
    text = _TEX_MATH.sub(" ", text)
    text = _TEX_HREF.sub(lambda m: f"{m.group(2)} ({m.group(1)})", text)
    text = _TEX_URL.sub(lambda m: m.group(1), text)
    # Section headings get their own line so section detection works.
    text = _TEX_SECTION.sub(lambda m: f"\n\n{m.group(1).strip()}\n", text)
    text = _TEX_TEXTCMD.sub(lambda m: m.group(1), text)
    for pattern, replacement in _TEX_RESUME_MACROS:
        text = pattern.sub(replacement, text)
    text = _TEX_LAYOUT.sub(" ", text)
    text = _TEX_ITEM.sub("\n- ", text)
    # Unwrap remaining simple commands: \foo{bar} -> bar ; \foo -> ''
    for _ in range(6):
        new = re.sub(r"\\[A-Za-z@]+\s*\{([^{}]*)\}", r"\1", text)
        if new == text:
            break
        text = new
    text = re.sub(r"\\[A-Za-z@]+\s*", " ", text)
    text = text.replace("{", " ").replace("}", " ")
    text = text.replace("~", " ").replace("\\&", "&").replace("\\%", "%").replace("\\_", "_")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    text = re.sub(r" *\n *", "\n", text)
    return text.strip()


def tex_preamble_and_body(source: str) -> Tuple[str, str]:
    """Split LaTeX source into (preamble, body)."""
    marker = re.search(r"\\begin\{document\}", source)
    if not marker:
        return "", source
    end = re.search(r"\\end\{document\}", source)
    stop = end.start() if end else len(source)
    return source[: marker.start()], source[marker.end() : stop]


def tex_sections_in_order(source: str) -> List[str]:
    return [m.group(1).strip() for m in _TEX_SECTION.finditer(source)]


def tex_stats(source: str) -> Dict[str, object]:
    """Small structural summary used by the ATS-readability checks."""
    preamble, body = tex_preamble_and_body(source)
    return {
        "documentclass": (re.search(r"\\documentclass(?:\[([^\]]*)\])?\{([^}]*)\}", source) or [None, "", ""])[0],
        "has_document_env": bool(re.search(r"\\begin\{document\}", source)),
        "preamble_len": len(preamble),
        "body_len": len(body),
        "sections": tex_sections_in_order(source),
        "uses_tabularx": "tabularx" in source,
        "uses_multicol": "multicol" in source,
        "uses_parbox": "parbox" in source,
        "has_href": "\\href" in source,
    }
