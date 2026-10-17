"""Explainable, multi-dimension scoring engine.

Design rules
------------
* Nine independent dimensions are scored and reported separately; the single
  "overall" number is only a weighted summary of them.
* Word repetition never increases a score.  Coverage is *presence* based, and a
  skill only counts fully when a project or internship bullet demonstrates it.
* Preferred and optional technologies are never scored as if they were
  mandatory.
* Hard gates (a missing mandatory stack, or failing an explicit eligibility
  window) cap the overall score and are always reported.
"""

from __future__ import annotations

import datetime as _dt
import re
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from .config import Profile, Weights
from .evidence import (
    claims_to_avoid_advisories,
    find_unsupported_claims,
    missing_evidence_skills,
    project_coverage,
    rank_projects,
    project_tech_set,
    resume_project_skills,
)
from .models import (
    DEFAULT_STATUS_CREDIT,
    CategoryScore,
    IMPORTANCE_OPTIONAL,
    IMPORTANCE_PREFERRED,
    IMPORTANCE_REQUIRED,
    ActionItem,
    JobSpec,
    LISTED_ONLY,
    MATCHED,
    MISSING,
    PARTIAL,
    ResponsibilityAlignment,
    ResumeDoc,
    ScoreReport,
    SkillAssessment,
    UNSUPPORTED,
)
from .skills import SkillMatcher, dedupe_preserve_order, entailed_skills
from .textmatch import normalise_similarity, presence, tfidf_cosine

ENGINE_VERSION = "1.0.0"

PROJECT_SURFACES = {"project", "experience", "internship"}

# A responsibility counts as covered at or above this normalised similarity.
RESPONSIBILITY_COVER_THRESHOLD = 0.32
# Neutral scores used when the JD simply does not say enough to judge.
NEUTRAL_NO_DATA = 75.0
NEUTRAL_NO_SIGNAL = 70.0


def _credit_table(weights: Weights) -> Dict[str, float]:
    table = dict(DEFAULT_STATUS_CREDIT)
    table.update(weights.credit or {})
    return table


def _surfaces_index(doc: ResumeDoc, matcher: SkillMatcher) -> Dict[str, Set[str]]:
    """skill -> set of surfaces it was seen on (including entailed skills)."""
    index: Dict[str, Set[str]] = {}
    for surface, skills in (doc.surfaces or {}).items():
        for skill in skills:
            index.setdefault(skill, set()).add(surface)
    for skill in matcher.find_canonical(doc.text):
        index.setdefault(skill, set()).add("text")

    # Propagate to broader skills that the specific one entails, preserving the
    # surfaces so the evidence trail stays accurate.
    for skill, surfaces in list(index.items()):
        for parent in entailed_skills(skill):
            match_key = next(
                (c for c in index if c.lower() == parent.lower()), None
            )
            if match_key:
                index[match_key].update(surfaces)
            else:
                index[parent] = set(surfaces)
    return index


