"""Project-evidence engine.

Two jobs:

1. Rank the candidate's documented projects against a job description and pick
   the most relevant ones (default: the best two).
2. Detect resume claims that the project documentation does not support, and
   surface documentation-backed technologies the resume is failing to mention.
"""

from __future__ import annotations

import re
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from .config import ProjectEvidence
from .models import JobSpec, ProjectRelevance, ResumeDoc, SkillAssessment
from .skills import SkillMatcher, dedupe_preserve_order
from .textmatch import normalise_similarity, presence, tfidf_cosine


def re_split(value: str) -> List[str]:
    """Split a string into lowercase alphanumeric tokens."""
    return re.split(r"[^a-z0-9]+", value)


# Contribution of each signal to a project's relevance score. Documented and
# deliberately simple so the ranking can be explained to the user.
RELEVANCE_WEIGHTS = {
    "semantic": 0.45,     # TF-IDF cosine between project docs and the JD
    "tech_overlap": 0.40, # share of the JD's requested skills the project proves
    "role_fit": 0.15,     # role family vs the project's best-fit roles
}


def _project_document(project: Dict[str, Any]) -> str:
    parts: List[str] = [
        str(project.get("display_name", "")),
        str(project.get("one_liner", "")),
    ]
    for key in ("tech", "domain_keywords", "best_for_roles", "evidence_bullets"):
        value = project.get(key) or []
        if isinstance(value, str):
            parts.append(value)
        else:
            parts.extend(str(v) for v in value)
    desc = project.get("description")
    if desc:
        parts.append(str(desc))
    return " . ".join(p for p in parts if p)


def project_tech_set(project: Dict[str, Any], matcher: SkillMatcher) -> Set[str]:
    """Canonical technologies a project's documentation verifies.

    Documentation entries are verbose ("Node.js >=18.0.0 (native Fetch and
    ESM)"), so every known skill is *detected inside* each entry rather than
    looking the whole string up as an alias.
    """
    tech: Set[str] = set()
    for item in project.get("tech") or []:
        tech.update(matcher.find_canonical(str(item)))
    return tech


def resume_project_skills(
    doc: ResumeDoc,
    evidence: ProjectEvidence,
    matcher: SkillMatcher,
) -> Dict[str, Set[str]]:
    """alias -> technologies the *resume's own* bullets evidence for that project.

    The evidence base describes what was built; this describes what the resume
    currently claims. Selection needs both, or trimming a page can silently drop
    the only evidence for a required skill.
    """
    mapping = project_by_title(doc.project_blocks, evidence, matcher)
    out: Dict[str, Set[str]] = {}
    for idx, block in enumerate(doc.project_blocks):
        project = mapping.get(idx)
        if project is None:
            continue
        alias = str(project.get("alias") or "").strip().lower()
        if not alias:
            continue
        text = " ".join(
            [str(block.get("title", "")), str(block.get("subtitle", ""))]
            + [str(b) for b in block.get("bullets", [])]
        )
        out.setdefault(alias, set()).update(matcher.find_canonical(text))
    return out


