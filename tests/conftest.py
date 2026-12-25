"""Shared pytest fixtures."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

from ats.config import AppConfig, ProjectEvidence  # noqa: E402
from ats.jd_parse import parse_job_description  # noqa: E402
from ats.pipeline import analyse  # noqa: E402
from ats.skills import SkillMatcher  # noqa: E402

MASTER = REPO / "templates" / "master_resume.tex"
FIXTURES = Path(__file__).resolve().parent / "fixtures"

_TEST_EVIDENCE_PROJECTS = [
    {
        "alias": "healthguardian_ai",
        "display_name": "HealthGuardian AI -- AI-Assisted Health Information Platform",
        "tech": ["React", "TypeScript", "Vite", "Tailwind CSS", "Node.js", "Express.js", "Firebase", "REST API"],
        "best_for_roles": ["backend", "fullstack"],
        "domain_keywords": ["REST API", "Node.js", "Express.js", "backend"],
        "evidence_bullets": [
            "Built preventive-health PWA with Node.js, Express.js, REST APIs, and multi-provider AI routing.",
            "Collaborated with frontend engineers to integrate APIs, wrote unit tests, and improved system reliability.",
        ],
    },
    {
        "alias": "skillbridge",
        "display_name": "SkillBridge -- Reciprocal Skill-Exchange Platform",
        "tech": ["React", "TypeScript", "Vite", "Tailwind CSS", "Firebase", "Express.js", "Groq"],
        "best_for_roles": ["fullstack"],
        "evidence_bullets": ["Implemented peer skill matching, session tracking, and email notifications."],
    },
    {
        "alias": "spendpilot",
        "display_name": "SpendPilot -- AI-Assisted Personal Finance Dashboard",
        "tech": ["React", "TypeScript", "Node.js", "Express.js", "Firebase", "Groq", "Recharts"],
        "best_for_roles": ["fullstack"],
        "evidence_bullets": ["Built personal expense tracking and analytics dashboard."],
    },
    {
        "alias": "breathsmart",
        "display_name": "BreathSmart -- Real-Time Air Quality Monitoring Dashboard",
        "tech": ["React", "Node.js", "Express.js", "PostgreSQL", "MongoDB", "Gemini", "REST API", "Redis"],
        "best_for_roles": ["backend", "fullstack"],
        "domain_keywords": ["PostgreSQL", "REST API", "Node.js", "Express.js", "backend", "database"],
        "evidence_bullets": [
            "Designed and optimized PostgreSQL schemas and queries and developed REST APIs using Node.js and Express.",
            "Wrote unit tests, participated in code reviews, and troubleshot production issues to improve system reliability.",
        ],
    },
    {
        "alias": "findback",
        "display_name": "FindBack -- Campus Lost-and-Found Android Application",
        "tech": ["Java", "Android", "Firebase"],
        "best_for_roles": ["mobile"],
        "evidence_bullets": ["Built Android campus lost-and-found app with Firebase Auth and Firestore."],
    },
]


@pytest.fixture(scope="session")
def config() -> AppConfig:
    cfg = AppConfig.load()
    if not cfg.evidence.projects:
        cfg.evidence = ProjectEvidence(projects=list(_TEST_EVIDENCE_PROJECTS))
    return cfg


@pytest.fixture(scope="session")
def matcher(config: AppConfig) -> SkillMatcher:
    return SkillMatcher(config.taxonomy)


@pytest.fixture(scope="session")
def master_tex() -> Path:
    assert MASTER.exists(), f"master template missing: {MASTER}"
    return MASTER


def jd(fixture_name: str) -> str:
    return (FIXTURES / fixture_name).read_text(encoding="utf-8")


def spec_for(text: str, config: AppConfig, matcher: SkillMatcher):
    return parse_job_description(text, matcher, config.taxonomy)


def run(resume: Path, jd_text: str, config: AppConfig, top_n: int = 2):
    return analyse(resume, jd_text, config, top_n=top_n)