def assess_skills(
    spec: JobSpec,
    doc: ResumeDoc,
    matcher: SkillMatcher,
    weights: Weights,
    unsupported: Optional[Set[str]] = None,
) -> List[SkillAssessment]:
    """Classify every requested skill: matched / listed-only / partial / missing."""
    credit = _credit_table(weights)
    index = _surfaces_index(doc, matcher)
    # Related-technology lookup must be case-insensitive: the related table is
    # lowercase while canonical skill names are not ("Firebase Authentication"
    # vs "firebase authentication").
    index_lower = {k.lower(): k for k in index}
    unsupported = unsupported or set()
    out: List[SkillAssessment] = []

    requested: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    for skill in spec.required_skills:
        if skill not in seen:
            requested.append((skill, IMPORTANCE_REQUIRED))
            seen.add(skill)
    for skill in spec.preferred_skills:
        if skill not in seen:
            requested.append((skill, IMPORTANCE_PREFERRED))
            seen.add(skill)
    for skill in spec.optional_skills:
        if skill not in seen:
            requested.append((skill, IMPORTANCE_OPTIONAL))
            seen.add(skill)

    for skill, importance in requested:
        # Canonical names are case-sensitive in the taxonomy but a job advert may
        # phrase them differently, so resolve through a lower-cased index.
        key = index_lower.get(skill.lower())
        surfaces = sorted(index[key]) if key else []
        has_project = bool(set(surfaces) & PROJECT_SURFACES)
        evidence_lines = _evidence_lines(skill, doc)

        if skill in unsupported and has_project:
            status = UNSUPPORTED
            note = (
                "Claimed under a project, but the project documentation does not "
                "verify it. Fix the wording or remove the claim."
            )
        elif has_project:
            status = MATCHED
            note = "Demonstrated in project or internship content."
        elif surfaces:
            status = LISTED_ONLY
            note = (
                "Present in the resume but only as a listed skill, not evidenced by a "
                "project bullet."
            )
        else:
            related = [
                index_lower[r] for r in matcher.related(skill) if r in index_lower
            ]
            if related:
                status = PARTIAL
                note = f"Not present, but related technology present: {', '.join(related[:5])}."
            else:
                related = []
                status = MISSING
                note = "Not found anywhere in the resume."
            out.append(
                SkillAssessment(
                    skill=skill,
                    canonical=skill,
                    importance=importance,
                    status=status,
                    credit=credit.get(status, 0.0),
                    surfaces=surfaces,
                    evidence=evidence_lines,
                    related=related,
                    note=note,
                )
            )
            continue

        out.append(
            SkillAssessment(
                skill=skill,
                canonical=skill,
                importance=importance,
                status=status,
                credit=credit.get(status, 0.0),
                surfaces=surfaces,
                evidence=evidence_lines,
                note=note,
            )
        )

    # Attach the exact job-description lines that mentioned each skill, so the
    # user can audit every required/preferred decision.
    for item in out:
        snippets = (spec.skill_context or {}).get(item.skill, [])
        if snippets:
            item.jd_context = " | ".join(s[:180] for s in snippets[:2])
    return out


def _evidence_lines(skill: str, doc: ResumeDoc, limit: int = 3) -> List[str]:
    """Short quotes from the resume that mention ``skill``."""
    hits: List[str] = []
    for bullet in doc.bullets:
        if presence(skill, bullet):
            hits.append(bullet if len(bullet) <= 220 else bullet[:217] + "...")
        if len(hits) >= limit:
            break
    return hits


def _coverage_score(items: Sequence[SkillAssessment]) -> Tuple[float, Dict[str, Any]]:
    if not items:
        return NEUTRAL_NO_DATA, {"count": 0, "note": "The posting lists none."}
    total = sum(i.credit for i in items)
    score = 100.0 * total / len(items)
    counts: Dict[str, int] = {}
    for item in items:
        counts[item.status] = counts.get(item.status, 0) + 1
    return score, {
        "count": len(items),
        "status_counts": counts,
        "fully_evidenced": sum(1 for i in items if i.status == MATCHED),
    }


def match_responsibilities(
    spec: JobSpec,
    doc: ResumeDoc,
    matcher: SkillMatcher,
) -> List[ResponsibilityAlignment]:
    """Compare each JD responsibility with the resume's bullets.

    A duty that names specific technologies ("Develop REST APIs using Node.js
    and Express") is matched primarily by *shared technology*, because raw
    bag-of-words cosine between a short duty and a longer bullet is weak and
    would understate genuine coverage.
    """
    bullets = doc.bullets or [doc.text]
    # Project technology lines are part of the resume too, so a duty naming a
    # stack ("develop REST APIs using Node.js and Express") can be matched by a
    # project's declared stack even when no bullet repeats those words.
    statements: List[str] = list(bullets)
    for block in doc.project_blocks:
        subtitle = str(block.get("subtitle", "")).strip()
        if subtitle and subtitle not in statements:
            statements.append(subtitle)
    bullet_skills = [set(matcher.find_canonical(s)) for s in statements]
    out: List[ResponsibilityAlignment] = []

    for responsibility in spec.responsibilities:
        resp_skills = set(matcher.find_canonical(responsibility))
        sims = tfidf_cosine(responsibility, statements)
        best = 0.0
        matched: List[str] = []
        for i, (statement, sim) in enumerate(zip(statements, sims)):
            cosine = normalise_similarity(sim)
            if resp_skills:
                overlap = len(resp_skills & bullet_skills[i]) / len(resp_skills)
                combined = max(cosine, 0.85 * overlap)
            else:
                combined = cosine
            best = max(best, combined)
            if combined >= RESPONSIBILITY_COVER_THRESHOLD:
                matched.append(statement if len(statement) <= 200 else statement[:197] + "...")
        out.append(
            ResponsibilityAlignment(
                text=responsibility,
                similarity=best,
                matched_bullets=matched[:3],
                covered=best >= RESPONSIBILITY_COVER_THRESHOLD,
            )
        )
    return out


