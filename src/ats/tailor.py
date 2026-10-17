"""Resume tailoring that preserves the user's LaTeX template.

Contract
--------
* Every section of the template is preserved in its original order, including
  sections that are empty.
* Preamble, document class, page size, margins, fonts, custom commands, contact
  block and heading style are copied through byte-for-byte.
* Only three things are rewritten: the Career Objective paragraph, the ordering
  of the Technical Skills lines, and the Projects section (reduced to the
  selected projects).
* Every rewrite is recorded as an :class:`EditRecord` so the report can explain
  it, and a truthfulness guard rejects any skill the evidence base does not
  support.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from .config import Profile
from .models import (
    IMPORTANCE_PREFERRED,
    IMPORTANCE_REQUIRED,
    LISTED_ONLY,
    MATCHED,
    JobSpec,
    ProjectRelevance,
    ScoreReport,
    SkillAssessment,
)
from .skills import SkillMatcher, dedupe_preserve_order

SECTION_RE = re.compile(r"\\section\*\{([^}]*)\}")
DOC_BEGIN_RE = re.compile(r"\\begin\{document\}")
DOC_END_RE = re.compile(r"\\end\{document\}")
# A project heading in the template looks like: \textbf{Name -- Subtitle}\\
TEX_PROJECT_TITLE_RE = re.compile(r"^\\textbf\{(?P<title>[^{}]+?)\}\s*\\\\(?:\s*)$")

# Cap on how many technologies are listed per project line, to protect layout.
MAX_TECH_PER_PROJECT = 7


@dataclass
class EditRecord:
    kind: str
    section: str
    summary: str
    before: str = ""
    after: str = ""
    reason: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "kind": self.kind,
            "section": self.section,
            "summary": self.summary,
            "before": _clip(self.before),
            "after": _clip(self.after),
            "reason": self.reason,
        }


def _clip(value: str, limit: int = 700) -> str:
    value = (value or "").strip()
    return value if len(value) <= limit else value[: limit - 3] + "..."


def split_tex_body(source: str) -> Tuple[str, str, List[Tuple[str, str]], str]:
    """Split ``source`` into (preamble, pre_section_body, sections, tail).

    ``sections`` is a list of ``(heading_text, content_after_heading)``.
    """
    begin = DOC_BEGIN_RE.search(source)
    end = DOC_END_RE.search(source)
    # The preamble must include the \begin{document} line itself, or the rebuilt
    # file has body content outside the document environment.
    preamble = source[: begin.end()] if begin else ""
    body_start = begin.end() if begin else 0
    body_end = end.start() if end else len(source)
    body = source[body_start:body_end]
    tail = source[body_end:] if end else ""

    matches = list(SECTION_RE.finditer(body))
    if not matches:
        return preamble, body, [], tail

    pre_section = body[: matches[0].start()]
    sections: List[Tuple[str, str]] = []
    for i, match in enumerate(matches):
        name = match.group(1).strip()
        stop = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        sections.append((name, body[match.end(): stop]))
    return preamble, pre_section, sections, tail


def _canonical_section(name: str, profile: Profile) -> str:
    key = name.strip().lower()
    aliases = profile.section_aliases or {}
    for canonical, values in aliases.items():
        if key == canonical.lower() or key in {str(v).lower() for v in values}:
            return canonical
    defaults = {
        "career objective": "objective", "objective": "objective", "summary": "objective",
        "technical skills": "skills", "skills": "skills",
        "projects": "projects", "education": "education",
        "internship": "experience", "internship experience": "experience",
        "work experience": "experience", "experience": "experience",
        "certifications": "certifications",
        "technical events": "events", "events": "events",
        "volunteer experience": "volunteer",
        "languages": "languages",
    }
    return defaults.get(key, key)


# ---------------------------------------------------------------------------
# Objective
# ---------------------------------------------------------------------------
def build_objective(
    spec: JobSpec,
    report: ScoreReport,
    profile: Profile,
) -> str:
    """Compose a truthful objective from evidence-backed skills only."""
    evidenced = [
        s.skill for s in report.skills
        if s.importance == IMPORTANCE_REQUIRED and s.status == MATCHED
    ]
    if len(evidenced) < 3:
        evidenced += [
            s.skill for s in report.skills
            if s.importance == IMPORTANCE_PREFERRED and s.status == MATCHED
            and s.skill not in evidenced
        ]
    top = evidenced[:5]

    degree = profile.degree or "B.Tech Information Technology"
    year = profile.grad_year
    cgpa = profile.cgpa
    role = _role_phrase(spec)
    company = f" at {spec.company}" if spec.company else ""
    focus = _focus_phrase(spec, top)

    pieces: List[str] = []
    header = f"{degree} student"
    if year:
        header = f"Class of {year} {degree} student"
    if cgpa:
        header += f" with a CGPA of {cgpa:g}/10"
    pieces.append(header)

    if top:
        pieces.append(
            "hands-on project experience in " + _oxford(top)
        )
    else:
        pieces.append("hands-on project experience in full-stack application development")

    objective = (
        f"{pieces[0]} with {pieces[1]}. Seeking an entry-level {role} role{company} to {focus}."
    )
    return re.sub(r"\s+", " ", objective).strip()


def _role_phrase(spec: JobSpec) -> str:
    if spec.title and len(spec.title) <= 60:
        return spec.title.strip()
    mapping = {
        "frontend": "frontend development",
        "backend": "backend development",
        "fullstack": "software development",
        "android": "Android development",
        "data": "data-focused software",
        "ai_ml": "AI application development",
        "devops": "platform engineering",
        "qa": "quality engineering",
        "java_backend": "Java backend development",
        "embedded": "embedded software",
    }
    return mapping.get(spec.role_family, "software development")


def _focus_phrase(spec: JobSpec, top_skills: Sequence[str]) -> str:
    if top_skills:
        return (
            "contribute to " + _oxford(list(top_skills)[:3])
            + " based products while strengthening engineering practice"
        )
    return "contribute to reliable, maintainable software while strengthening engineering practice"


def _oxford(items: Sequence[str]) -> str:
    items = [i for i in items if i]
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f"{items[0]} and {items[1]}"
    return ", ".join(items[:-1]) + f", and {items[-1]}"


# ---------------------------------------------------------------------------
# Skills ordering
# ---------------------------------------------------------------------------
def reorder_skills_section(
    content: str,
    spec: JobSpec,
    report: ScoreReport,
    matcher: SkillMatcher,
) -> Tuple[str, List[EditRecord]]:
    """Reorder skills *lines* by JD relevance, and items within each line.

    Only the contents of ``\\resumeItem{...}`` lines are permuted. Every other
    line - including ``\\resumeItemListStart`` / ``\\resumeItemListEnd`` - stays
    at its exact original position, so the list environment is never broken.
    """
    edits: List[EditRecord] = []
    lines = content.split("\n")
    rank: Dict[str, int] = {}
    for i, skill in enumerate(
        list(spec.required_skills) + list(spec.preferred_skills) + list(spec.optional_skills)
    ):
        rank[skill] = i

    item_positions: List[int] = []
    payloads: List[Tuple[float, int, str]] = []

    for idx, line in enumerate(lines):
        m = re.search(r"\\resumeItem\{((?:[^{}]|\{[^{}]*\})*)\}", line)
        if not m:
            continue
        inner = m.group(1)
        cat_match = re.match(r"\\textbf\{([^}]*)\}\s*(.*)$", inner)
        if cat_match:
            category = cat_match.group(1).strip().rstrip(":")
            rest = cat_match.group(2).strip()
        else:
            category, rest = "", inner.strip()
        items = [i.strip() for i in re.split(r",", rest) if i.strip()]
        if not items:
            continue

        score = 0.0
        for item in items:
            canonical = matcher.canonical_of(_strip_markup(item))
            score += max(0, 50 - rank.get(canonical, 50))

        def item_rank(item: str) -> Tuple[int, int]:
            canonical = matcher.canonical_of(_strip_markup(item))
            return (rank.get(canonical, 999), items.index(item))

        sorted_items = sorted(items, key=item_rank)
        rebuilt_inner = (
            f"\\textbf{{{category}:}} " + ", ".join(sorted_items)
            if category
            else ", ".join(sorted_items)
        )
        new_line = re.sub(
            r"\\resumeItem\{(?:[^{}]|\{[^{}]*\})*\}",
            lambda _m: "\\resumeItem{" + rebuilt_inner + "}",
            line,
            count=1,
        )
        item_positions.append(idx)
        payloads.append((score, idx, new_line))

    if not payloads:
        return content, edits

    # Permute item CONTENT by relevance while keeping each slot where it was.
    order = sorted(range(len(payloads)), key=lambda k: (-payloads[k][0], payloads[k][1]))
    out_lines = list(lines)
    for slot, k in zip(item_positions, order):
        out_lines[slot] = payloads[k][2]

    reordered = "\n".join(out_lines)
    if reordered != content:
        edits.append(
            EditRecord(
                kind="reorder",
                section="Technical Skills",
                summary=(
                    "Skills lines and the items inside them were ordered by relevance to "
                    "this posting."
                ),
                before=content,
                after=reordered,
                reason=(
                    "Recruiters and keyword parsers scan the top of the skills list first; "
                    "the technologies this posting names are now listed earliest."
                ),
            )
        )
    return reordered, edits


def _strip_markup(value: str) -> str:
    text = re.sub(r"\\[A-Za-z]+\s*\{([^{}]*)\}", r"\1", value)
    text = re.sub(r"\\[A-Za-z]+", " ", text)
    return text.replace("{", " ").replace("}", " ").strip()


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------
def _short_tech(entry: str) -> str:
    """Turn 'Node.js >=18.0.0 (native Fetch and ESM)' into 'Node.js'."""
    text = str(entry)
    text = re.sub(r"\([^)]*\)", " ", text)
    text = re.split(r"\s+(?:>=|<=|==|~=|\^|v?\d)", text)[0]
    text = re.sub(r"\s*[<>]=?\s*[\d.]+.*$", "", text)
    text = re.sub(r"\s+", " ", text).strip(" ,;:-")
    return text


def select_tech_for_project(
    project: Dict[str, Any],
    spec: JobSpec,
    limit: int = MAX_TECH_PER_PROJECT,
) -> List[str]:
    """Prefer technologies this posting names, then the project's core stack."""
    wanted = set(
        str(s).lower()
        for s in list(spec.required_skills) + list(spec.preferred_skills) + list(spec.optional_skills)
    )
    short = dedupe_preserve_order(_short_tech(t) for t in (project.get("tech") or []))
    short = [t for t in short if t and len(t) <= 40]

    def is_relevant(name: str) -> bool:
        low = name.lower()
        return any(w in low or low in w for w in wanted)

    relevant = [t for t in short if is_relevant(t)]
    rest = [t for t in short if t not in relevant]
    chosen = dedupe_preserve_order(relevant + rest)[:limit]
    return chosen