def rank_projects(
    spec: JobSpec,
    evidence: ProjectEvidence,
    matcher: SkillMatcher,
    top_n: int = 2,
    resume_skills_by_alias: Optional[Dict[str, Set[str]]] = None,
) -> List[ProjectRelevance]:
    """Score every documented project against the JD and select ``top_n``."""
    projects = evidence.projects or []
    if not projects:
        return []

    docs = [_project_document(p) for p in projects]
    sims = tfidf_cosine(spec.raw_text, docs)

    wanted = dedupe_preserve_order(
        list(spec.required_skills) + list(spec.preferred_skills) + list(spec.optional_skills)
    )
    wanted_set = set(wanted)
    # Proving a *required* skill is worth more than proving a preferred one.
    req_set = set(spec.required_skills)
    pref_set = set(spec.preferred_skills)
    max_weight = len(req_set) + 0.4 * len(pref_set)

    results: List[ProjectRelevance] = []
    for project, doc, sim in zip(projects, docs, sims):
        alias = str(project.get("alias") or project.get("display_name") or "project")
        tech = project_tech_set(project, matcher)
        overlap = sorted(tech & wanted_set)
        missing = sorted(wanted_set - tech)
        roles = {str(r).lower() for r in (project.get("best_for_roles") or [])}
        role_fit = 1.0 if spec.role_family and spec.role_family in roles else (
            0.5 if roles & {spec.role_family} else 0.0
        )
        semantic = normalise_similarity(sim)
        weighted = sum(1.0 for s in (tech & req_set)) + sum(0.4 for s in (tech & pref_set))
        tech_ratio = (weighted / max_weight) if max_weight else 0.0

        relevance = 100.0 * (
            RELEVANCE_WEIGHTS["semantic"] * semantic
            + RELEVANCE_WEIGHTS["tech_overlap"] * tech_ratio
            + RELEVANCE_WEIGHTS["role_fit"] * role_fit
        )

        reasons: List[str] = []
        proven_required = sorted(tech & req_set)
        proven_preferred = sorted(tech & pref_set)
        if proven_required:
            reasons.append(
                f"Proves {len(proven_required)} required skill(s): {', '.join(proven_required[:6])}."
            )
        if proven_preferred:
            reasons.append(
                f"Also covers {len(proven_preferred)} preferred skill(s): "
                f"{', '.join(proven_preferred[:6])}."
            )
        if role_fit >= 1.0:
            reasons.append(f"Role family '{spec.role_family}' is a documented best fit.")
        if semantic > 0.35:
            reasons.append("Wording of the project documentation is close to the posting.")
        if not reasons:
            reasons.append("Limited overlap with this posting.")

        results.append(
            ProjectRelevance(
                key=alias,
                display_name=str(project.get("display_name") or alias),
                one_liner=str(project.get("one_liner", "")),
                relevance=relevance,
                tech_overlap=overlap,
                missing_tech=missing,
                matched_keywords=overlap,
                reasons=reasons,
            )
        )

    results.sort(key=lambda r: (-r.relevance, r.key))

    # Selection is relevance-led but coverage-aware. Picking the top-N purely by
    # relevance can drop a project that is the only evidence for a *required*
    # skill, which lowers the tailored score for no good reason. So: take the
    # most relevant project first, then greedily prefer whichever remaining
    # project adds the most required-skill coverage, using relevance to break
    # ties.
    req_set = set(spec.required_skills)
    resume_skills_by_alias = resume_skills_by_alias or {}

    def evidence_of(project: ProjectRelevance) -> Set[str]:
        """Required skills this project can evidence, from docs or the resume."""
        return (
            set(project.tech_overlap)
            | set(resume_skills_by_alias.get(project.key.lower(), set()))
        ) & req_set

    selected: List[ProjectRelevance] = []
    remaining = list(results)
    if remaining:
        selected.append(remaining.pop(0))
    while remaining and len(selected) < max(1, top_n):
        covered = {s for p in selected for s in evidence_of(p)}

        def gain(project: ProjectRelevance) -> Tuple[int, float]:
            newly = evidence_of(project) - covered
            return (len(newly), project.relevance)

        best = max(remaining, key=gain)
        if gain(best)[0] > 0 and best is not remaining[0]:
            best.reasons.append(
                "Selected ahead of a slightly higher-ranked project because it is the only "
                "remaining evidence for a required skill."
            )
        selected.append(best)
        remaining.remove(best)

    for item in results:
        item.selected = item in selected
    return results


def project_by_title(project_blocks: Sequence[Dict[str, Any]], evidence: ProjectEvidence,
                     matcher: SkillMatcher) -> Dict[int, Optional[Dict[str, Any]]]:
    """Map each resume project block index to the documented project it matches.

    Matching is by alias/display-name token overlap, which is good enough to
    decide *which* documentation file governs a resume block.
    """
    mapping: Dict[int, Optional[Dict[str, Any]]] = {}
    for idx, block in enumerate(project_blocks):
        title = str(block.get("title", "")).lower()
        best: Optional[Dict[str, Any]] = None
        best_score = 0
        for project in evidence.projects or []:
            names = [
                str(project.get("alias", "")),
                str(project.get("display_name", "")),
                str(project.get("display_name", "")).split("--")[0],
            ]
            for name in names:
                name = name.strip().lower()
                if not name:
                    continue
                score = 0
                if name and name in title:
                    score = len(name)
                else:
                    tokens = [t for t in re_split(name) if len(t) > 3]
                    hits = sum(1 for t in tokens if t in title)
                    if hits:
                        score = hits * 4
                if score > best_score:
                    best_score, best = score, project
        mapping[idx] = best if best_score >= 4 else None
    return mapping


NEGATION_RE = re.compile(
    r"\b(?:not used|explicitly not|not implemented|not in use|proposed|future work|"
    r"future follow-?up|aspirational|unverified|never used|not adopted|"
    r"proposed future)\b",
    re.IGNORECASE,
)
_DELIM_RE = re.compile(r"\s*(?:—|–|--|:)\s*")


def weak_tech_set(project: Dict[str, Any], matcher: SkillMatcher) -> Set[str]:
    """Technologies a project's documentation explicitly disclaims.

    ``tech_weak`` entries are prose sentences, not technology names, e.g.
    "Live Groq API calls — integration code verified; live calls were not made".
    Naively scanning those for skill names wrongly marks genuinely verified
    technologies as unsupported.  So a skill is treated as disclaimed only when:

    * the entry contains an explicit negation, and
    * the skill appears in the *leading subject* (before the first delimiter), and
    * removing that skill leaves at most one word behind (i.e. the subject really
      is just that technology, not a longer phrase that merely mentions it).
    """
    weak: Set[str] = set()
    for item in project.get("tech_weak") or []:
        text = str(item)
        if not NEGATION_RE.search(text):
            continue
        head = _DELIM_RE.split(text, maxsplit=1)[0].strip()
        if not head or len(head) > 90:
            continue
        for skill, alias in matcher.find(head):
            residue = head.lower().replace(alias.lower(), " ")
            residue_words = [w for w in re.split(r"[^a-z0-9+#.]+", residue) if w]
            if len(residue_words) <= 1:
                weak.add(skill)
    return weak


