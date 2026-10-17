"""Resume parsing: sections, skills-by-surface, projects, bullets, facts.

Works on text produced from LaTeX, PDF or DOCX.  The crucial output is the
``surfaces`` map: *where* a skill was seen.  A skill that appears only in the
Technical Skills list is treated differently from one that is demonstrated in a
project bullet, which is exactly the distinction most ATS tools blur.
"""

from __future__ import annotations

import re
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

from .config import Profile
from .models import ResumeDoc
from .skills import SkillMatcher, dedupe_preserve_order

# Canonical section -> recognisable headings
DEFAULT_SECTION_ALIASES: Dict[str, List[str]] = {
    "objective": [
        "career objective", "objective", "professional summary", "summary",
        "profile", "about me", "career summary", "professional profile",
    ],
    "education": [
        "education", "academics", "academic details", "educational qualifications",
        "education details", "academic background", "qualifications",
    ],
    "skills": [
        "technical skills", "skills", "core competencies", "technologies",
        "technical proficiencies", "technical skill set", "key skills",
        "areas of expertise", "technical expertise",
    ],
    "projects": [
        "projects", "academic projects", "personal projects", "key projects",
        "project experience", "technical projects", "notable projects",
    ],
    "experience": [
        "internship", "internship experience", "internships", "work experience",
        "experience", "professional experience", "employment", "employment history",
        "professional experience", "trainings", "training",
    ],
    "certifications": [
        "certifications", "certification", "courses", "licenses",
        "certifications and courses", "certificates", "professional certifications",
    ],
    "events": [
        "technical events", "events", "hackathons", "achievements",
        "extracurricular activities", "activities", "accomplishments",
        "technical events and achievements", "co-curricular activities",
    ],
    "volunteer": [
        "volunteer experience", "volunteering", "community service", "social work",
        "volunteer work", "volunteer activities",
    ],
    "languages": [
        "languages", "language proficiency", "languages known",
        "spoken languages", "languages spoken",
    ],
}

BULLET_RE = re.compile(r"^\s*(?:[-•*·▪◦‣●○–—]|\d+[.)])\s+(.*)$")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3}[\s-]?\d{3,4}\b")
URL_RE = re.compile(r"https?://[^\s,;)]+|(?:www\.)[^\s,;)]+")
LINKEDIN_RE = re.compile(r"linkedin\.com/[^\s,;)]+", re.IGNORECASE)
YEAR_RE = re.compile(r"\b(20\d{2}|19\d{2})\b")
CGPA_RE = re.compile(r"\b(?:cgpa|gpa)\s*[:\-]?\s*(\d(?:\.\d{1,2})?)\s*(?:/\s*10)?", re.IGNORECASE)
DEGREE_RE = re.compile(
    r"\b(b\.?tech|b\.?e\b|bachelor[a-z]*|b\.?sc|m\.?tech|master[a-z]*|m\.?c\.?a|"
    r"b\.?c\.?a|b\.?com|diploma)\b",
    re.IGNORECASE,
)
MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9, "oct": 10,
    "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
DATE_RANGE_RE = re.compile(
    r"((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4})"
    r"\s*(?:--|–|—|-|to)\s*"
    r"((?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4})",
    re.IGNORECASE,
)
PROJECT_TITLE_RE = re.compile(
    r"^(?P<title>[A-Z][^|\n]{2,80}?)\s*(?:--|—|–|\|)\s*(?P<sub>.{3,120})$"
)


def _build_alias_index(profile: Profile) -> Dict[str, str]:
    index: Dict[str, str] = {}
    for canonical, aliases in DEFAULT_SECTION_ALIASES.items():
        for alias in aliases:
            index[alias.lower()] = canonical
    for canonical, aliases in (profile.section_aliases or {}).items():
        index[canonical.lower()] = canonical
        for alias in aliases:
            index[alias.lower()] = canonical
    return index


def _normalise_heading(line: str) -> str:
    text = line.strip().strip("*_#").strip()
    text = re.sub(r"[:\-–—]+$", "", text).strip()
    text = re.sub(r"\s+", " ", text)
    return text.lower()