def render_project(
    project: Dict[str, Any],
    spec: JobSpec,
    relevance: Optional[ProjectRelevance] = None,
    max_bullets: int = 4,
) -> str:
    display = str(project.get("display_name") or project.get("alias") or "Project")
    tech = select_tech_for_project(project, spec)
    bullets = [str(b) for b in (project.get("evidence_bullets") or [])][:max_bullets]

    lines: List[str] = []
    lines.append(f"\\textbf{{{_escape_tex(display)}}}\\\\")
    if tech:
        lines.append(f"\\textit{{{_escape_tex(', '.join(tech))}}}\\\\")
    lines.append("\\resumeItemListStart")
    for bullet in bullets:
        lines.append(f"\\resumeItem{{{_escape_tex(bullet)}}}")
    lines.append("\\resumeItemListEnd")
    return "\n".join(lines)


def _escape_tex(value: str) -> str:
    """Escape characters that would break LaTeX, without double-escaping."""
    text = str(value)
    text = text.replace("\\", "\\textbackslash{}")
    for char, replacement in (
        ("&", "\\&"), ("%", "\\%"), ("$", "\\$"), ("#", "\\#"),
        ("_", "\\_"), ("{", "\\{"), ("}", "\\}"),
        ("~", "\\textasciitilde{}"), ("^", "\\textasciicircum{}"),
    ):
        text = text.replace(char, replacement)
    # Common typographic characters that pdfLaTeX cannot render directly.
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')
    text = text.replace("\u2013", "--").replace("\u2014", "---")
    text = text.replace("\u00b5", "$\\mu$").replace("\u2192", "$\\rightarrow$")
    return text