def find_unsupported_claims(
    doc: ResumeDoc,
    evidence: ProjectEvidence,
    matcher: SkillMatcher,
) -> List[Dict[str, Any]]:
    """Resume skill claims in project/experience sections that documentation denies.

    Only technologies the engine *knows about* are considered, and a claim is
    reported only when the governing project documentation lists the technology
    as explicitly weak/aspirational or omits it entirely while listing others.
    """
    findings: List[Dict[str, Any]] = []
    mapping = project_by_title(doc.project_blocks, evidence, matcher)

    for idx, block in enumerate(doc.project_blocks):
        project = mapping.get(idx)
        if project is None:
            continue
        text = " ".join(
            [str(block.get("title", "")), str(block.get("subtitle", ""))]
            + [str(b) for b in block.get("bullets", [])]
        )
        verified = project_tech_set(project, matcher)
        weak = weak_tech_set(project, matcher)
        claimed = set(matcher.find_canonical(text))

        for skill in sorted(claimed):
            if skill in weak:
                findings.append(
                    {
                        "type": "unsupported_tech",
                        "skill": skill,
                        "project": project.get("display_name") or project.get("alias"),
                        "severity": "high",
                        "message": (
                            f"'{skill}' is claimed under '{project.get('display_name')}' but the "
                            "project documentation marks it as unverified/aspirational."
                        ),
                    }
                )
            elif skill not in verified:
                # Covered indirectly? e.g. "Authentication" when the docs verify
                # "Firebase Authentication". Related coverage is not a finding.
                if any(matcher.is_related(skill, v) for v in verified):
                    continue
                findings.append(
                    {
                        "type": "undocumented_tech",
                        "skill": skill,
                        "project": project.get("display_name") or project.get("alias"),
                        "severity": "low",
                        "message": (
                            f"'{skill}' appears in the resume text for "
                            f"'{project.get('display_name')}' but is not listed in the "
                            "project documentation's verified stack."
                        ),
                    }
                )

    # De-duplicate: one finding per (type, project, skill).
    seen: Set[Tuple[str, str, str]] = set()
    unique: List[Dict[str, Any]] = []
    for finding in findings:
        key = (
            str(finding.get("type")),
            str(finding.get("project")),
            str(finding.get("skill")),
        )
        if key in seen:
            continue
        seen.add(key)
        unique.append(finding)
    return unique


def claims_to_avoid_advisories(evidence: ProjectEvidence) -> List[Dict[str, str]]:
    """Verbatim 'do not claim' notes from the project documentation.

    These are shown to the user as advisories rather than auto-triggering a
    penalty: matching them mechanically produces false positives, because the
    warning text itself names technologies the project *does* legitimately use
    (for example "do not claim Compose, it uses Android XML views").
    """
    advisories: List[Dict[str, str]] = []
    for project in evidence.projects or []:
        name = str(project.get("display_name") or project.get("alias") or "")
        for claim in project.get("claims_to_avoid") or []:
            advisories.append({"project": name, "advice": str(claim)})
    for note in (evidence.raw or {}).get("global_do_not_claim") or []:
        advisories.append({"project": "(all projects)", "advice": str(note)})
    return advisories


def missing_evidence_skills(
    doc: ResumeDoc,
    evidence: ProjectEvidence,
    matcher: SkillMatcher,
    wanted: Iterable[str],
) -> List[Tuple[str, List[str]]]:
    """Requested skills that the documented projects DO prove but the resume omits."""
    wanted_set = {matcher.canonical_of(w) for w in wanted}
    resume_skills = set(matcher.find_canonical(doc.text))
    gaps: List[Tuple[str, List[str]]] = []
    for skill in sorted(wanted_set):
        if not skill or skill in resume_skills:
            continue
        owners: List[str] = []
        for project in evidence.projects or []:
            if skill in project_tech_set(project, matcher):
                owners.append(str(project.get("display_name") or project.get("alias")))
        if owners:
            gaps.append((skill, owners))
    return gaps


def project_coverage(
    spec: JobSpec,
    selected: Sequence[ProjectRelevance],
) -> Tuple[List[str], List[str]]:
    """Requested skills proven by the selected projects, and those still unproven."""
    wanted = dedupe_preserve_order(
        list(spec.required_skills) + list(spec.preferred_skills)
    )
    proven: Set[str] = set()
    for project in selected:
        proven.update(project.tech_overlap)
    covered = [w for w in wanted if w in proven]
    missing = [w for w in wanted if w not in proven]
    return covered, missing