def score_education(
    spec: JobSpec,
    doc: ResumeDoc,
    profile: Profile,
) -> Tuple[float, Dict[str, Any], Optional[str]]:
    """Compare candidate education facts with the JD's stated eligibility."""
    grad_year = doc.grad_year or profile.grad_year
    cgpa = doc.cgpa if doc.cgpa is not None else profile.cgpa
    details: Dict[str, Any] = {
        "candidate_grad_year": grad_year,
        "candidate_cgpa": cgpa,
        "jd_grad_year_min": spec.grad_year_min,
        "jd_grad_year_max": spec.grad_year_max,
        "jd_degree": spec.required_degree,
    }
    gate_reason: Optional[str] = None

    if spec.grad_year_min is None and not spec.required_degree:
        details["note"] = "The posting states no explicit graduation or degree requirement."
        return NEUTRAL_NO_DATA, details, None

    score = 100.0
    reasons: List[str] = []

    if spec.grad_year_min is not None:
        lo, hi = spec.grad_year_min, spec.grad_year_max or spec.grad_year_min
        if grad_year is None:
            score -= 20
            reasons.append(
                "The posting specifies a graduation batch, but the resume does not state a "
                "graduation year. Add it explicitly (for example 'Class of 2027')."
            )
        elif lo <= grad_year <= hi:
            reasons.append(f"Graduation year {grad_year} matches the required batch {lo}-{hi}.")
        else:
            score = 0.0
            gate_reason = (
                f"Graduation year {grad_year} is outside the required batch {lo}-{hi}. "
                "This is an explicit eligibility criterion."
            )
            reasons.append(gate_reason)

    if spec.required_degree:
        degree_blob = f"{doc.degree} {profile.degree}".lower()
        tokens = re.findall(r"[a-z.][a-z.]{1,12}", spec.required_degree.lower())
        generic = {"any", "graduate", "degree", "or", "and", "in", "of"}
        wanted = [t for t in tokens if t not in generic and len(t) > 1]

        def _norm(value: str) -> str:
            return re.sub(r"[^a-z0-9]", "", value.lower())

        blob_norm = _norm(degree_blob)
        matched_degree = any(_norm(t) and _norm(t) in blob_norm for t in wanted)
        if wanted and not matched_degree:
            score = min(score, 55.0)
            reasons.append(
                f"The posting mentions '{spec.required_degree}'; the resume does not state an "
                "equivalent degree."
            )
        elif wanted:
            reasons.append(f"Degree requirement '{spec.required_degree}' appears satisfied.")

    details["reasons"] = reasons
    return max(0.0, score), details, gate_reason


def score_experience(
    spec: JobSpec,
    doc: ResumeDoc,
    profile: Profile,
) -> Tuple[float, Dict[str, Any]]:
    required = spec.min_experience_years
    have = doc.experience_years or profile.experience_years or 0.0
    details: Dict[str, Any] = {
        "required_years": required,
        "candidate_years": round(have, 2),
    }
    if required is None:
        details["note"] = "The posting states no explicit years-of-experience requirement."
        return NEUTRAL_NO_DATA, details
    if required <= 0:
        details["note"] = "Entry-level / fresher role; the candidate's profile fits."
        return 100.0, details
    if have >= required:
        details["note"] = f"Candidate has {have:g} year(s) against {required:g} required."
        return 100.0, details
    ratio = have / required if required else 0.0
    score = max(15.0, 100.0 * ratio)
    details["note"] = (
        f"Posting asks for {required:g}+ year(s); the resume evidences about {have:g}. "
        "Internships and project work still count as relevant exposure, but the gap is real."
    )
    return score, details


def score_keywords(
    spec: JobSpec,
    doc: ResumeDoc,
) -> Tuple[float, Dict[str, Any]]:
    keywords = dedupe_preserve_order(spec.keywords)
    if not keywords:
        return NEUTRAL_NO_DATA, {"count": 0, "note": "No salient keywords extracted."}
    present = [k for k in keywords if presence(k, doc.text)]
    missing = [k for k in keywords if k not in present]
    score = 100.0 * len(present) / len(keywords)
    return score, {
        "count": len(keywords),
        "present": present,
        "missing": missing,
        "note": "Presence-based: repeating a term more often does not raise this score.",
    }