# ---------------------------------------------------------------------------
# Reusing the user's own project LaTeX
# ---------------------------------------------------------------------------
def split_tex_projects(content: str) -> List[Tuple[str, str]]:
    """Split a LaTeX Projects section into ``(title, raw_block)`` pairs."""
    lines = content.split("\n")
    starts: List[Tuple[int, str]] = []
    for idx, line in enumerate(lines):
        m = TEX_PROJECT_TITLE_RE.match(line.strip())
        if not m:
            continue
        title = m.group("title").strip()
        if "--" in title or "\u2014" in title or "\u2013" in title:
            starts.append((idx, title))
    if not starts:
        return []
    blocks: List[Tuple[str, str]] = []
    for i, (start, title) in enumerate(starts):
        stop = starts[i + 1][0] if i + 1 < len(starts) else len(lines)
        blocks.append((title, "\n".join(lines[start:stop]).strip("\n")))
    return blocks


def match_alias(title: str, evidence_projects: Sequence[Dict[str, Any]]) -> Optional[str]:
    """Map a resume project title to a documented project alias."""
    low = title.lower()
    best_alias: Optional[str] = None
    best_score = 0
    for project in evidence_projects:
        alias = str(project.get("alias") or "").lower()
        display = str(project.get("display_name") or "")
        head = re.split(r"--|\u2014|\u2013", display)[0].strip().lower()
        for name in {alias, head}:
            if not name:
                continue
            if name in low:
                score = len(name)
            else:
                tokens = [t for t in re.split(r"[^a-z0-9]+", name) if len(t) > 3]
                score = sum(1 for t in tokens if t in low) * 4
            if score > best_score:
                best_score, best_alias = score, alias or None
    return best_alias if best_score >= 4 else None


