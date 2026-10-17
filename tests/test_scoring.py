"""Scoring-engine tests.

These pin the behaviours that matter most: the score must separate dimensions,
must never treat a preferred technology as mandatory, and must not be fooled by
keyword repetition.
"""

from __future__ import annotations

import pytest

from conftest import jd, run, spec_for

from ats.config import Weights
from ats.models import (
    IMPORTANCE_OPTIONAL,
    IMPORTANCE_PREFERRED,
    IMPORTANCE_REQUIRED,
    LISTED_ONLY,
    MATCHED,
    MISSING,
)


# ---------------------------------------------------------------------------
# Ordering: strong > moderate > poor
# ---------------------------------------------------------------------------
def test_score_ordering_strong_moderate_poor(config, master_tex):
    strong = run(master_tex, jd("jd_strong.txt"), config).report
    moderate = run(master_tex, jd("jd_moderate.txt"), config).report
    poor = run(master_tex, jd("jd_poor.txt"), config).report

    assert strong.overall > moderate.overall > poor.overall, (
        f"expected strong > moderate > poor, got "
        f"{strong.overall:.1f} / {moderate.overall:.1f} / {poor.overall:.1f}"
    )


def test_poor_match_is_not_flattering(config, master_tex):
    poor = run(master_tex, jd("jd_poor.txt"), config).report
    assert poor.overall < 45, (
        f"an ML-engineer role is a poor fit for this profile, but scored {poor.overall:.1f}"
    )


def test_strong_match_is_not_perfect(config, master_tex):
    """A high score must still be believable: no resume matches a posting fully."""
    strong = run(master_tex, jd("jd_strong.txt"), config).report
    assert 50 <= strong.overall <= 92, f"implausible strong score {strong.overall:.1f}"


# ---------------------------------------------------------------------------
# Missing mandatory technology -> hard gate, disclosed
# ---------------------------------------------------------------------------
def test_missing_mandatory_technology_is_flagged_and_capped(config, master_tex):
    report = run(master_tex, jd("jd_missing_mandatory.txt"), config).report
    gates = Weights.load().gates
    assert any("Required-skill coverage" in g for g in report.gates_applied), (
        "a missing mandatory stack must be surfaced in the gate notes"
    )
    assert report.overall <= gates["missing_required_cap"] + 0.01
    required = report.category("required_skills")
    assert required is not None
    assert required.score < gates["required_skills_floor"]


def test_gate_caps_a_score_that_would_otherwise_exceed_it(config, master_tex):
    """Regression: the cap must actually bind when other dimensions are strong."""
    report = run(master_tex, jd("jd_gate_binding.txt"), config).report
    cap = Weights.load().gates["missing_required_cap"]
    assert report.raw_overall > cap, (
        f"fixture no longer exercises the gate (raw={report.raw_overall:.1f} <= cap={cap})"
    )
    assert report.overall == pytest.approx(cap, abs=0.01)
    assert any("capped" in g.lower() for g in report.gates_applied)
    assert report.raw_overall > report.overall, "the uncapped total must be reported too"


def test_missing_mandatory_skills_are_named(config, master_tex):
    report = run(master_tex, jd("jd_missing_mandatory.txt"), config).report
    missing = {s.skill for s in report.skills if s.status == MISSING}
    assert {"Spring Boot", "Kubernetes", "AWS"} & missing, (
        f"expected the mandatory stack to be reported missing, got {missing}"
    )


# ---------------------------------------------------------------------------
# Eligibility exclusion -> gate
# ---------------------------------------------------------------------------
def test_graduation_batch_exclusion_applies_gate(config, master_tex):
    report = run(master_tex, jd("jd_ineligible_grad.txt"), config).report
    assert any("Graduation year" in g for g in report.gates_applied), (
        f"expected an eligibility cap, got {report.gates_applied}"
    )
    cap = Weights.load().gates["ineligible_cap"]
    assert report.overall <= cap + 0.01


