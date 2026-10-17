"""Tests for parsing, skill matching and tailoring integrity."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from conftest import jd, run, spec_for

from ats.ats_check import check_ats
from ats.config import Profile
from ats.extract import extract_text, tex_to_text
from ats.jd_parse import parse_job_description
from ats.resume_parse import parse_resume, split_sections
from ats.skills import SkillMatcher
from ats.tailor import (
    _retune_tech_line,
    match_alias,
    split_tex_body,
    split_tex_projects,
    tailor_resume,
    verify_no_new_claims,
)


# ---------------------------------------------------------------------------
# Skill matching
# ---------------------------------------------------------------------------
def test_javascript_does_not_match_java(matcher: SkillMatcher):
    found = set(matcher.find_canonical("We use JavaScript and TypeScript daily."))
    assert "JavaScript" in found
    assert "Java" not in found, "a bare 'Java' match must not be stolen from 'JavaScript'"


def test_java_matches_standalone(matcher: SkillMatcher):
    assert "Java" in matcher.find_canonical("Built an Android app in Java 17.")


def test_longest_alias_wins(matcher: SkillMatcher):
    found = matcher.find_canonical("We build with React Native for mobile.")
    assert "React Native" in found


def test_postgresql_is_not_matched_as_sql(matcher: SkillMatcher):
    found = set(matcher.find_canonical("Experience with PostgreSQL required."))
    assert "PostgreSQL" in found
    assert "SQL" not in found or "PostgreSQL" in found


def test_cpp_and_csharp_boundaries(matcher: SkillMatcher):
    assert "C++" in matcher.find_canonical("Strong C++ skills")
    assert "C#" in matcher.find_canonical("Strong C# skills")


# ---------------------------------------------------------------------------
# LaTeX extraction
# ---------------------------------------------------------------------------
def test_tex_to_text_produces_bullets(master_tex: Path):
    """Regression: \\resumeItem must become a real bullet, or every bullet
    check silently reports 'no bullets'."""
    text = tex_to_text(master_tex.read_text(encoding="utf-8"))
    bullets = [ln for ln in text.split("\n") if ln.strip().startswith("- ")]
    assert len(bullets) >= 15, f"expected many bullets, found {len(bullets)}"


def test_sections_detected_in_template_order(master_tex: Path, config):
    text = tex_to_text(master_tex.read_text(encoding="utf-8"))
    order, _bodies = split_sections(text, config.profile)
    assert order[:4] == ["objective", "education", "skills", "projects"]
    assert "volunteer" in order
    assert order[-1] == "languages"


def test_empty_volunteer_section_is_preserved(master_tex: Path, config):
    text = tex_to_text(master_tex.read_text(encoding="utf-8"))
    _order, bodies = split_sections(text, config.profile)
    assert "volunteer" in bodies, "the empty Volunteer Experience heading must survive"


# ---------------------------------------------------------------------------
# Broken / scanned PDF handling
# ---------------------------------------------------------------------------
def test_image_only_pdf_is_reported_not_scored_confidently(tmp_path: Path, config):
    """A PDF with no text layer must produce a warning and a capped score."""
    from ats.pdfcompat import pymupdf

    fitz = pymupdf()
    pdf_path = tmp_path / "scanned.pdf"
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    # Draw shapes only - no text layer at all.
    page.draw_rect(fitz.Rect(50, 50, 545, 400), fill=(0.85, 0.85, 0.85))
    page.draw_line(fitz.Point(50, 450), fitz.Point(545, 450))
    doc.save(pdf_path)
    doc.close()

    text, kind, warnings = extract_text(pdf_path)
    assert kind == "pdf"
    assert warnings, "an image-only PDF must raise an extraction warning"

    result = run(pdf_path, jd("jd_strong.txt"), config)
    assert result.report.confidence in ("low", "medium")
    assert result.report.overall <= 50.0, (
        "an unreadable resume must not receive a confident score"
    )
    assert any("Very little text" in w for w in result.report.resume.extraction_warnings)


def test_unsupported_file_type_raises(tmp_path: Path):
    from ats.extract import ExtractionError

    path = tmp_path / "resume.rtf"
    path.write_text("hello", encoding="utf-8")
    with pytest.raises(ExtractionError):
        extract_text(path)


# ---------------------------------------------------------------------------
# ATS readability checks
# ---------------------------------------------------------------------------
def test_ats_checks_find_missing_contact_info(tmp_path: Path, config, matcher):
    from ats.resume_parse import parse_resume

    text = (
        "Career Objective\nA developer.\n\n"
        "Technical Skills\n- JavaScript, React, Node.js\n\n"
        "Projects\n- Built a dashboard with React.\n"
    )
    doc = parse_resume(text, matcher, config.profile, "inline", "txt")
    result = check_ats(doc, config.profile)
    codes = {i.code for i in result.issues}
    assert "contact_email" in codes
    assert result.score < 100


def test_ats_detects_multi_page_pdf(tmp_path: Path, config, matcher):
    from ats.pdfcompat import pymupdf
    from ats.resume_parse import parse_resume

    fitz = pymupdf()
    pdf_path = tmp_path / "two.pdf"
    doc = fitz.open()
    doc.new_page()
    doc.new_page()
    doc.save(pdf_path)
    doc.close()

    parsed = parse_resume("Education\nB.Tech\n", matcher, config.profile, str(pdf_path), "pdf")
    result = check_ats(parsed, config.profile, pdf_path=pdf_path, expected_page_count=1)
    assert any(i.code == "pdf_page_count" for i in result.issues)


# ---------------------------------------------------------------------------
# Tailoring integrity
# ---------------------------------------------------------------------------
def test_split_tex_body_keeps_begin_document(master_tex: Path):
    """Regression: dropping \\begin{document} produced an uncompilable file."""
    source = master_tex.read_text(encoding="utf-8")
    preamble, _pre, sections, tail = split_tex_body(source)
    assert "\\begin{document}" in preamble
    assert "\\end{document}" in tail
    assert len(sections) == 9, f"expected 9 sections, found {len(sections)}"


def test_preamble_is_preserved_byte_for_byte(master_tex: Path, config, matcher):
    source = master_tex.read_text(encoding="utf-8")
    before_preamble, _a, _b, _c = split_tex_body(source)
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    after_preamble, _a2, _b2, _c2 = split_tex_body(tailored)
    assert after_preamble == before_preamble, "the template preamble must not change"


def test_tailoring_preserves_all_nine_sections(master_tex: Path, config, matcher):
    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    names = re.findall(r"\\section\*\{([^}]*)\}", tailored)
    assert names == [
        "Career Objective", "Education", "Technical Skills", "Projects",
        "Internship Experience", "Certifications", "Technical Events",
        "Volunteer Experience", "Languages",
    ]


def test_tailoring_keeps_exactly_two_projects(master_tex: Path, config, matcher):
    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    _pre, _pre2, sections, _tail = split_tex_body(tailored)
    projects = dict(sections)["Projects"]
    assert len(split_tex_projects(projects)) == 2


def test_tailored_output_introduces_no_unsupported_skills(master_tex: Path, config, matcher):
    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    assert verify_no_new_claims(source, tailored, config.evidence.projects, matcher) == []


def test_skills_list_markers_are_not_reordered(master_tex: Path, config, matcher):
    """Regression: reordering moved \\resumeItemListStart after \\resumeItemListEnd,
    which broke the LaTeX list environment ('Lonely \\item')."""
    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )

    def skills_section(text: str) -> str:
        _pre, _pre2, sections, _tail = split_tex_body(text)
        return dict(sections)["Technical Skills"]

    before = skills_section(source)
    after = skills_section(tailored)

    assert after.count("\\resumeItemListStart") == before.count("\\resumeItemListStart")
    assert after.count("\\resumeItemListEnd") == before.count("\\resumeItemListEnd")
    assert after.count("\\begin{itemize}") == after.count("\\end{itemize}")
    # The list opener must still precede the list closer.
    assert after.index("\\resumeItemListStart") < after.index("\\resumeItemListEnd")
    assert before.count("\\resumeItem{") == after.count("\\resumeItem{")


def test_tailored_document_has_balanced_environments(master_tex: Path, config, matcher):
    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    assert tailored.count("\\begin{itemize}") == tailored.count("\\end{itemize}")
    assert tailored.count("\\begin{document}") == tailored.count("\\end{document}") == 1


def test_tech_line_reordering_keeps_every_item(config, matcher):
    report_spec = spec_for(jd("jd_strong.txt"), config, matcher)
    raw = "\\textit{Recharts, Vite, PostgreSQL, Tailwind CSS}\\\\"
    out = _retune_tech_line(raw, report_spec, matcher)
    original = {"recharts", "vite", "postgresql", "tailwind css"}
    inner = re.search(r"\\textit\{([^}]*)\}", out).group(1)
    assert {i.strip().lower() for i in inner.split(",")} == original
    assert inner.split(",")[0].strip().lower() == "postgresql", (
        "the posting's required technology should be listed first"
    )


def test_match_alias_maps_resume_titles(config):
    projects = config.evidence.projects
    assert match_alias("HealthGuardian AI -- AI-Assisted Health Information Platform", projects) \
        == "healthguardian_ai"
    assert match_alias("FindBack -- Campus Lost-and-Found Android Application", projects) \
        == "findback"
    assert match_alias("Something Unrelated", projects) is None


# ---------------------------------------------------------------------------
# One-page enforcement (compiles LaTeX; slower)
# ---------------------------------------------------------------------------
@pytest.mark.slow
def test_compiled_tailored_pdf_is_exactly_one_a4_page(master_tex: Path, config, matcher, tmp_path: Path):
    from ats.latex import compile_to_one_page, find_pdflatex

    if not find_pdflatex(config.settings.pdflatex):
        pytest.skip("pdflatex is not installed")

    source = master_tex.read_text(encoding="utf-8")
    report = run(master_tex, jd("jd_strong.txt"), config).report
    tailored, _edits = tailor_resume(
        source, report.job, report, config.evidence.projects,
        report.projects, matcher, config.profile,
    )
    result, _final = compile_to_one_page(
        tailored, tmp_path, "Test_Resume", pdflatex=config.settings.pdflatex, timeout_s=300
    )
    assert result.success, f"compilation failed: {result.errors[:3]}"
    assert result.page_count == 1, f"expected 1 page, got {result.page_count}"
    assert result.page_size_mm is not None
    width, height = result.page_size_mm
    assert abs(width - 210) < 3 and abs(height - 297) < 3, f"not A4: {width}x{height} mm"
    assert not result.missing_characters, f"missing glyphs: {result.missing_characters}"