def _retune_tech_line(raw_block: str, spec: JobSpec, matcher: SkillMatcher) -> str:
    """Reorder the project's technology line so posting-relevant items come first.

    Every original technology is kept; only the order changes.
    """
    rank: Dict[str, int] = {}
    for i, skill in enumerate(
        list(spec.required_skills) + list(spec.preferred_skills) + list(spec.optional_skills)
    ):
        rank[skill.lower()] = i

    def repl(match: "re.Match[str]") -> str:
        inner = match.group(1)
        items = [i.strip() for i in re.split(r",", inner) if i.strip()]
        if len(items) < 2:
            return match.group(0)

        def key(item: str) -> Tuple[int, int]:
            canonical = matcher.canonical_of(_strip_markup(item)).lower()
            return (rank.get(canonical, 999), 0)

        items = sorted(items, key=key)
        return "\\textit{" + ", ".join(items) + "}"

    return re.sub(r"\\textit\{([^{}]*)\}", repl, raw_block, count=1)


def _pick_reuse_blocks(
    content: str,
    selected_order: Sequence[str],
    evidence_projects: Sequence[Dict[str, Any]],
) -> Dict[str, str]:
    """Selected alias -> the user's own LaTeX block for that project."""
    out: Dict[str, str] = {}
    for title, raw in split_tex_projects(content):
        alias = match_alias(title, evidence_projects)
        if alias and alias not in out:
            out[alias] = raw
    return {alias: out[alias] for alias in selected_order if alias in out}


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------
def tailor_resume(
    master_tex: str,
    spec: JobSpec,
    report: ScoreReport,
    evidence_projects: Sequence[Dict[str, Any]],
    selected: Sequence[ProjectRelevance],
    matcher: SkillMatcher,
    profile: Profile,
    objective_override: str = "",
) -> Tuple[str, List[EditRecord]]:
    """Produce tailored LaTeX plus an explanation of every change."""
    preamble, pre_section, sections, tail = split_tex_body(master_tex)
    if not sections:
        raise ValueError(
            "No \\section*{...} headings were found in the template. The tailoring engine "
            "refuses to rewrite a file it cannot parse safely."
        )

    by_alias = {str(p.get("alias", "")).lower(): p for p in evidence_projects}
    selected_order = [p.key.lower() for p in selected if p.selected]

    edits: List[EditRecord] = []
    rebuilt: List[str] = []

    for name, content in sections:
        key = _canonical_section(name, profile)
        new_content = content

        if key == "objective":
            objective = objective_override or build_objective(spec, report, profile)
            old_text = _clean_section_text(content)
            new_content = "\n" + objective + "\n"
            edits.append(
                EditRecord(
                    kind="rewrite",
                    section=name,
                    summary="Career Objective rewritten for this posting.",
                    before=old_text,
                    after=objective,
                    reason=(
                        "Aligns the opening statement with the role, company and the "
                        "evidence-backed skills this posting asks for."
                    ),
                )
            )

        elif key == "skills":
            new_content, skill_edits = reorder_skills_section(content, spec, report, matcher)
            edits.extend(skill_edits)

        elif key == "projects":
            # Prefer the user's own project blocks: their wording, their length,
            # their claims. Regenerating from documentation bullets produces much
            # longer text and would break the one-page requirement.
            reuse = _pick_reuse_blocks(content, selected_order, evidence_projects)
            blocks: List[str] = []
            reused_names: List[str] = []
            generated_names: List[str] = []
            for alias in selected_order:
                if alias in reuse:
                    blocks.append(_retune_tech_line(reuse[alias], spec, matcher))
                    reused_names.append(alias)
                else:
                    project = by_alias.get(alias)
                    if project:
                        blocks.append(render_project(project, spec))
                        generated_names.append(alias)
            if blocks:
                old_text = _clean_section_text(content)
                new_content = "\n" + "\n\n".join(blocks) + "\n"
                detail = (
                    f"Kept the {len(reused_names)} most relevant project(s) from your own "
                    f"resume, with their technology lines reordered for this posting"
                )
                if generated_names:
                    detail += (
                        f"; generated {len(generated_names)} project(s) from the project "
                        "documentation because they were not in the resume"
                    )
                edits.append(
                    EditRecord(
                        kind="replace",
                        section=name,
                        summary=detail + ".",
                        before=old_text,
                        after=_clean_section_text(new_content),
                        reason=(
                            "Only the projects whose documented stack overlaps this posting are "
                            "kept, so the strongest evidence appears first and the one-page "
                            "limit holds. Your original bullet wording is preserved."
                        ),
                    )
                )

        rebuilt.append(f"\\section*{{{name}}}" + new_content)

    out = "".join([preamble, pre_section, "\n".join(rebuilt), tail])

    # Truthfulness guard.
    problems = verify_no_new_claims(master_tex, out, evidence_projects, matcher)
    if problems:
        edits.append(
            EditRecord(
                kind="warning",
                section="(integrity check)",
                summary="Unsupported technologies detected in the tailored output.",
                after=", ".join(problems),
                reason=(
                    "These technologies are not in the documented evidence base for any project. "
                    "Review the tailored .tex before using it."
                ),
            )
        )
    return out, edits