def score_project_evidence(
    spec: JobSpec,
    ranked_projects: Sequence[Any],
) -> Tuple[float, Dict[str, Any]]:
    selected = [p for p in ranked_projects if p.selected]
    covered, missing = project_coverage(spec, selected)
    total = len(covered) + len(missing)
    details: Dict[str, Any] = {
        "selected": [p.display_name for p in selected],
        "covered": covered,
        "unproven": missing,
    }
    if total == 0:
        details["note"] = "No requested technology to check against project evidence."
        return NEUTRAL_NO_DATA, details
    score = 100.0 * len(covered) / total
    return score, details


def _build_actions(
    report_skills: Sequence[SkillAssessment],
    responsibilities: Sequence[ResponsibilityAlignment],
    doc: ResumeDoc,
    evidence_gaps: Sequence[Tuple[str, List[str]]],
    claim_findings: Sequence[Dict[str, Any]],
    ats_issues: Sequence[Any],
) -> List[ActionItem]:
    actions: List[ActionItem] = []

    missing_required = [s for s in report_skills if s.importance == IMPORTANCE_REQUIRED and s.status == MISSING]
    for skill in missing_required[:6]:
        related = ", ".join(skill.related[:3]) if skill.related else "no adjacent technology found"
        actions.append(
            ActionItem(
                priority=1,
                title=f"Mandatory skill not evidenced: {skill.skill}",
                detail=(
                    f"'{skill.skill}' is requested and is absent from the resume. "
                    f"Related things already present: {related}. Only add it if you can "
                    "genuinely support it - otherwise treat the posting as a stretch."
                ),
                category="required_skills",
                impact="high",
            )
        )

    unsupported = [s for s in report_skills if s.status == UNSUPPORTED]
    for skill in unsupported[:5]:
        actions.append(
            ActionItem(
                priority=1,
                title=f"Unsupported claim: {skill.skill}",
                detail=(
                    f"'{skill.skill}' is asserted in a project but the project documentation "
                    "does not verify it. Reword to match what was actually built, or remove it."
                ),
                category="claim_integrity",
                impact="high",
            )
        )

    for finding in claim_findings:
        if finding.get("type") == "claims_to_avoid":
            actions.append(
                ActionItem(
                    priority=2,
                    title="Documented claim warning triggered",
                    detail=str(finding.get("message", "")),
                    category="claim_integrity",
                    impact="high",
                )
            )

    listed_only = [
        s for s in report_skills
        if s.status == LISTED_ONLY and s.importance in (IMPORTANCE_REQUIRED, IMPORTANCE_PREFERRED)
    ]
    for skill in listed_only[:6]:
        actions.append(
            ActionItem(
                priority=2,
                title=f"Add project evidence for {skill.skill}",
                detail=(
                    f"'{skill.skill}' appears only in the skills list. Add a concrete bullet "
                    "in the most relevant project showing what you built with it."
                ),
                category="project_evidence",
                impact="medium",
            )
        )

    for skill, owners in list(evidence_gaps)[:5]:
        actions.append(
            ActionItem(
                priority=2,
                title=f"Under-used documented skill: {skill}",
                detail=(
                    f"Your documentation verifies '{skill}' in {', '.join(owners)}, but the "
                    "resume never mentions it. This posting asks for it - add it truthfully."
                ),
                category="keyword_coverage",
                impact="medium",
            )
        )

    uncovered = [r for r in responsibilities if not r.covered]
    if uncovered:
        sample = uncovered[0].text
        actions.append(
            ActionItem(
                priority=3,
                title=f"Responsibilities with no matching bullet ({len(uncovered)})",
                detail=(
                    "These duties are not reflected in any current bullet, for example: "
                    f"\"{sample[:160]}\". Add or reword a bullet that describes doing this."
                ),
                category="responsibility_alignment",
                impact="medium",
            )
        )

    for issue in ats_issues:
        if getattr(issue, "severity", "") == "high":
            actions.append(
                ActionItem(
                    priority=1,
                    title=f"ATS readability: {issue.label}",
                    detail=issue.message,
                    category="ats_readability",
                    impact="high",
                )
            )
        elif getattr(issue, "severity", "") == "medium":
            actions.append(
                ActionItem(
                    priority=3,
                    title=f"ATS readability: {issue.label}",
                    detail=issue.message,
                    category="ats_readability",
                    impact="low",
                )
            )

    if not doc.bullets:
        actions.append(
            ActionItem(
                priority=1,
                title="No bullet points detected",
                detail=(
                    "The resume yielded no bullet items. If it is a PDF, verify the text "
                    "layer extracts correctly; ATS parsers rely on bullets."
                ),
                category="ats_readability",
                impact="high",
            )
        )

    actions.sort(key=lambda a: (a.priority, a.category))
    return actions