def test_graduation_batch_inside_window_does_not_gate(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    assert not any("Graduation year" in g for g in report.gates_applied)
    education = report.category("education_eligibility")
    assert education is not None and education.score == pytest.approx(100.0)


# ---------------------------------------------------------------------------
# Preferred / optional must never be scored as mandatory
# ---------------------------------------------------------------------------
def test_many_optional_technologies_do_not_gate(config, master_tex):
    report = run(master_tex, jd("jd_many_optional.txt"), config).report
    assert not any("required-skill coverage" in g for g in report.gates_applied), (
        "a long nice-to-have list must not cap the score"
    )
    required_names = {s.skill for s in report.skills if s.importance == IMPORTANCE_REQUIRED}
    assert "Redux" not in required_names
    assert "Webpack" not in required_names
    assert "Terraform" not in required_names
    assert "Storybook" not in required_names


def test_optional_skills_are_labelled_optional(config, matcher):
    spec = spec_for(jd("jd_strong.txt"), config, matcher)
    assert "Docker" in spec.preferred_skills
    assert "Docker" not in spec.required_skills
    assert "Node.js" in spec.required_skills


def test_technology_stated_as_required_wins_over_incidental_mention(config, matcher):
    """Regression: a skill named in a requirement AND in a duty must stay required."""
    spec = spec_for(jd("jd_strong.txt"), config, matcher)
    for skill in ("Node.js", "Express.js", "PostgreSQL"):
        assert skill in spec.required_skills, (
            f"{skill} is explicitly required in the posting but classified as "
            f"{'preferred' if skill in spec.preferred_skills else 'absent'}"
        )
        assert skill not in spec.preferred_skills


# ---------------------------------------------------------------------------
# Repetition is not proficiency
# ---------------------------------------------------------------------------
def test_keyword_repetition_does_not_raise_the_score(config, master_tex):
    base = jd("jd_strong.txt")
    padded = base + "\n\n" + ("Docker " * 120)
    plain = run(master_tex, base, config).report
    repeated = run(master_tex, padded, config).report

    plain_kw = plain.category("keyword_coverage")
    repeated_kw = repeated.category("keyword_coverage")
    assert plain_kw and repeated_kw
    assert repeated_kw.score <= plain_kw.score + 0.01, (
        "repeating a keyword must never increase keyword coverage"
    )


def test_repeated_skills_do_not_inflate_required_coverage(config, master_tex):
    base = jd("jd_strong.txt")
    padded = base.replace("Node.js", "Node.js Node.js Node.js Node.js")
    plain = run(master_tex, base, config).report
    repeated = run(master_tex, padded, config).report
    plain_cat = plain.category("required_skills")
    repeated_cat = repeated.category("required_skills")
    assert plain_cat and repeated_cat
    assert repeated_cat.score == pytest.approx(plain_cat.score, abs=0.01)


# ---------------------------------------------------------------------------
# Skills listed without project evidence
# ---------------------------------------------------------------------------
def test_listed_only_skills_score_less_than_evidenced_ones(config):
    from pathlib import Path

    resume = Path(__file__).resolve().parent / "fixtures" / "resume_skills_only.tex"
    report = run(resume, jd("jd_missing_mandatory.txt"), config).report
    by_skill = {s.skill: s for s in report.skills}

    # AWS/Kubernetes/Docker are listed in the skills section only -> listed_only.
    for skill in ("AWS", "Kubernetes", "Terraform", "Apache Kafka"):
        entry = by_skill.get(skill)
        assert entry is not None, f"{skill} was listed on the resume but not classified"
        assert entry.status == LISTED_ONLY, (
            f"{skill} has no project evidence but was classified {entry.status}"
        )
        assert entry.credit < 1.0

    # Spring Boot is not present at all -> missing.
    assert by_skill["Spring Boot"].status == MISSING


def test_listed_only_is_reported_separately(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    listed = [s for s in report.skills if s.status == LISTED_ONLY]
    assert listed, "the master resume lists skills with no project evidence"
    for entry in listed:
        assert "project" not in entry.surfaces and "experience" not in entry.surfaces


# ---------------------------------------------------------------------------
# Explainability contract
# ---------------------------------------------------------------------------
def test_every_dimension_is_reported_with_a_weight(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    weights = Weights.load()
    assert len(report.categories) == len(weights.weights)
    for category in report.categories:
        assert category.rationale, f"{category.key} has no rationale"
        assert category.weight == weights.weights[category.key]

    # The overall must equal the sum of weighted contributions.
    total = sum(c.contribution for c in report.categories)
    assert report.raw_overall == pytest.approx(total, abs=0.01)


def test_weights_sum_to_one_hundred():
    assert sum(Weights.load().weights.values()) == pytest.approx(100.0)


def test_report_declares_it_is_not_a_real_ats_score(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    payload = report.to_dict()
    disclaimer = payload["disclaimer"].lower()
    assert "not" in disclaimer and "employer ats" in disclaimer


def test_skill_context_records_the_justifying_jd_line(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    docker = next(s for s in report.skills if s.skill == "Docker")
    assert docker.jd_context, "each classified skill must cite the JD line that decided it"
    assert "docker" in docker.jd_context.lower()


# ---------------------------------------------------------------------------
# Project selection
# ---------------------------------------------------------------------------
def test_two_projects_selected_and_ranking_is_explained(config, master_tex):
    report = run(master_tex, jd("jd_strong.txt"), config).report
    selected = [p for p in report.projects if p.selected]
    assert len(selected) == 2
    assert len(report.projects) == 5, "all documented projects should be scored and shown"
    for project in selected:
        assert project.reasons


def test_project_selection_prefers_required_skill_coverage(config, master_tex):
    """The Postgres-requiring backend posting must keep the project that proves it."""
    report = run(master_tex, jd("jd_strong.txt"), config).report
    selected = [p for p in report.projects if p.selected]
    covered = {s for p in selected for s in p.tech_overlap}
    assert "PostgreSQL" in covered, (
        "PostgreSQL is mandatory here and only one project documents it; "
        f"selection returned {[p.display_name for p in selected]}"
    )