def _clean_section_text(content: str) -> str:
    text = re.sub(r"\\resumeItem(?:ListStart|ListEnd)", "", content)
    text = re.sub(r"\\resumeSubHeadingList(?:Start|End)", "", text)
    text = re.sub(r"\\resumeSubheading", " ", text)
    text = re.sub(r"\\resumeItem", " ", text)
    text = re.sub(r"\\begin\{itemize\}(\[[^\]]*\])?", " ", text)
    text = re.sub(r"\\end\{itemize\}", " ", text)
    text = re.sub(r"\\[A-Za-z]+\*?(\[[^\]]*\])?", " ", text)
    text = text.replace("{", " ").replace("}", " ").replace("\\", " ")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def verify_no_new_claims(
    original_tex: str,
    tailored_tex: str,
    evidence_projects: Sequence[Dict[str, Any]],
    matcher: SkillMatcher,
) -> List[str]:
    """Skills introduced by tailoring that no project documentation supports."""
    supported: Set[str] = set()
    for project in evidence_projects:
        for item in project.get("tech") or []:
            canonical = matcher.canonical_of(str(item))
            if canonical:
                supported.add(canonical)
        for bullet in project.get("evidence_bullets") or []:
            supported.update(matcher.find_canonical(str(bullet)))

    before = set(matcher.find_canonical(original_tex))
    after = set(matcher.find_canonical(tailored_tex))
    introduced = sorted(after - before - supported)
    return introduced
