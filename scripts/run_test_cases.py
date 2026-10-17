"""Run the eight required test scenarios and print the evidence.

Each case carries a hand-written expectation so the engine's output can be
compared with a manually reasoned assessment, as the brief requires.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path
from typing import List, Optional, Tuple

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

from ats.config import AppConfig
from ats.extract import extract_text
from ats.pipeline import analyse
from ats.pdfcompat import pymupdf

MASTER = REPO / "templates" / "master_resume.tex"
SKILLS_ONLY = REPO / "tests" / "fixtures" / "resume_skills_only.tex"
FIX = REPO / "tests" / "fixtures"


def make_scanned_pdf(path: Path) -> None:
    """A PDF with shapes but no text layer - the classic broken-parse case."""
    fitz = pymupdf()
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.draw_rect(fitz.Rect(50, 50, 545, 300), fill=(0.9, 0.9, 0.9))
    for i in range(12):
        page.draw_line(fitz.Point(60, 340 + i * 18), fitz.Point(535 - i * 9, 340 + i * 18))
    doc.save(path)
    doc.close()


def jd(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def main() -> int:
    config = AppConfig.load()
    tmp = Path(tempfile.mkdtemp(prefix="ats-cases-"))
    scanned = tmp / "scanned_resume.pdf"
    make_scanned_pdf(scanned)

    rows: List[Tuple[str, str, float, str, str]] = []

    cases = [
        ("1. Strong match", MASTER, "jd_strong.txt", "high 60-90"),
        ("2. Moderate match", MASTER, "jd_moderate.txt", "mid 40-65"),
        ("3. Poor match", MASTER, "jd_poor.txt", "low < 40"),
        ("4. Missing mandatory tech", MASTER, "jd_missing_mandatory.txt", "capped at 58"),
        ("5. Graduation batch excludes", MASTER, "jd_ineligible_grad.txt", "capped at 40"),
        ("6. Broken / scanned PDF text", scanned, "jd_strong.txt", "unreliable, capped at 50"),
        ("7. Skills listed, no evidence", SKILLS_ONLY, "jd_missing_mandatory.txt", "mostly listed_only"),
        ("8. Many optional technologies", MASTER, "jd_many_optional.txt", "no cap, few required"),
    ]

    print("=" * 104)
    print("REQUIRED TEST SCENARIOS")
    print("=" * 104)
    print(f"{'Case':<32}{'Overall':>8}{'Raw':>7}  {'Gates':<34}{'Conf':<7}")
    print("-" * 104)

    for label, resume, jd_name, expectation in cases:
        result = analyse(resume, jd(jd_name), config, top_n=2)
        report = result.report
        gate = report.gates_applied[0][:32] + ".." if report.gates_applied else "-"
        print(f"{label:<32}{report.overall:>8.1f}{report.raw_overall:>7.1f}  {gate:<34}{report.confidence:<7}")
        rows.append((label, expectation, report.overall, report.confidence, jd_name))

    print()
    print("=" * 104)
    print("DETAIL")
    print("=" * 104)

    for label, resume, jd_name, expectation in cases:
        result = analyse(resume, jd(jd_name), config, top_n=2)
        report = result.report
        required = report.category("required_skills")
        print(f"\n### {label}  (expected: {expectation})")
        print(f"    overall={report.overall:.1f}  raw={report.raw_overall:.1f}  "
              f"confidence={report.confidence}")
        print(f"    role family     : {report.job.role_family}")
        print(f"    required skills : {report.job.required_skills}")
        print(f"    preferred       : {report.job.preferred_skills}")
        if required:
            print(f"    required coverage: {required.score:.1f}/100")
        if report.gates_applied:
            for gate in report.gates_applied:
                print(f"    GATE: {gate}")
        selected = [p.display_name.split(" --")[0] for p in report.projects if p.selected]
        print(f"    projects chosen : {selected}")
        missing = [s.skill for s in report.skills
                   if s.importance == "required" and s.status == "missing"]
        listed = [s.skill for s in report.skills if s.status == "listed_only"]
        if missing:
            print(f"    missing required: {missing}")
        if listed:
            print(f"    listed only     : {listed}")
        if report.resume.extraction_warnings:
            print(f"    extraction warns: {report.resume.extraction_warnings[0][:88]}")

    # --- repetition check --------------------------------------------------
    print()
    print("=" * 104)
    print("REPETITION CHECK (does repeating a keyword raise the score?)")
    print("=" * 104)
    base = jd("jd_strong.txt")
    variants = {
        "baseline": base,
        "Docker x120 appended": base + "\n" + ("Docker " * 120),
        "Node.js repeated in place": base.replace("Node.js", "Node.js Node.js Node.js Node.js"),
        "every required term x20": base + "\n" + " ".join(
            ["Node.js Express.js PostgreSQL TypeScript Git GitHub"] * 20
        ),
    }
    reference = None
    for name, text in variants.items():
        report = analyse(MASTER, text, config, top_n=2).report
        kw = report.category("keyword_coverage")
        req = report.category("required_skills")
        if reference is None:
            reference = (report.overall, kw.score if kw else 0, req.score if req else 0)
        delta = report.overall - reference[0]
        print(f"  {name:<28} overall={report.overall:6.1f} ({delta:+.1f})  "
              f"keyword={kw.score if kw else 0:5.1f}  required={req.score if req else 0:5.1f}")

    # --- broken PDF detail -------------------------------------------------
    print()
    print("=" * 104)
    print("BROKEN PDF EXTRACTION DETAIL")
    print("=" * 104)
    text, kind, warnings = extract_text(scanned)
    print(f"  extracted characters : {len(text.strip())}")
    print(f"  warnings             : {warnings}")
    report = analyse(scanned, jd("jd_strong.txt"), config).report
    print(f"  reported confidence  : {report.confidence}")
    print(f"  overall (capped)      : {report.overall:.1f}")
    for note in report.confidence_notes[:3]:
        print(f"    note: {note[:96]}")

    print(f"\nTemporary fixtures in: {tmp}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