def score_resume(
    spec: JobSpec,
    doc: ResumeDoc,
    evidence: Any,
    matcher: SkillMatcher,
    weights: Weights,
    profile: Profile,
    ats_result: Optional[Any] = None,
) -> ScoreReport:
    """Produce the full :class:`ScoreReport`."""
    report = ScoreReport(job=spec, resume=doc, engine_version=ENGINE_VERSION)
    report.generated_at = _dt.datetime.now().astimezone().isoformat(timespec="seconds")

    # 1. Unsupported-claim detection feeds skill classification.
    claim_findings = find_unsupported_claims(doc, evidence, matcher)
    high_unsupported = {
        str(f["skill"]) for f in claim_findings
        if f.get("type") == "unsupported_tech" and f.get("severity") == "high" and f.get("skill")
    }

    skills = assess_skills(spec, doc, matcher, weights, high_unsupported)
    report.skills = skills

    # 2. Responsibilities.
    responsibilities = match_responsibilities(spec, doc, matcher)
    report.responsibilities = responsibilities

    # 3. Project ranking / selection. Selection is told which required skills the
    #    resume's own bullets evidence, so trimming to N projects does not
    #    silently discard the only support for a mandatory technology.
    resume_skills = resume_project_skills(doc, evidence, matcher)
    ranked = rank_projects(
        spec, evidence, matcher,
        top_n=int(weights.gates.get("projects_to_select", 2)),
        resume_skills_by_alias=resume_skills,
    )
    report.projects = ranked

    # 4. Category scores.
    categories: List[CategoryScore] = []
    gates_applied: List[str] = []
    gate_factors: List[float] = []

    req_skills = [s for s in skills if s.importance == IMPORTANCE_REQUIRED]
    pref_skills = [s for s in skills if s.importance == IMPORTANCE_PREFERRED]

    req_score, req_details = _coverage_score(req_skills)
    categories.append(CategoryScore(
        key="required_skills", label=weights.label("required_skills"),
        score=req_score, weight=weights.weight("required_skills"),
        rationale=(
            f"{req_details.get('fully_evidenced', 0)} of {req_details.get('count', 0)} required "
            "skills are backed by project or internship evidence; listed-only skills earn "
            "partial credit."
        ),
        details=req_details,
    ))

    pref_score, pref_details = _coverage_score(pref_skills)
    categories.append(CategoryScore(
        key="preferred_skills", label=weights.label("preferred_skills"),
        score=pref_score, weight=weights.weight("preferred_skills"),
        rationale=(
            "Preferred technologies are scored separately and never as mandatory."
        ),
        details=pref_details,
    ))

    if responsibilities:
        covered = sum(1 for r in responsibilities if r.covered)
        resp_score = 100.0 * covered / len(responsibilities)
        resp_details = {"covered": covered, "total": len(responsibilities)}
        resp_rationale = (
            f"{covered} of {len(responsibilities)} stated duties match at least one resume bullet."
        )
    else:
        resp_score, resp_details = NEUTRAL_NO_DATA, {"note": "No responsibilities could be parsed."}
        resp_rationale = "The posting did not expose discrete responsibilities."
    categories.append(CategoryScore(
        key="responsibility_alignment", label=weights.label("responsibility_alignment"),
        score=resp_score, weight=weights.weight("responsibility_alignment"),
        rationale=resp_rationale, details=resp_details,
    ))

    proj_score, proj_details = score_project_evidence(spec, ranked)
    categories.append(CategoryScore(
        key="project_evidence", label=weights.label("project_evidence"),
        score=proj_score, weight=weights.weight("project_evidence"),
        rationale=(
            "Share of the posting's requested technologies proven by the two selected projects."
        ),
        details=proj_details,
    ))

    edu_score, edu_details, edu_gate = score_education(spec, doc, profile)
    categories.append(CategoryScore(
        key="education_eligibility", label=weights.label("education_eligibility"),
        score=edu_score, weight=weights.weight("education_eligibility"),
        rationale="Degree, graduation batch, and academic eligibility against the posting.",
        details=edu_details,
    ))

    exp_score, exp_details = score_experience(spec, doc, profile)
    categories.append(CategoryScore(
        key="experience_seniority", label=weights.label("experience_seniority"),
        score=exp_score, weight=weights.weight("experience_seniority"),
        rationale="Years of experience evidenced versus the posting's stated requirement.",
        details=exp_details,
    ))

    kw_score, kw_details = score_keywords(spec, doc)
    categories.append(CategoryScore(
        key="keyword_coverage", label=weights.label("keyword_coverage"),
        score=kw_score, weight=weights.weight("keyword_coverage"),
        rationale="Fraction of salient posting terms present anywhere in the resume.",
        details=kw_details,
    ))

    ats_score = 100.0
    ats_details: Dict[str, Any] = {}
    ats_issues: List[Any] = []
    if ats_result is not None:
        ats_score = float(getattr(ats_result, "score", 100.0))
        ats_issues = list(getattr(ats_result, "issues", []) or [])
        ats_details = dict(getattr(ats_result, "details", {}) or {})
    categories.append(CategoryScore(
        key="ats_readability", label=weights.label("ats_readability"),
        score=ats_score, weight=weights.weight("ats_readability"),
        rationale="Machine-readability of the document: sections, contacts, dates, layout.",
        details=ats_details,
    ))
    report.ats_issues = ats_issues

    # Integrity penalty.  Severity tiers are capped so that a long tail of
    # low-confidence notes can never swamp the score, and only *contradicted*
    # claims (high severity) carry real weight.
    high_findings = [f for f in claim_findings if f.get("severity") == "high"]
    low_findings = [f for f in claim_findings if f.get("severity") != "high"]
    high_cap = float(weights.gates.get("high_claim_cap", 60.0))
    low_cap = float(weights.gates.get("low_claim_cap", 24.0))
    high_penalty = min(len(high_findings) * 18.0, high_cap)
    low_penalty = min(len(low_findings) * 2.0, low_cap)
    penalty = high_penalty + low_penalty
    integrity_score = max(0.0, 100.0 - penalty)
    categories.append(CategoryScore(
        key="claim_integrity", label=weights.label("claim_integrity"),
        score=integrity_score, weight=weights.weight("claim_integrity"),
        rationale="Resume claims that the documented project evidence does not support.",
        details={
            "findings": claim_findings,
            "penalty_points": round(penalty, 1),
            "penalty_breakdown": {
                "contradicted_claims": len(high_findings),
                "undocumented_mentions": len(low_findings),
                "high_penalty": high_penalty,
                "low_penalty": low_penalty,
            },
            # Verbatim documentation warnings: advisory only, never penalised,
            # because mechanical matching of these phrases produces false hits.
            "advisories": claims_to_avoid_advisories(evidence),
        },
    ))

    report.categories = categories

    raw_overall = sum(c.contribution for c in categories)
    report.raw_overall = raw_overall

    # 5. Hard gates. Gate *evaluations* are always recorded so the user can see
    #    the reason; only a gate that actually lowers the score is described as
    #    a cap. The uncapped weighted total is reported either way.
    overall = raw_overall
    req_cat = next(c for c in categories if c.key == "required_skills")
    req_threshold = float(weights.gates.get("required_skills_floor", 55.0))
    if req_skills and req_cat.score < req_threshold:
        cap = float(weights.gates.get("missing_required_cap", 58.0))
        missing_count = sum(1 for s in req_skills if s.status in (MISSING, UNSUPPORTED))
        note = (
            f"Required-skill coverage is {req_cat.score:.0f}/100, below the "
            f"{req_threshold:g} floor ({missing_count} of {len(req_skills)} mandatory "
            "skill(s) not evidenced)."
        )
        if cap < overall:
            overall = cap
            gates_applied.append(note + f" Overall capped at {cap:g}.")
            gate_factors.append(cap)
        else:
            gates_applied.append(
                note + f" No cap needed: the weighted total {overall:.1f} is already below {cap:g}."
            )
    if edu_gate:
        cap = float(weights.gates.get("ineligible_cap", 40.0))
        if cap < overall:
            overall = cap
            gates_applied.append(f"Capped at {cap:g}: {edu_gate}")
            gate_factors.append(cap)
        else:
            gates_applied.append(
                f"Eligibility gate triggered ({edu_gate}) but no cap was needed: "
                f"the weighted total {overall:.1f} is already below {cap:g}."
            )
    if doc.extraction_warnings:
        hard = [w for w in doc.extraction_warnings if "No recognisable resume sections" in w
                or "Very little text" in w]
        if hard:
            cap = float(weights.gates.get("parse_failure_cap", 50.0))
            note = f"Resume text extraction was unreliable: {hard[0]}"
            if cap < overall:
                overall = cap
                gates_applied.append(f"{note} Overall capped at {cap:g}.")
            else:
                gates_applied.append(
                    f"{note} No cap needed: the weighted total {overall:.1f} is already "
                    f"below {cap:g}, but treat every finding below as low confidence."
                )

    report.overall = max(0.0, min(100.0, overall))
    report.gates_applied = gates_applied

    # 6. Confidence.
    notes: List[str] = []
    confidence = "high"
    if doc.extraction_warnings:
        confidence = "low" if any("No recognisable" in w or "Very little text" in w
                                  for w in doc.extraction_warnings) else "medium"
        notes.extend(doc.extraction_warnings)
    if not req_skills:
        confidence = "low" if confidence != "low" else confidence
        notes.append("No required skills were detected, so required-skill coverage is not meaningful.")
    if spec.warnings:
        notes.extend(spec.warnings)
    if len(spec.responsibilities) == 0:
        notes.append("No responsibilities were parsed, so responsibility alignment is a neutral score.")
    if not evidence.projects:
        confidence = "low"
        notes.append("The project evidence base is empty, so claim checking was skipped.")
    report.confidence = confidence
    report.confidence_notes = notes

    # 7. Actions.
    evidence_gaps = missing_evidence_skills(
        doc, evidence, matcher,
        list(spec.required_skills) + list(spec.preferred_skills),
    )
    report.actions = _build_actions(
        skills, responsibilities, doc, evidence_gaps, claim_findings, ats_issues
    )
    return report


