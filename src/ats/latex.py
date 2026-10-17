"""LaTeX compilation and PDF validation.

Two guarantees this module exists to provide:

1. A PDF is only reported as a success when the file was actually produced and
   its page count was actually measured.
2. When a resume overflows one page, the fix is attempted by tightening spacing
   (a bounded, documented ladder) - never by deleting content or shrinking the
   font below readability.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

# Candidate locations checked when pdflatex is not on PATH.
PDFLATEX_CANDIDATES: Sequence[str] = (
    "/usr/bin/pdflatex",
    "/usr/local/bin/pdflatex",
    "~/.TinyTeX/bin/x86_64-linux/pdflatex",
    "~/bin/pdflatex",
    r"%LOCALAPPDATA%\Programs\MiKTeX\miktex\bin\x64\pdflatex.exe",
    r"%ProgramFiles%\MiKTeX\miktex\bin\x64\pdflatex.exe",
    r"%ProgramFiles%\MiKTeX 2.9\miktex\bin\x64\pdflatex.exe",
    r"%LOCALAPPDATA%\Programs\MiKTeX\miktex\bin\pdflatex.exe",
    r"C:\texlive\2025\bin\windows\pdflatex.exe",
    r"C:\texlive\2024\bin\windows\pdflatex.exe",
    r"C:\texlive\2026\bin\windows\pdflatex.exe",
)

# Fit ladder used to pull an overflowing resume back to one page.
#
# Each rung only ever *tightens spacing and margins*. Content is never deleted,
# and the font size is reduced exactly once, at the very end, and never below a
# 10pt floor. This mirrors what the user does by hand when a resume spills over,
# and it preserves the template's visual identity (same class, same fonts, same
# heading format, same commands).
#
# Fields: stretch, itemsep, topsep, section_before, section_after, margin, font
FIT_LADDER: Sequence[Dict[str, str]] = (
    {"stretch": "1.03", "itemsep": "2pt",   "topsep": "2pt",   "before": "7pt", "after": "4pt", "margin": "1.35cm", "font": "11pt"},
    {"stretch": "1.01", "itemsep": "1.5pt", "topsep": "1.5pt", "before": "6pt", "after": "3pt", "margin": "1.25cm", "font": "11pt"},
    {"stretch": "0.99", "itemsep": "1pt",   "topsep": "1pt",   "before": "5pt", "after": "3pt", "margin": "1.15cm", "font": "11pt"},
    {"stretch": "0.97", "itemsep": "0.5pt", "topsep": "1pt",   "before": "4pt", "after": "2pt", "margin": "1.10cm", "font": "11pt"},
    {"stretch": "0.95", "itemsep": "0pt",   "topsep": "0.5pt", "before": "3pt", "after": "2pt", "margin": "1.05cm", "font": "11pt"},
    {"stretch": "0.93", "itemsep": "0pt",   "topsep": "0pt",   "before": "3pt", "after": "2pt", "margin": "1.00cm", "font": "11pt"},
    {"stretch": "0.92", "itemsep": "0pt",   "topsep": "0pt",   "before": "2pt", "after": "2pt", "margin": "0.95cm", "font": "11pt"},
    {"stretch": "0.91", "itemsep": "0pt",   "topsep": "0pt",   "before": "2pt", "after": "1pt", "margin": "0.90cm", "font": "11pt"},
    {"stretch": "0.90", "itemsep": "0pt",   "topsep": "0pt",   "before": "2pt", "after": "1pt", "margin": "0.88cm", "font": "10pt"},
    {"stretch": "0.90", "itemsep": "0pt",   "topsep": "0pt",   "before": "1pt", "after": "1pt", "margin": "0.85cm", "font": "10pt"},
)

# The font size in the user's template; the ladder may reduce it once, no further.
BASE_FONT_PT = "11pt"
MIN_FONT_PT = "10pt"


@dataclass
class CompileResult:
    success: bool = False
    pdf_path: Optional[Path] = None
    tex_path: Optional[Path] = None
    page_count: Optional[int] = None
    page_size_mm: Optional[Tuple[float, float]] = None
    fit_level: int = 0
    log_path: Optional[Path] = None
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    overfull_hboxes: int = 0
    underfull_hboxes: int = 0
    missing_characters: List[str] = field(default_factory=list)
    attempts: int = 0
    notes: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, object]:
        return {
            "success": self.success,
            "pdf_path": str(self.pdf_path) if self.pdf_path else None,
            "tex_path": str(self.tex_path) if self.tex_path else None,
            "page_count": self.page_count,
            "page_size_mm": list(self.page_size_mm) if self.page_size_mm else None,
            "fit_level": self.fit_level,
            "attempts": self.attempts,
            "overfull_hboxes": self.overfull_hboxes,
            "underfull_hboxes": self.underfull_hboxes,
            "missing_characters": self.missing_characters,
            "errors": self.errors,
            "warnings": self.warnings,
            "notes": self.notes,
        }


def find_pdflatex(configured: str = "pdflatex") -> Optional[str]:
    """Locate pdflatex: explicit config, environment, PATH, then known install dirs."""
    env_override = os.environ.get("PDFLATEX_PATH") or os.environ.get("PDFLATEX")
    if env_override:
        candidate = Path(os.path.expanduser(os.path.expandvars(env_override)))
        if candidate.exists():
            return str(candidate)

    if configured and configured not in ("pdflatex",):
        candidate = Path(os.path.expanduser(os.path.expandvars(configured)))
        if candidate.exists():
            return str(candidate)

    found = shutil.which(configured) or shutil.which("pdflatex")
    if found:
        return found

    for template in PDFLATEX_CANDIDATES:
        candidate = Path(os.path.expanduser(os.path.expandvars(template)))
        if candidate.exists():
            return str(candidate)
    return None


def pdf_page_info(pdf_path: Path) -> Tuple[Optional[int], Optional[Tuple[float, float]]]:
    """Return ``(page_count, (width_mm, height_mm))``; ``(None, None)`` on failure."""
    try:
        from .pdfcompat import pymupdf

        fitz = pymupdf()

        with fitz.open(pdf_path) as pdf:
            pages = pdf.page_count
            if pages == 0:
                return 0, None
            rect = pdf[0].rect
            return pages, (rect.width * 25.4 / 72.0, rect.height * 25.4 / 72.0)
    except Exception:  # noqa: BLE001
        return None, None


def apply_fit_level(source: str, level: int) -> str:
    """Rewrite the spacing, margin and font knobs in ``source`` for a ladder rung."""
    level = max(0, min(level, len(FIT_LADDER) - 1))
    rung = FIT_LADDER[level]
    stretch, itemsep, topsep = rung["stretch"], rung["itemsep"], rung["topsep"]
    before, after, margin, font = rung["before"], rung["after"], rung["margin"], rung["font"]
    out = source

    # \setstretch{...}
    if "\\setstretch" in out:
        out = re.sub(r"\\setstretch\{[^}]*\}", rf"\\setstretch{{{stretch}}}", out, count=1)
    else:
        out = out.replace(r"\begin{document}", rf"\setstretch{{{stretch}}}" + "\n" + r"\begin{document}", 1)

    # \usepackage[margin=...]{geometry}
    def _geo(match: "re.Match[str]") -> str:
        body = re.sub(r"margin\s*=\s*[^,\]]+", f"margin={margin}", match.group(1))
        return r"\usepackage[" + body + r"]{geometry}"

    out, n = re.subn(r"\\usepackage\[([^\]]*)\]\{geometry\}", _geo, out, count=1)
    if n == 0 and margin != "1.35cm":
        out = re.sub(
            r"(\\documentclass(?:\[[^\]]*\])?\{[^}]*\})",
            r"\1" + "\n" + rf"\usepackage[margin={margin}]{{geometry}}",
            out,
            count=1,
        )

    # \setlist[itemize]{...}
    def _setlist(match: "re.Match[str]") -> str:
        body = match.group(1)
        for key, value in (("itemsep", itemsep), ("topsep", topsep), ("partopsep", "0pt")):
            if f"{key}=" in body:
                body = re.sub(rf"{key}=[^,\]]*", f"{key}={value}", body)
        return r"\setlist[itemize]{" + body + "}"

    out, n = re.subn(r"\\setlist\[itemize\]\{([^}]*)\}", _setlist, out, count=1)
    if n == 0:
        out = out.replace(
            r"\begin{document}",
            rf"\setlist[itemize]{{leftmargin=0.18in, topsep={topsep}, partopsep=0pt, itemsep={itemsep}, parsep=0pt}}"
            + "\n" + r"\begin{document}",
            1,
        )

    # \titlespacing{\section}{left}{before}{after}
    out = re.sub(
        r"\\titlespacing\{\\section\}\{[^}]*\}\{[^}]*\}\{[^}]*\}",
        rf"\\titlespacing{{\\section}}{{0pt}}{{{before}}}{{{after}}}",
        out,
        count=1,
    )

    # Font size: only ever reduced, never raised, and never below the floor.
    if font != BASE_FONT_PT and MIN_FONT_PT <= font < BASE_FONT_PT:
        out = re.sub(
            r"\\documentclass\[([^\]]*)\]\{([^}]*)\}",
            lambda m: "\\documentclass[" + _set_font(m.group(1), font) + "]{" + m.group(2) + "}",
            out,
            count=1,
        )
    return out


def _set_font(options: str, font: str) -> str:
    parts = [p.strip() for p in options.split(",") if p.strip()]
    parts = [p for p in parts if not re.fullmatch(r"\d+pt", p)]
    parts.append(font)
    return ",".join(parts)


def _parse_log(log_text: str) -> Dict[str, object]:
    errors: List[str] = []
    warnings: List[str] = []
    for match in re.finditer(r"^! (.+)$", log_text, re.MULTILINE):
        message = match.group(1).strip()
        if message and message not in errors:
            errors.append(message)
    for match in re.finditer(r"LaTeX Warning: (.+)$", log_text, re.MULTILINE):
        message = match.group(1).strip()
        if message and message not in warnings and len(warnings) < 25:
            warnings.append(message)
    missing = sorted({
        m.group(1)
        for m in re.finditer(r"Missing character: There is no (.+?) in font", log_text)
    })
    overfull = len(re.findall(r"Overfull \\hbox", log_text))
    underfull = len(re.findall(r"Underfull \\hbox", log_text))
    return {
        "errors": errors,
        "warnings": warnings,
        "missing_characters": missing,
        "overfull_hboxes": overfull,
        "underfull_hboxes": underfull,
    }


def run_pdflatex(
    tex_path: Path,
    pdflatex: str,
    timeout_s: int = 180,
    workdir: Optional[Path] = None,
) -> subprocess.CompletedProcess:
    workdir = workdir or tex_path.parent
    command = [
        pdflatex,
        "-interaction=nonstopmode",
        "-file-line-error",
        "-halt-on-error",
        f"-output-directory={workdir}",
        tex_path.name,
    ]
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        command,
        cwd=str(workdir),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout_s,
    )


def compile_tex(
    tex_path: Path,
    pdflatex: Optional[str] = None,
    timeout_s: int = 180,
    runs: int = 2,
) -> CompileResult:
    """Compile ``tex_path`` twice (for hyperref) and measure the output PDF."""
    tex_path = Path(tex_path).resolve()
    result = CompileResult(tex_path=tex_path)
    # `configured` is often the literal string "pdflatex", which is truthy but
    # not a path - always go through the resolver, which checks PATH and then
    # the standard MiKTeX/TeX Live install locations.
    binary = find_pdflatex(pdflatex or "pdflatex")
    if not binary:
        result.errors.append(
            "pdflatex was not found. Install MiKTeX or TeX Live, or set latex.pdflatex "
            "in config/settings.yaml. See SETUP_WINDOWS.md."
        )
        return result

    workdir = tex_path.parent
    log_text = ""
    for _ in range(max(1, runs)):
        try:
            completed = run_pdflatex(tex_path, binary, timeout_s=timeout_s, workdir=workdir)
        except subprocess.TimeoutExpired:
            result.errors.append(f"pdflatex timed out after {timeout_s}s.")
            return result
        except OSError as exc:
            result.errors.append(f"Could not run pdflatex: {exc}")
            return result
        log_text = (completed.stdout or "") + "\n" + (completed.stderr or "")
        pdf_file = workdir / (tex_path.stem + ".pdf")
        if completed.returncode != 0 and not pdf_file.exists():
            break

    log_path = workdir / (tex_path.stem + ".log")
    if log_path.exists():
        try:
            log_text = log_path.read_text(encoding="utf-8", errors="replace") + "\n" + log_text
        except OSError:
            pass
        result.log_path = log_path

    parsed = _parse_log(log_text)
    result.errors.extend(parsed["errors"])       # type: ignore[arg-type]
    result.warnings.extend(parsed["warnings"])   # type: ignore[arg-type]
    result.missing_characters = parsed["missing_characters"]  # type: ignore[assignment]
    result.overfull_hboxes = int(parsed["overfull_hboxes"])
    result.underfull_hboxes = int(parsed["underfull_hboxes"])

    pdf_path = workdir / (tex_path.stem + ".pdf")
    if pdf_path.exists():
        result.pdf_path = pdf_path
        pages, size = pdf_page_info(pdf_path)
        result.page_count = pages
        result.page_size_mm = size
        result.success = pages is not None and pages >= 1
    else:
        result.errors.append("No PDF was produced by the LaTeX run.")

    if result.missing_characters:
        result.warnings.append(
            "Missing glyphs for: " + ", ".join(result.missing_characters[:10])
        )
    if result.overfull_hboxes > 3:
        result.warnings.append(
            f"{result.overfull_hboxes} overfull horizontal boxes (text may spill past the margin)."
        )
    return result


def pdf_last_page_chars(pdf_path: Path) -> int:
    """Non-space characters on the final page: a proxy for how much overflows."""
    try:
        from .pdfcompat import pymupdf

        fitz = pymupdf()
        with fitz.open(pdf_path) as pdf:
            if pdf.page_count == 0:
                return 0
            text = pdf[pdf.page_count - 1].get_text("text")
            return len(re.sub(r"\s+", "", text))
    except Exception:  # noqa: BLE001
        return 0


def compile_to_one_page(
    tex_source: str,
    out_dir: Path,
    stem: str,
    pdflatex: Optional[str] = None,
    timeout_s: int = 180,
    target_pages: int = 1,
    max_attempts: int = len(FIT_LADDER),
) -> Tuple[CompileResult, str]:
    """Compile, tightening spacing/margins until the target page count is met.

    Returns the final result and the LaTeX source that produced it.  Content is
    never removed to satisfy the page limit; the font is reduced at most once,
    to a 10pt floor.
    """
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    binary = find_pdflatex(pdflatex or "pdflatex")
    best: Optional[CompileResult] = None
    best_source = tex_source
    best_key: Tuple[int, int] = (99, 10**9)

    for level in range(max_attempts):
        source = apply_fit_level(tex_source, level)
        tex_path = out_dir / f"{stem}.tex"
        tex_path.write_text(source, encoding="utf-8")
        result = compile_tex(tex_path, pdflatex=binary, timeout_s=timeout_s)
        result.fit_level = level
        result.attempts = level + 1

        if not result.success:
            # A LaTeX error is not fixable by spacing; stop and report it.
            return result, source

        pages = result.page_count or 99
        overflow = pdf_last_page_chars(result.pdf_path) if result.pdf_path else 10**9
        key = (pages, overflow)
        if key < best_key:
            best_key, best, best_source = key, result, source
        if pages <= target_pages:
            if level > 0:
                rung = FIT_LADDER[level]
                result.notes.append(
                    f"Fitted to {target_pages} page by tightening layout "
                    f"(margin {rung['margin']}, line spacing {rung['stretch']}, "
                    f"font {rung['font']}). No content was removed."
                )
            return result, source

    if best is not None:
        final = best
        final.notes.append(
            f"Could not reach {target_pages} page(s) within {max_attempts} layout attempts; "
            f"best was {final.page_count} page(s) with the tightest readable layout "
            f"(margin {FIT_LADDER[final.fit_level]['margin']}, "
            f"spacing {FIT_LADDER[final.fit_level]['stretch']}, "
            f"font {FIT_LADDER[final.fit_level]['font']}). "
            "The engine will not delete content or shrink the font further; "
            "trim wording deliberately - the action list in the report says what to cut."
        )
        return final, best_source
    result = CompileResult(tex_path=out_dir / f"{stem}.tex")
    result.errors.append("Compilation never produced a PDF.")
    return result, tex_source
