"""Job-description parsing.

The single most important job here is to avoid the classic ATS-tool failure of
treating every mentioned technology as mandatory.  Classification rules are
explicit and are reported back to the user with the JD line that justified the
decision (``jd_context``).

Documented classification order (first match wins)
--------------------------------------------------
1. An inline marker on the line, e.g. "must have", "required"      -> required
2. An inline marker, e.g. "nice to have", "is a plus", "familiarity" -> preferred
3. The line sits under a requirements-like heading                 -> required
4. The line sits under a preferred-like heading                    -> preferred
5. No section context at all: the skill is required only if it appears in the
   opening "we are looking for ..." statement or the job title; otherwise it is
   treated as preferred (never as mandatory).
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

from .config import SkillTaxonomy
from .models import JobSpec
from .skills import SkillMatcher, dedupe_preserve_order

# --------------------------------------------------------------------------
# Heading vocabularies
# --------------------------------------------------------------------------
REQUIRED_HEADINGS = (
    "requirements", "requirement", "required qualifications", "minimum qualifications",
    "basic qualifications", "must have", "must-have", "qualifications", "essential",
    "what you'll need", "what you will need", "what we're looking for",
    "what we are looking for", "who you are", "skills required", "key skills",
    "mandatory skills", "technical requirements", "eligibility", "criteria",
)

PREFERRED_HEADINGS = (
    "preferred qualifications", "preferred", "nice to have", "nice-to-have",
    "good to have", "bonus", "bonus points", "added advantage", "desired",
    "desirable", "plus points", "additional skills", "advantageous",
    "good to have skills", "secondary skills",
)

OPTIONAL_HEADINGS = (
    "exposure", "familiarity", "optional", "you may have", "good to know",
)

RESPONSIBILITY_HEADINGS = (
    "responsibilities", "key responsibilities", "what you'll do", "what you will do",
    "role", "the role", "job description", "duties", "your responsibilities",
    "day to day", "day-to-day", "about the role", "job responsibilities",
)

REQUIRED_INLINE = re.compile(
    r"\b(must[\s-]?have|must[\s-]?be|required|requirement|mandatory|essential|"
    r"minimum|at least|strong (?:experience|knowledge|proficiency)|proficiency in|"
    r"hands[\s-]?on experience (?:with|in)|solid (?:experience|understanding))\b",
    re.IGNORECASE,
)
PREFERRED_INLINE = re.compile(
    r"\b(nice[\s-]?to[\s-]?have|good[\s-]?to[\s-]?have|preferred|preferably|a plus|"
    r"is a plus|bonus|advantage|advantageous|desirable|desired|optional|"
    r"familiarity with|exposure to|exposure with|basic knowledge|"
    r"knowledge of .{0,30} is a plus|would be (?:a )?plus|added advantage)\b",
    re.IGNORECASE,
)
OPTIONAL_INLINE = re.compile(
    r"\b(familiarity|exposure|awareness|basic understanding|nice to know|optional)\b",
    re.IGNORECASE,
)

EXPERIENCE_RE = re.compile(
    r"(\d{1,2})\s*(?:\+|to|-|–|—)?\s*(\d{1,2})?\s*\+?\s*(?:years?|yrs?)\b",
    re.IGNORECASE,
)
FRESHER_RE = re.compile(
    r"\b(fresher|entry[\s-]?level|0[\s-]?years?|graduate (?:role|trainee)|"
    r"no prior experience|recent graduate)\b",
    re.IGNORECASE,
)
GRAD_YEAR_RE = re.compile(
    r"\b(?:graduat\w*|batch|passing[\s-]?out|class of|passout|pass[\s-]?out|"
    r"year of passing|eligible batch)\D{0,25}?(20\d{2})\b",
    re.IGNORECASE,
)
GRAD_YEAR_RANGE_RE = re.compile(
    r"\b(20\d{2})\s*(?:-|–|—|to|or|/|,)\s*(20\d{2})\b",
    re.IGNORECASE,
)
DEGREE_RE = re.compile(
    r"\b(b\.?tech|b\.?e\b|bachelor[a-z]*|b\.?sc|m\.?tech|m\.?e\b|master[a-z]*|"
    r"m\.?c\.?a|b\.?c\.?a|b\.?com|any graduate|diploma|b\.?s\b|m\.?s\b)\b",
    re.IGNORECASE,
)
CGPA_RE = re.compile(r"\b(?:cgpa|gpa)\s*(?:of|:)?\s*(\d(?:\.\d{1,2})?)\b", re.IGNORECASE)
PERCENT_RE = re.compile(r"\b(\d{2}(?:\.\d{1,2})?)\s*%", re.IGNORECASE)

ACTION_VERBS = (
    "develop", "build", "design", "implement", "collaborate", "maintain", "create",
    "optimize", "integrate", "test", "deploy", "support", "analyze", "analyse",
    "manage", "participate", "contribute", "ensure", "troubleshoot", "document",
    "review", "write", "work with", "assist", "deliver", "own", "lead", "improve",
    "research", "automate", "monitor", "debug", "migrate", "architect", "coordinate",
    "translate", "prototype", "refactor", "enhance", "handle", "perform",
)

ROLE_SIGNALS: Dict[str, Tuple[str, ...]] = {
    "frontend": ("frontend", "front-end", "front end", "ui developer", "react", "angular", "vue", "web ui"),
    "backend": ("backend", "back-end", "back end", "api developer", "server-side", "microservice"),
    "fullstack": ("full stack", "fullstack", "full-stack", "mern", "mean stack"),
    "android": ("android", "mobile", "kotlin", "jetpack", "ios", "flutter"),
    "data": ("data engineer", "data analyst", "data scientist", "analytics", "etl", "sql developer", "bi "),
    "ai_ml": ("machine learning", "deep learning", "ml engineer", "ai engineer", "nlp", "llm", "genai", "generative ai"),
    "devops": ("devops", "sre", "platform engineer", "cloud engineer", "infrastructure"),
    "qa": ("qa ", "quality assurance", "test engineer", "sdet", "automation test"),
    "java_backend": ("java developer", "spring boot", "j2ee", "jakarta"),
    "embedded": ("embedded", "firmware", "microcontroller", "rtos", "iot"),
}

BULLET_PREFIX = re.compile(r"^\s*(?:[-•*·▪◦‣–—]|\d+[.)]|\(\d+\))\s*")
HEADING_LINE = re.compile(r"^\s*([A-Z][A-Za-z0-9 ,/&'\-()]{2,60})\s*:?\s*$")

# Narrative prose that sits under a "role" heading but is not a duty.
NARRATIVE_START = re.compile(
    r"^(?:we|our|you|your|this|these|those|about|join|as an?|at |the successful|"
    r"there (?:is|are)|we['’]re|you['’]ll)\b",
    re.IGNORECASE,
)


def _logical_lines(text: str) -> List[str]:
    """Merge hard-wrapped lines into bullet/paragraph-level units."""
    raw = [ln.rstrip() for ln in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    lines: List[str] = []
    for line in raw:
        stripped = line.strip()
        if not stripped:
            lines.append("")
            continue
        is_new = bool(BULLET_PREFIX.match(line)) or line[:1].isspace() is False or stripped.endswith(":")
        if (
            lines
            and lines[-1]
            and not is_new
            and len(lines[-1]) > 0
            and not lines[-1].endswith((".", ":", ";"))
            and len(lines[-1]) < 200
        ):
            lines[-1] = f"{lines[-1]} {stripped}"
        else:
            lines.append(stripped)
    return lines


def _classify_heading(line: str) -> Optional[str]:
    candidate = line.strip().rstrip(":").lower()
    candidate = re.sub(r"^[^a-z0-9]+|[^a-z0-9]+$", "", candidate)
    if not candidate or len(candidate) > 60:
        return None
    for h in PREFERRED_HEADINGS:
        if candidate == h or candidate.startswith(h + " ") or candidate.endswith(" " + h):
            return "preferred"
    for h in OPTIONAL_HEADINGS:
        if candidate == h or candidate.startswith(h + " "):
            return "optional"
    for h in REQUIRED_HEADINGS:
        if candidate == h or candidate.startswith(h + " ") or candidate.endswith(" " + h):
            return "required"
    for h in RESPONSIBILITY_HEADINGS:
        if candidate == h or candidate.startswith(h + " ") or candidate.endswith(" " + h):
            return "responsibilities"
    return None


def _is_heading_shaped(line: str) -> bool:
    if not line or len(line) > 60:
        return False
    if BULLET_PREFIX.match(line):
        return False
    if line.endswith((".", ",", ";")):
        return False
    words = line.split()
    if not 1 <= len(words) <= 8:
        return False
    return bool(HEADING_LINE.match(line))


def parse_job_description(text: str, matcher: SkillMatcher, taxonomy: SkillTaxonomy) -> JobSpec:
    """Turn raw job-description text into a structured :class:`JobSpec`."""
    spec = JobSpec(raw_text=text)
    lines = _logical_lines(text)

    spec.title, spec.company = _find_title_company(lines)

    buckets: Dict[str, List[Tuple[str, str]]] = {"required": [], "preferred": [], "optional": []}
    section: Optional[str] = None
    responsibilities: List[str] = []
    eligibility_notes: List[str] = []
    skill_context: Dict[str, List[str]] = {}

    for idx, line in enumerate(lines):
        if not line:
            # A blank line separates bullets inside a section; it does NOT end
            # the section. Resetting here silently downgraded mandatory skills
            # to "preferred" whenever a posting put a blank line after a heading.
            continue
        # Only a heading-shaped line may change the section. Without this guard,
        # a bullet such as "- Must have strong experience with Node.js" matches
        # the "must have" requirement marker, is mistaken for a heading, and its
        # skills are skipped entirely.
        heading = _classify_heading(line) if _is_heading_shaped(line) else None
        if heading == "responsibilities":
            section = "responsibilities"
            continue
        if heading in ("required", "preferred", "optional"):
            section = heading
            continue

        found = matcher.find_canonical(line)
        if found:
            importance = _importance_for(line, section, idx, len(lines))
            for skill in found:
                buckets[importance].append((skill, line.strip()))
                skill_context.setdefault(skill, [])
                if line.strip() not in skill_context[skill]:
                    skill_context[skill].append(line.strip())

        if section == "responsibilities" or (
            not section and _looks_like_responsibility(line)
        ):
            cleaned = BULLET_PREFIX.sub("", line).strip()
            if (
                15 <= len(cleaned) <= 400
                and not NARRATIVE_START.match(cleaned)
                and cleaned not in responsibilities
            ):
                responsibilities.append(cleaned)

        for note in _eligibility_from_line(line):
            if note not in eligibility_notes:
                eligibility_notes.append(note)

    # Importance precedence: REQUIRED WINS.
    #
    # A technology is often named once as a requirement and again incidentally
    # (in the job title, or inside a "responsibilities" bullet). The previous
    # rule removed it from `required` whenever it also appeared anywhere as
    # preferred, which silently downgraded mandatory skills such as Node.js and
    # PostgreSQL to "nice to have". A skill that is ever stated as required is
    # required; the reverse is not true.
    spec.required_skills = dedupe_preserve_order(s for s, _ in buckets["required"])
    required_set = set(spec.required_skills)
    spec.preferred_skills = dedupe_preserve_order(
        s for s, _ in buckets["preferred"] if s not in required_set
    )
    preferred_set = set(spec.preferred_skills)
    spec.optional_skills = dedupe_preserve_order(
        s for s, _ in buckets["optional"]
        if s not in required_set and s not in preferred_set
    )

    spec.responsibilities = responsibilities[:14]
    spec.eligibility_notes = eligibility_notes
    spec.keywords = _extract_keywords(text, matcher, taxonomy)
    spec.min_experience_years, exp_note = _experience_years(text)
    if exp_note:
        spec.eligibility_notes.append(exp_note)
    spec.required_degree = _degree_requirement(text)
    spec.grad_year_min, spec.grad_year_max = _grad_year_window(text, spec.eligibility_notes)
    spec.role_family = _role_family(text, spec.required_skills + spec.preferred_skills)
    spec.skill_context = skill_context

    if not spec.required_skills and not spec.preferred_skills:
        spec.eligibility_notes.append(
            "No known technology was detected in this job description. "
            "Either the posting is non-technical or the skill taxonomy needs extending."
        )
    elif not spec.required_skills:
        spec.warnings.append(
            "No technology was classified as required: the posting states no explicit "
            "must-have markers, so every detected skill is treated as preferred."
        )
    return spec


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def _importance_for(line: str, section: Optional[str], idx: int, total: int) -> str:
    if PREFERRED_INLINE.search(line):
        return "preferred"
    if REQUIRED_INLINE.search(line):
        return "required"
    if OPTIONAL_INLINE.search(line):
        return "optional"
    if section in ("required", "preferred", "optional"):
        return section
    if section == "responsibilities":
        return "preferred"
    # No section context: only the opening "looking for" statement counts as
    # mandatory. Everything else is treated as preferred, never mandatory.
    opening = idx < max(3, int(total * 0.12))
    if opening and re.search(r"\b(looking for|seeking|hiring|we need|required)\b", line, re.I):
        return "required"
    return "preferred"


def _looks_like_responsibility(line: str) -> bool:
    cleaned = BULLET_PREFIX.sub("", line).strip().lower()
    if len(cleaned) < 20:
        return False
    return any(cleaned.startswith(v) for v in ACTION_VERBS)


def _find_title_company(lines: List[str]) -> Tuple[str, str]:
    title, company = "", ""
    for line in lines[:15]:
        if not line:
            continue
        m = re.match(r"^(?:job title|position|role|title)\s*[:\-]\s*(.+)$", line, re.I)
        if m and not title:
            title = m.group(1).strip()
            continue
        m = re.match(r"^(?:company|organisation|organization|employer)\s*[:\-]\s*(.+)$", line, re.I)
        if m and not company:
            company = m.group(1).strip()
            continue
        if not title:
            m = re.search(
                r"\b(?:hiring|looking for|seeking|opening for)\s+(?:an?\s+|a\s+)?([A-Z][A-Za-z0-9 /+&.\-]{3,50})",
                line,
            )
            if m:
                title = m.group(1).strip(" .")
    if not title:
        for line in lines[:6]:
            words = line.split()
            if 2 <= len(words) <= 9 and not line.endswith((".", ",", ";")):
                if re.search(
                    r"\b(developer|engineer|intern|analyst|scientist|architect|"
                    r"designer|consultant|programmer|administrator|specialist)\b",
                    line,
                    re.I,
                ):
                    title = line.strip()
                    break
    return title, company


def _eligibility_from_line(line: str) -> List[str]:
    notes: List[str] = []
    low = line.lower()
    for key in ("cgpa", "gpa", "percentage", "backlog", "eligible", "eligibility",
                "graduation", "batch", "degree", "fresher", "experience"):
        if key in low:
            snippet = line.strip()
            if 10 <= len(snippet) <= 240:
                notes.append(snippet)
            break
    return notes


def _experience_years(text: str) -> Tuple[Optional[float], str]:
    low = text.lower()
    if FRESHER_RE.search(low) and "experience" in low:
        return 0.0, "Job description indicates a fresher / entry-level role (0 years required)."
    best: Optional[float] = None
    for m in EXPERIENCE_RE.finditer(text):
        window = text[max(0, m.start() - 90): m.end() + 10].lower()
        if any(w in window for w in ("company", "organisation", "organization", "founded", "since")):
            continue
        lo = float(m.group(1))
        hi = float(m.group(2)) if m.group(2) else None
        value = lo
        if hi is not None and hi < lo:
            lo, hi = hi, lo
        if hi is not None and "experience" not in window and "year" in m.group(0).lower():
            value = lo
        if best is None or value < best:
            best = value
    if best is None:
        if "experience" in low:
            return None, "The posting mentions experience but no explicit number of years was detected."
        return None, ""
    return best, f"Job description asks for approximately {best:g}+ year(s) of experience."


def _degree_requirement(text: str) -> str:
    m = DEGREE_RE.search(text)
    if not m:
        return ""
    window = text[max(0, m.start() - 120): m.end() + 120]
    cgpa = CGPA_RE.search(window)
    pct = PERCENT_RE.search(window)
    extras = []
    if cgpa:
        extras.append(f"CGPA>={cgpa.group(1)}")
    if pct:
        extras.append(f">={pct.group(1)}%")
    base = m.group(0)
    return f"{base}" + (f" ({', '.join(extras)})" if extras else "")


def _grad_year_window(text: str, notes: List[str]) -> Tuple[Optional[int], Optional[int]]:
    years: List[int] = []
    for m in GRAD_YEAR_RE.finditer(text):
        years.append(int(m.group(1)))
    lo = hi = None
    range_match = None
    for m in GRAD_YEAR_RANGE_RE.finditer(text):
        window = text[max(0, m.start() - 100): m.end() + 60].lower()
        if any(w in window for w in ("batch", "graduat", "passing", "pass out", "passout", "class of", "eligible")):
            range_match = (int(m.group(1)), int(m.group(2)))
            break
    if range_match:
        lo, hi = range_match
        notes.append(
            f"Job description constrains the graduation batch to {lo}-{hi}."
        )
    elif years:
        lo = hi = min(years)
        notes.append(f"Job description references graduation year {lo}.")
    return lo, hi


def _extract_keywords(text: str, matcher: SkillMatcher, taxonomy: SkillTaxonomy) -> List[str]:
    """Salient JD terms: known skills plus frequent domain acronyms."""
    keywords: List[str] = list(matcher.find_canonical(text))
    known_lower = {k.lower() for k in keywords}
    stop = {w.lower() for w in taxonomy.stopwords}
    counts: Dict[str, int] = {}
    for token in re.findall(r"\b[A-Za-z][A-Za-z0-9+#.\-]{1,24}\b", text):
        low = token.lower()
        if low in stop or low in known_lower or len(low) < 3:
            continue
        if token.isupper() and 2 <= len(token) <= 6:
            counts[token] = counts.get(token, 0) + 3
        elif token[0].isupper() and token[1:].islower() and len(token) > 3:
            counts[token] = counts.get(token, 0) + 1
        else:
            counts[token] = counts.get(token, 0) + 1
    ranked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
    for token, count in ranked:
        if count < 2:
            break
        if len(keywords) >= 60:
            break
        if token.lower() not in {k.lower() for k in keywords}:
            keywords.append(token)
    return keywords


def _role_family(text: str, skills: List[str]) -> str:
    """Classify the role, weighting the job title far above body text.

    Body text is noisy: "collaborate with frontend engineers" appears in many
    backend postings, so a naive word count mislabels them. The title decides.
    """
    low = text.lower()
    skill_blob = " ".join(skills).lower()
    title = _find_title_company(text.replace("\r\n", "\n").split("\n"))[0].lower()

    scores: Dict[str, int] = {}
    for family, signals in ROLE_SIGNALS.items():
        score = 0
        for sig in signals:
            if sig.strip() and sig in title:
                score += 10          # the title is decisive
            if sig in skill_blob:
                score += 2
            if sig in low:
                score += 1
        if score:
            scores[family] = score
    if not scores:
        return "general"
    return max(scores.items(), key=lambda kv: kv[1])[0]