_STATUS_RANK = {MATCHED: 3, LISTED_ONLY: 2, PARTIAL: 1, MISSING: 0, UNSUPPORTED: 0}


def explain_regression(
    before: ScoreReport,
    after: ScoreReport,
) -> List[ActionItem]:
    """Explain (and offer a fix for) any evidence lost by trimming the resume.

    Reducing a multi-project master to a one-page tailored resume genuinely
    removes evidence. Reporting the drop without saying *which* claim lost its
    support would be useless, so every downgrade becomes a concrete action.
    """
    actions: List[ActionItem] = []
    before_map = {s.skill: s for s in before.skills}

    for skill, prior in before_map.items():
        now = next((s for s in after.skills if s.skill == skill), None)
        if now is None:
            continue
        if _STATUS_RANK.get(now.status, 0) >= _STATUS_RANK.get(prior.status, 0):
            continue
        owners = sorted({
            p.display_name for p in before.projects
            if skill in set(p.tech_overlap)
        })
        actions.append(
            ActionItem(
                priority=1 if prior.status == MATCHED and prior.importance == IMPORTANCE_REQUIRED else 2,
                title=f"Evidence lost for {skill}: {prior.status} -> {now.status}",
                detail=(
                    f"'{skill}' was project-evidenced before tailoring"
                    + (f" (via {', '.join(owners)})" if owners else "")
                    + ". Trimming to the selected projects removed that support. Either keep the "
                    "project that proved it, or add the skill to the Technical Skills list — but "
                    "only if it is genuinely true."
                ),
                category="tailoring_tradeoff",
                impact="high" if prior.importance == IMPORTANCE_REQUIRED else "medium",
            )
        )

    delta = after.overall - before.overall
    if delta < -0.5:
        actions.append(
            ActionItem(
                priority=1,
                title=f"Tailoring reduced the estimated match by {abs(delta):.1f} points",
                detail=(
                    "The one-page tailored resume evidences fewer skills than the master because "
                    "only the selected projects are kept. That is the expected trade-off, and the "
                    "one-page version is the one that gets submitted. To close the gap, move the "
                    "lost skills into the Technical Skills list or add one short evidence bullet "
                    "to a kept project."
                ),
                category="tailoring_tradeoff",
                impact="high",
            )
        )
    return actions
