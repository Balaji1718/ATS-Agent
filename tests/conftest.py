"""Shared pytest fixtures."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

from ats.config import AppConfig  # noqa: E402
from ats.jd_parse import parse_job_description  # noqa: E402
from ats.pipeline import analyse  # noqa: E402
from ats.skills import SkillMatcher  # noqa: E402

MASTER = REPO / "templates" / "master_resume.tex"
FIXTURES = Path(__file__).resolve().parent / "fixtures"


@pytest.fixture(scope="session")
def config() -> AppConfig:
    return AppConfig.load()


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
