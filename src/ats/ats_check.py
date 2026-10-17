"""ATS-readability checks.

These are deterministic document-quality checks (the kind a real parser cares
about), not opinions about design taste.  Each finding carries a severity and a
short, actionable message.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from .config import Profile
from .models import AtsIssue, ResumeDoc

SEVERITY_PENALTY = {"high": 12.0, "medium": 6.0, "low": 2.0, "info": 0.0}

# Expected relative order of sections on a resume.
EXPECTED_ORDER = [
    "objective", "education", "skills", "projects",
    "experience", "certifications", "events", "volunteer", "languages",
]

STANDARD_SECTIONS = set(EXPECTED_ORDER)

DATE_PATTERNS = {
    "month_year": re.compile(r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\b", re.I),
    "numeric": re.compile(r"\b\d{1,2}/\d{4}\b"),
    "year_range": re.compile(r"\b(?:19|20)\d{2}\s*(?:--|–|—|-|to)\s*(?:19|20)\d{2}\b"),
    "year_only": re.compile(r"\b(?:19|20)\d{2}\b"),
}


@dataclass
class AtsResult:
    score: float = 100.0
    issues: List[AtsIssue] = field(default_factory=list)
    details: Dict[str, Any] = field(default_factory=dict)

    def add(self, code: str, label: str, severity: str, message: str, location: str = "") -> None:
        self.issues.append(
            AtsIssue(code=code, label=label, severity=severity, message=message, location=location)
        )

    def finalise(self) -> "AtsResult":
        penalty = sum(SEVERITY_PENALTY.get(i.severity, 0.0) for i in self.issues)
        self.score = max(0.0, 100.0 - penalty)
        counts: Dict[str, int] = {}
        for issue in self.issues:
            counts[issue.severity] = counts.get(issue.severity, 0) + 1
        self.details["issue_counts"] = counts
        self.details["penalty_points"] = round(penalty, 1)
        return self


def check_ats(
    doc: ResumeDoc,
    profile: Profile,
    pdf_path: Optional[Path] = None,
    tex_source: Optional[str] = None,
    expected_page_count: int = 1,
) -> AtsResult:
    """Run every readability check and return a scored result."""
    result = AtsResult()

    _check_extraction(result, doc)
    _check_sections(result, doc, profile)
    _check_contact(result, doc)
    _check_skills_section(result, doc)
    _check_bullets(result, doc)
    _check_dates(result, doc)
    _check_length(result, doc)
    if pdf_path is not None:
        _check_pdf(result, Path(pdf_path), expected_page_count)
    if tex_source is not None:
        _check_tex(result, tex_source)
    return result.finalise()


# ---------------------------------------------------------------------------
def _check_extraction(result: AtsResult, doc: ResumeDoc) -> None:
    text = doc.text or ""
    stripped = re.sub(r"\s+", "", text)
    result.details["char_count"] = len(stripped)
    if len(stripped) < 400:
        result.add(
            "extract_tiny", "Extracted text too short", "high",
            f"Only {len(stripped)} non-whitespace characters were extracted. A real ATS "
            "would see almost nothing. If this came from a PDF, it is likely an image or "
            "a font without a usable text layer - re-export or run OCR.",
        )
    for warning in doc.extraction_warnings:
        if "garbled" in warning.lower():
            result.add(
                "extract_garble", "Garbled characters in extracted text", "high",
                warning + " Re-export the PDF from the source document.",
            )
        elif "Very little text" in warning:
            result.add("extract_sparse", "Sparse text layer", "high", warning)
        elif "table" in warning.lower():
            result.add(
                "docx_tables", "Tabular layout detected", "medium",
                warning + " Prefer simple top-to-bottom sections.",
            )


def _check_sections(result: AtsResult, doc: ResumeDoc, profile: Profile) -> None:
    found = [s for s in doc.sections if s in STANDARD_SECTIONS]
    result.details["sections_found"] = found

    missing = sorted(STANDARD_SECTIONS - set(found))
    if missing:
        result.add(
            "sections_missing", "Expected sections not detected", "medium",
            "These section headings were not found: " + ", ".join(sorted(missing)) + ". "
            "If a section legitimately has no entries, keep its heading so parsers see a "
            "consistent structure.",
        )

    positions = {s: i for i, s in enumerate(doc.sections) if s in STANDARD_SECTIONS}
    ordered = [s for s in doc.sections if s in STANDARD_SECTIONS]
    expected_present = [s for s in EXPECTED_ORDER if s in positions]
    if ordered and ordered != expected_present:
        result.add(
            "sections_order", "Section order differs from the template order", "low",
            "Detected order: " + " -> ".join(ordered) + ". Expected: "
            + " -> ".join(expected_present) + ".",
        )
    if profile.section_order:
        configured = [s for s in profile.section_order if s in set(found)]
        if configured and configured != [s for s in ordered if s in set(configured)]:
            result.add(
                "sections_order_config", "Section order differs from configured order", "low",
                "The configured order is: " + " -> ".join(profile.section_order) + ".",
            )


def _check_contact(result: AtsResult, doc: ResumeDoc) -> None:
    if not doc.emails:
        result.add(
            "contact_email", "No email address found", "high",
            "An ATS cannot create a candidate record without an email address. "
            "Put it in plain text near the top, not inside an image.",
        )
    if not doc.phones:
        result.add(
            "contact_phone", "No phone number found", "medium",
            "No phone number in a recognisable format was detected.",
        )
    if not doc.urls:
        result.add(
            "contact_links", "No profile links found", "low",
            "No LinkedIn/GitHub/portfolio URL was detected in plain-text form.",
        )


def _check_skills_section(result: AtsResult, doc: ResumeDoc) -> None:
    if "skills" not in doc.sections:
        result.add(
            "skills_section", "No Technical Skills section", "high",
            "The Technical Skills section is the primary place keyword parsers look. "
            "Its heading was not detected.",
        )
    elif not doc.all_skills:
        result.add(
            "skills_empty", "Skills section yielded no known technologies", "medium",
            "The section exists but no recognised technology was found in it.",
        )


def _check_bullets(result: AtsResult, doc: ResumeDoc) -> None:
    count = len(doc.bullets)
    result.details["bullet_count"] = count
    if count == 0:
        result.add(
            "bullets_none", "No bullet points detected", "high",
            "No bullet characters were found. Bullets are how parsers segment achievements.",
        )
    elif count < 5:
        result.add(
            "bullets_few", "Very few bullet points", "low",
            f"Only {count} bullets were detected; a project-led resume usually has more.",
        )


def _check_dates(result: AtsResult, doc: ResumeDoc) -> None:
    styles = {name: len(pattern.findall(doc.text)) for name, pattern in DATE_PATTERNS.items()}
    result.details["date_styles"] = styles
    used = [name for name, hits in styles.items() if hits and name != "year_only"]
    if len(used) > 1:
        result.add(
            "date_inconsistent", "Mixed date formats", "low",
            "More than one date style was detected (" + ", ".join(sorted(used)) + "). "
            "Prefer one consistent format such as 'Sep 2025 -- Oct 2025'.",
        )
    if not any(styles.values()):
        result.add(
            "dates_none", "No dates detected", "medium",
            "No dates were found. Parsers use dates to build a timeline.",
        )


def _check_length(result: AtsResult, doc: ResumeDoc) -> None:
    words = len(re.findall(r"\b\w+\b", doc.text or ""))
    result.details["word_count"] = words
    if words > 1200:
        result.add(
            "length_long", "Resume text is long for one page", "medium",
            f"{words} words detected. A one-page A4 resume is typically 450-750 words.",
        )


def _check_pdf(result: AtsResult, pdf_path: Path, expected_page_count: int) -> None:
    try:
        from .pdfcompat import pymupdf

        fitz = pymupdf()

        with fitz.open(pdf_path) as pdf:
            pages = pdf.page_count
            size = pdf[0].rect
            width_mm = size.width * 25.4 / 72.0
            height_mm = size.height * 25.4 / 72.0
            result.details["pdf_pages"] = pages
            result.details["pdf_size_mm"] = [round(width_mm, 1), round(height_mm, 1)]
            if pages != expected_page_count:
                result.add(
                    "pdf_page_count", "PDF page count is not the target", "high",
                    f"The generated PDF has {pages} page(s); {expected_page_count} was required.",
                    location=str(pdf_path),
                )
            if abs(width_mm - 210.0) > 3 or abs(height_mm - 297.0) > 3:
                result.add(
                    "pdf_page_size", "PDF is not A4", "medium",
                    f"Page measures {width_mm:.0f}x{height_mm:.0f} mm; A4 is 210x297 mm.",
                    location=str(pdf_path),
                )
    except Exception as exc:  # noqa: BLE001 - report, never crash the analysis
        result.add(
            "pdf_unreadable", "Could not inspect the generated PDF", "medium",
            f"{type(exc).__name__}: {exc}",
            location=str(pdf_path),
        )


def _check_tex(result: AtsResult, tex_source: str) -> None:
    for command, label, message in (
        ("multicol", "Multi-column layout", "Multi-column LaTeX layouts are commonly read out of order."),
        ("parbox", "Parbox layout", "Parbox-based layouts can scramble reading order for parsers."),
    ):
        if command in tex_source:
            result.add(
                f"tex_{command}", label, "low", message,
            )
    if re.search(r"\\includegraphics", tex_source):
        result.add(
            "tex_images", "Images embedded in the resume", "medium",
            "Embedded images (for example a photo or logo) are invisible to text parsers.",
        )
    result.details["tex_sections"] = re.findall(
        r"\\section\*?\{([^}]*)\}", tex_source
    )
