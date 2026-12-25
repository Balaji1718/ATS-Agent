"""Regression test separating missing runtime evidence from synthetic test fixtures."""

from __future__ import annotations

from pathlib import Path

from ats.config import ProjectEvidence


def test_missing_runtime_evidence_returns_empty_list(tmp_path: Path) -> None:
    """When user-provisioned evidence_base.yaml is absent, ProjectEvidence.load() is empty."""
    missing_path = tmp_path / "data" / "projects" / "evidence_base.yaml"
    loaded = ProjectEvidence.load(missing_path)
    assert loaded.projects == []
    assert loaded.raw == {}


def test_synthetic_test_fixture_is_separate_from_runtime_load(config) -> None:
    """The session test config provides synthetic fixtures without fabricating runtime YAML."""
    assert len(config.evidence.projects) == 5
