"""Data models for the local ATS resume agent.

Every score produced by this package is an *estimate* derived from transparent
rules.  It is deliberately NOT presented as an employer's real ATS score.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

# --------------------------------------------------------------------------
# Match-status vocabulary (one skill, one status)
# --------------------------------------------------------------------------
MATCHED = "matched"            # present in resume AND backed by project evidence
LISTED_ONLY = "listed_only"    # only in the skills list, no project evidence
PARTIAL = "partial"            # an adjacent/related technology is present
MISSING = "missing"            # absent from the resume
UNSUPPORTED = "unsupported"    # claimed in resume but contradicted by evidence base

STATUS_ORDER = [MATCHED, LISTED_ONLY, PARTIAL, MISSING, UNSUPPORTED]

# Credit awarded per status when scoring coverage (documented, configurable).
DEFAULT_STATUS_CREDIT = {
    MATCHED: 1.0,
    LISTED_ONLY: 0.6,
    PARTIAL: 0.35,
    MISSING: 0.0,
    UNSUPPORTED: 0.0,
}

IMPORTANCE_REQUIRED = "required"
IMPORTANCE_PREFERRED = "preferred"
IMPORTANCE_OPTIONAL = "optional"

# Weights used when several required skills are present but of differing emphasis.
DEFAULT_IMPORTANCE_WEIGHT = {
    IMPORTANCE_REQUIRED: 1.0,
    IMPORTANCE_PREFERRED: 0.45,
    IMPORTANCE_OPTIONAL: 0.2,
}


@dataclass
class SkillHit:
    """A skill observed in the resume and *where* it was observed."""

    skill: str
    surfaces: List[str] = field(default_factory=list)
    evidence: List[str] = field(default_factory=list)

    def add(self, surface: str, evidence: str = "") -> None:
        if surface and surface not in self.surfaces:
            self.surfaces.append(surface)
        if evidence and evidence not in self.evidence:
            self.evidence.append(evidence)

    @property
    def has_project_evidence(self) -> bool:
        return any(s in ("project", "experience", "internship") for s in self.surfaces)


@dataclass
class SkillAssessment:
    """The engine's verdict on one requested skill."""

    skill: str
    canonical: str
    importance: str = IMPORTANCE_REQUIRED
    status: str = MISSING
    credit: float = 0.0
    surfaces: List[str] = field(default_factory=list)
    evidence: List[str] = field(default_factory=list)
    related: List[str] = field(default_factory=list)
    note: str = ""
    jd_context: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "skill": self.skill,
            "canonical": self.canonical,
            "importance": self.importance,
            "status": self.status,
            "credit": round(self.credit, 3),
            "surfaces": self.surfaces,
            "evidence": self.evidence,
            "related": self.related,
            "note": self.note,
            "jd_context": self.jd_context,
        }


@dataclass
class CategoryScore:
    """One explainable scoring dimension."""

    key: str
    label: str
    score: float          # 0..100
    weight: float         # contribution to the 100-point overall
    rationale: str = ""
    details: Dict[str, Any] = field(default_factory=dict)

    @property
    def contribution(self) -> float:
        return self.score * self.weight / 100.0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "score": round(self.score, 1),
            "weight": self.weight,
            "contribution": round(self.contribution, 2),
            "rationale": self.rationale,
            "details": self.details,
        }


@dataclass
class ResponsibilityAlignment:
    """A single JD responsibility and how well the resume covers it."""

    text: str
    similarity: float = 0.0
    matched_bullets: List[str] = field(default_factory=list)
    covered: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return {
            "text": self.text,
            "similarity": round(self.similarity, 3),
            "matched_bullets": self.matched_bullets,
            "covered": self.covered,
        }


@dataclass
class ProjectRelevance:
    """Relevance of one documented project to the job description."""

    key: str
    display_name: str
    one_liner: str = ""
    relevance: float = 0.0
    tech_overlap: List[str] = field(default_factory=list)
    missing_tech: List[str] = field(default_factory=list)
    matched_keywords: List[str] = field(default_factory=list)
    reasons: List[str] = field(default_factory=list)
    selected: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return {
            "key": self.key,
            "display_name": self.display_name,
            "one_liner": self.one_liner,
            "relevance": round(self.relevance, 1),
            "tech_overlap": self.tech_overlap,
            "missing_tech": self.missing_tech,
            "matched_keywords": self.matched_keywords,
            "reasons": self.reasons,
            "selected": self.selected,
        }


@dataclass
class AtsIssue:
    """One ATS-readability / parsing finding."""

    code: str
    label: str
    severity: str            # "high" | "medium" | "low" | "info"
    message: str
    location: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "code": self.code,
            "label": self.label,
            "severity": self.severity,
            "message": self.message,
            "location": self.location,
        }


@dataclass
class ActionItem:
    """A prioritised, actionable edit."""

    priority: int
    title: str
    detail: str
    category: str
    impact: str = ""     # "high" | "medium" | "low"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "priority": self.priority,
            "title": self.title,
            "detail": self.detail,
            "category": self.category,
            "impact": self.impact,
        }