def split_sections(text: str, profile: Profile) -> Tuple[List[str], Dict[str, str]]:
    """Return ``(ordered_section_keys, key -> body)``."""
    index = _build_alias_index(profile)
    lines = text.split("\n")
    order: List[str] = []
    bodies: Dict[str, List[str]] = {}
    current: Optional[str] = None
    preamble: List[str] = []

    for line in lines:
        stripped = line.strip()
        if not stripped:
            if current:
                bodies.setdefault(current, []).append("")
            continue
        heading_key = _normalise_heading(stripped)
        # A heading is short and matches an alias exactly.
        if len(heading_key) <= 45 and heading_key in index and len(stripped) <= 55:
            current = index[heading_key]
            if current not in order:
                order.append(current)
            bodies.setdefault(current, [])
            continue
        if current is None:
            preamble.append(stripped)
        else:
            bodies.setdefault(current, []).append(line)

    out: Dict[str, str] = {}
    for key, body_lines in bodies.items():
        out[key] = "\n".join(body_lines).strip()
    if preamble:
        out.setdefault("__preamble__", "\n".join(preamble).strip())
    return order, out


def _extract_bullets(block: str) -> List[str]:
    bullets: List[str] = []
    for line in block.split("\n"):
        m = BULLET_RE.match(line)
        if m:
            text = m.group(1).strip()
            if len(text) > 8:
                bullets.append(text)
    return bullets


def _extract_projects(block: str) -> List[Dict[str, object]]:
    """Split the Projects section into per-project blocks."""
    lines = block.split("\n")
    projects: List[Dict[str, object]] = []
    current: Optional[Dict[str, object]] = None

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        if BULLET_RE.match(line):
            if current is None:
                current = {"title": "Untitled project", "subtitle": "", "bullets": []}
                projects.append(current)
            current["bullets"].append(BULLET_RE.match(line).group(1).strip())  # type: ignore[union-attr]
            continue
        m = PROJECT_TITLE_RE.match(stripped)
        if m and not stripped[0].islower():
            current = {
                "title": m.group("title").strip(),
                "subtitle": m.group("sub").strip(),
                "bullets": [],
            }
            projects.append(current)
            continue
        if current is None:
            # Title on its own line, tech stack likely next.
            if 2 <= len(stripped.split()) <= 12 and len(stripped) <= 90:
                current = {"title": stripped, "subtitle": "", "bullets": []}
                projects.append(current)
            continue
        if not current["subtitle"] and len(stripped) <= 220 and not current["bullets"]:
            current["subtitle"] = stripped
        elif not current["bullets"]:
            current["subtitle"] = f"{current['subtitle']} {stripped}".strip()
        else:
            current["bullets"].append(stripped)  # continue a wrapped bullet
    return projects


def _experience_years(text: str) -> float:
    """Sum explicit month-range durations found anywhere in the resume."""
    months = 0
    for m in DATE_RANGE_RE.finditer(text):
        start, end = _parse_month_year(m.group(1)), _parse_month_year(m.group(2))
        if not start or not end:
            continue
        delta = (end[0] - start[0]) * 12 + (end[1] - start[1])
        if 0 < delta <= 60:
            months += delta
    return round(months / 12.0, 2)


def _parse_month_year(value: str) -> Optional[Tuple[int, int]]:
    m = re.match(r"(?:(\d{1,2})\s+)?([A-Za-z]{3,9})\.?\s+(\d{4})", value.strip())
    if not m:
        return None
    month_name = m.group(2).lower()
    month = MONTHS.get(month_name[:3], MONTHS.get(month_name))
    if not month:
        return None
    return int(m.group(3)), month