@dataclass
class JobSpec:
    """Structured view of a job description."""

    raw_text: str = ""
    title: str = ""
    company: str = ""
    required_skills: List[str] = field(default_factory=list)
    preferred_skills: List[str] = field(default_factory=list)
    optional_skills: List[str] = field(default_factory=list)
    responsibilities: List[str] = field(default_factory=list)
    keywords: List[str] = field(default_factory=list)
    min_experience_years: Optional[float] = None
    required_degree: str = ""
    grad_year_min: Optional[int] = None
    grad_year_max: Optional[int] = None
    eligibility_notes: List[str] = field(default_factory=list)
    role_family: str = ""
    warnings: List[str] = field(default_factory=list)
    # skill -> the exact JD lines that mention it (transparency for grading)
    skill_context: Dict[str, List[str]] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "title": self.title,
            "company": self.company,
            "required_skills": self.required_skills,
            "preferred_skills": self.preferred_skills,
            "optional_skills": self.optional_skills,
            "responsibilities": self.responsibilities,
            "keywords": self.keywords,
            "min_experience_years": self.min_experience_years,
            "required_degree": self.required_degree,
            "grad_year_min": self.grad_year_min,
            "grad_year_max": self.grad_year_max,
            "eligibility_notes": self.eligibility_notes,
            "role_family": self.role_family,
            "skill_context": self.skill_context,
            "warnings": self.warnings,
        }


@dataclass
class ResumeDoc:
    """Structured view of the candidate's resume."""

    source_path: str = ""
    source_kind: str = ""            # pdf | docx | tex | txt
    text: str = ""
    sections: List[str] = field(default_factory=list)
    section_bodies: Dict[str, str] = field(default_factory=dict)
    skills_by_category: Dict[str, List[str]] = field(default_factory=dict)
    all_skills: List[str] = field(default_factory=list)
    # surface -> skills seen there ("skills", "project", "experience", ...)
    surfaces: Dict[str, List[str]] = field(default_factory=dict)
    project_blocks: List[Dict[str, Any]] = field(default_factory=list)
    bullets: List[str] = field(default_factory=list)
    emails: List[str] = field(default_factory=list)
    phones: List[str] = field(default_factory=list)
    urls: List[str] = field(default_factory=list)
    years_mentioned: List[int] = field(default_factory=list)
    cgpa: Optional[float] = None
    grad_year: Optional[int] = None
    degree: str = ""
    experience_years: float = 0.0
    extraction_warnings: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "source_path": self.source_path,
            "source_kind": self.source_kind,
            "sections": self.sections,
            "skills_by_category": self.skills_by_category,
            "all_skills": self.all_skills,
            "projects": [p.get("title", "") for p in self.project_blocks],
            "bullets": len(self.bullets),
            "emails": self.emails,
            "phones": self.phones,
            "urls": self.urls,
            "cgpa": self.cgpa,
            "grad_year": self.grad_year,
            "degree": self.degree,
            "experience_years": self.experience_years,
            "extraction_warnings": self.extraction_warnings,
        }


@dataclass
class ScoreReport:
    """The complete, explainable analysis result."""

    job: JobSpec = field(default_factory=JobSpec)
    resume: ResumeDoc = field(default_factory=ResumeDoc)
    categories: List[CategoryScore] = field(default_factory=list)
    skills: List[SkillAssessment] = field(default_factory=list)
    responsibilities: List[ResponsibilityAlignment] = field(default_factory=list)
    projects: List[ProjectRelevance] = field(default_factory=list)
    ats_issues: List[AtsIssue] = field(default_factory=list)
    actions: List[ActionItem] = field(default_factory=list)
    overall: float = 0.0
    raw_overall: float = 0.0
    gates_applied: List[str] = field(default_factory=list)
    confidence: str = "medium"
    confidence_notes: List[str] = field(default_factory=list)
    engine_version: str = ""
    generated_at: str = ""

    # -- convenience views -------------------------------------------------
    def by_status(self, status: str) -> List[SkillAssessment]:
        return [s for s in self.skills if s.status == status]

    @property
    def required(self) -> List[SkillAssessment]:
        return [s for s in self.skills if s.importance == IMPORTANCE_REQUIRED]

    @property
    def preferred(self) -> List[SkillAssessment]:
        return [s for s in self.skills if s.importance == IMPORTANCE_PREFERRED]

    @property
    def optional(self) -> List[SkillAssessment]:
        return [s for s in self.skills if s.importance == IMPORTANCE_OPTIONAL]

    @property
    def selected_projects(self) -> List[ProjectRelevance]:
        return [p for p in self.projects if p.selected]

    def category(self, key: str) -> Optional[CategoryScore]:
        for c in self.categories:
            if c.key == key:
                return c
        return None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "engine_version": self.engine_version,
            "generated_at": self.generated_at,
            "overall_estimated_match": round(self.overall, 1),
            "raw_unweighted_score": round(self.raw_overall, 1),
            "gates_applied": self.gates_applied,
            "confidence": self.confidence,
            "confidence_notes": self.confidence_notes,
            "disclaimer": (
                "This is an independent, rule-based estimate, not an employer ATS score. "
                "It does not predict or guarantee shortlisting."
            ),
            "job": self.job.to_dict(),
            "resume": self.resume.to_dict(),
            "categories": [c.to_dict() for c in self.categories],
            "skills": [s.to_dict() for s in self.skills],
            "responsibilities": [r.to_dict() for r in self.responsibilities],
            "projects": [p.to_dict() for p in self.projects],
            "ats_issues": [i.to_dict() for i in self.ats_issues],
            "actions": [a.to_dict() for a in self.actions],
        }