def parse_resume(text: str, matcher: SkillMatcher, profile: Profile,
                 source_path: str = "", source_kind: str = "") -> ResumeDoc:
    doc = ResumeDoc(source_path=source_path, source_kind=source_kind, text=text)
    order, bodies = split_sections(text, profile)
    doc.sections = order
    doc.section_bodies = bodies

    # --- contact -------------------------------------------------------
    doc.emails = dedupe_preserve_order(EMAIL_RE.findall(text))
    phones = [p for p in PHONE_RE.findall(text) if len(re.sub(r"\D", "", p)) >= 10]
    doc.phones = dedupe_preserve_order(phones)[:3]
    urls = URL_RE.findall(text) + [f"https://{u}" for u in LINKEDIN_RE.findall(text)]
    doc.urls = dedupe_preserve_order(u.rstrip(".,") for u in urls)

    # --- skills, by the surface they appear on -------------------------
    by_surface: Dict[str, List[str]] = {}
    surface_map = {
        "skills": "skills",
        "projects": "project",
        "experience": "experience",
        "objective": "summary",
        "certifications": "certification",
        "events": "event",
    }
    for key, body in bodies.items():
        if not body:
            continue
        surface = surface_map.get(key, key)
        found = matcher.find_canonical(body)
        if found:
            by_surface[surface] = dedupe_preserve_order(
                list(by_surface.get(surface, [])) + found
            )

    # Categorised skills list (e.g. "Languages: Java, JavaScript")
    skills_section = bodies.get("skills", "")
    for line in skills_section.split("\n"):
        cleaned = BULLET_RE.sub(r"\1", line).strip()
        if not cleaned:
            continue
        m = re.match(r"^([A-Za-z][A-Za-z0-9 &/+\-]{2,40}?)\s*[:\-]\s*(.+)$", cleaned)
        if not m:
            continue
        category = m.group(1).strip()
        items = [i.strip(" .;") for i in re.split(r"[,;|]", m.group(2)) if i.strip(" .;")]
        if items:
            doc.skills_by_category.setdefault(category, [])
            doc.skills_by_category[category] = dedupe_preserve_order(
                doc.skills_by_category[category] + items
            )

    doc.all_skills = dedupe_preserve_order(
        s for skills in by_surface.values() for s in skills
    )
    # Stash surfaces on the doc for the scorer.
    doc.project_blocks = _extract_projects(bodies.get("projects", ""))
    doc.bullets = []
    for key in ("objective", "projects", "experience", "events", "certifications", "volunteer"):
        doc.bullets.extend(_extract_bullets(bodies.get(key, "")))
    doc.bullets.extend(
        b for p in doc.project_blocks for b in p.get("bullets", [])  # type: ignore[union-attr]
    )
    doc.bullets = dedupe_preserve_order(doc.bullets)

    # --- facts ---------------------------------------------------------
    doc.years_mentioned = sorted({int(y) for y in YEAR_RE.findall(text)})
    cgpa = CGPA_RE.search(text)
    if cgpa:
        try:
            doc.cgpa = float(cgpa.group(1))
        except ValueError:
            doc.cgpa = None
    degree = DEGREE_RE.search(text)
    doc.degree = degree.group(0) if degree else ""
    doc.grad_year = _infer_grad_year(text, doc.years_mentioned)
    doc.experience_years = _experience_years(text)

    if not doc.sections:
        doc.extraction_warnings.append(
            "No recognisable resume sections were found. The text may be badly "
            "extracted, or it may use unusual headings. Check the raw text dump."
        )
    if not doc.emails:
        doc.extraction_warnings.append("No email address detected in the resume.")
    if not doc.phones:
        doc.extraction_warnings.append("No phone number detected in the resume.")
    if "skills" not in bodies:
        doc.extraction_warnings.append(
            "No Technical Skills section detected; skill surfaces may be incomplete."
        )
    doc.surfaces = by_surface  # type: ignore[attr-defined]
    return doc


def _infer_grad_year(text: str, years: Sequence[int]) -> Optional[int]:
    for m in re.finditer(r"(20\d{2})\s*\(?\s*(?:expected|expected\)|pursuing)", text, re.I):
        return int(m.group(1))
    m = re.search(r"expected\D{0,20}(20\d{2})", text, re.I)
    if m:
        return int(m.group(1))
    m = re.search(r"class of\s*(20\d{2})", text, re.I)
    if m:
        return int(m.group(1))
    future = [y for y in years if y >= 2026]
    return max(future) if future else None


def get_surfaces(doc: ResumeDoc) -> Dict[str, List[str]]:
    """Safe accessor for the surface map stashed by :func:`parse_resume`."""
    return getattr(doc, "surfaces", {}) or {}
