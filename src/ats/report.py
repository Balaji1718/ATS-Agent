"""Report rendering: machine-readable JSON and human-readable Markdown."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence

from .models import (
    IMPORTANCE_OPTIONAL,
    IMPORTANCE_PREFERRED,
    IMPORTANCE_REQUIRED,
    LISTED_ONLY,
    MATCHED,
    MISSING,
    PARTIAL,
    ScoreReport,
    UNSUPPORTED,
)

STATUS_LABEL = {
    MATCHED: "Matched (project-evidenced)",
    LISTED_ONLY: "Listed only (no project evidence)",
    PARTIAL: "Partial (related technology)",
    MISSING: "Missing",
    UNSUPPORTED: "Unsupported claim",
}

DISCLAIMER = (
    "**This is not an employer ATS score.** It is an independent, rule-based "
    "estimate built from the posting text and your resume. No ATS vendor's "
    "algorithm is reproduced here, and no score guarantees or predicts a "
    "shortlisting decision."
)


def write_json(report: ScoreReport, path: Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(report.to_dict(), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return path


def _table(headers: Sequence[str], rows: Sequence[Sequence[Any]]) -> str:
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join(["---"] * len(headers)) + "|"]
    for row in rows:
        cells = [str(c).replace("|", "\\|").replace("\n", " ") for c in row]
        out.append("| " + " | ".join(cells) + " |")
    return "\n".join(out)


def render_markdown(
    report: ScoreReport,
    edits: Optional[Sequence[Any]] = None,
    compile_result: Optional[Any] = None,
    baseline: Optional[ScoreReport] = None,
    artifact_paths: Optional[Dict[str, str]] = None,
    llm_notes: Optional[Sequence[str]] = None,
) -> str:
    job = report.job
    lines: List[str] = []
    add = lines.append

    title = job.title or "Untitled role"
    company = f" — {job.company}" if job.company else ""
    add(f"# ATS Analysis Report — {title}{company}")
    add("")
    add(f"- **Generated:** {report.generated_at}")
    add(f"- **Engine:** ats-resume-agent v{report.engine_version}")
    add(f"- **Resume source:** `{report.resume.source_path}` ({report.resume.source_kind})")
    add(f"- **Role family detected:** {job.role_family or 'general'}")
    add(f"- **Analysis confidence:** {report.confidence}")
    add("")

    add(f"## Overall estimated match: {report.overall:.1f} / 100")
    add("")
    add(DISCLAIMER)
    add("")
    if report.gates_applied:
        add("### Score caps applied")
        add("")
        for gate in report.gates_applied:
            add(f"- {gate}")
        add("")
        add(
            f"The uncapped weighted total was **{report.raw_overall:.1f}**; hard requirements "
            "reduced it to the figure above."
        )
        add("")

    # --- category table -------------------------------------------------
    add("## Dimension scores")
    add("")
    rows = [
        [
            c.label,
            f"{c.score:.1f}",
            f"{c.weight:g}",
            f"{c.contribution:.2f}",
            c.rationale,
        ]
        for c in report.categories
    ]
    add(_table(["Dimension", "Score /100", "Weight", "Points", "Why"], rows))
    add("")
    add(
        "The overall score is the sum of the *Points* column: each dimension score is "
        "multiplied by its weight and divided by 100. Weights are defined in "
        "`config/weights.yaml` and can be changed."
    )
    add("")

    # --- required skills ------------------------------------------------
    add("## Required skills")
    add("")
    _skill_table(add, report, IMPORTANCE_REQUIRED)

    add("## Preferred skills")
    add("")
    _skill_table(add, report, IMPORTANCE_PREFERRED)

    optional = report.optional
    if optional:
        add("## Optional / exposure areas")
        add("")
        add("These are *not* treated as mandatory and do not gate the score.")
        add("")
        _skill_table(add, report, IMPORTANCE_OPTIONAL)

    # --- listed-only / unsupported -------------------------------------
    listed_only = [s for s in report.skills if s.status == LISTED_ONLY]
    if listed_only:
        add("## Skills listed but not evidenced by a project")
        add("")
        add(
            "These appear on the resume but no project or internship bullet demonstrates "
            "them. Keyword repetition is not treated as proof of proficiency."
        )
        add("")
        for s in listed_only:
            add(f"- **{s.skill}** ({s.importance}) — {s.note}")
        add("")

    unsupported = [s for s in report.skills if s.status == UNSUPPORTED]
    integrity = report.category("claim_integrity")
    findings = (integrity.details.get("findings") if integrity else []) or []
    if unsupported or findings:
        add("## Unsupported claims and contradictions")
        add("")
        if unsupported:
            add("Claims that the project documentation does not verify:")
            add("")
            for s in unsupported:
                add(f"- **{s.skill}** — {s.note}")
            add("")
        if findings:
            add("All integrity findings:")
            add("")
            for finding in findings[:20]:
                add(
                    f"- `{finding.get('type')}` ({finding.get('severity')}): "
                    f"{finding.get('message')}"
                )
            add("")

    # --- projects -------------------------------------------------------
    if report.projects:
        add("## Project selection")
        add("")
        add(
            "Every documented project was scored against this posting. Relevance combines "
            "documentation-to-posting text similarity (45%), overlap with the requested "
            "skills (40%), and role-family fit (15%)."
        )
        add("")
        rows = []
        for p in report.projects:
            rows.append(
                [
                    ("**" + p.display_name + "**") if p.selected else p.display_name,
                    f"{p.relevance:.1f}",
                    "Yes" if p.selected else "No",
                    ", ".join(p.tech_overlap[:6]) or "—",
                ]
            )
        add(_table(["Project", "Relevance /100", "Selected", "Requested skills proven"], rows))
        add("")
        for p in report.projects:
            if p.selected:
                add(f"**Why {p.display_name}:** " + " ".join(p.reasons))
                add("")

    # --- responsibilities ----------------------------------------------
    if report.responsibilities:
        covered = sum(1 for r in report.responsibilities if r.covered)
        add(f"## Responsibility alignment ({covered}/{len(report.responsibilities)} covered)")
        add("")
        rows = []
        for r in report.responsibilities:
            rows.append(
                [
                    r.text[:150],
                    f"{r.similarity:.2f}",
                    "Yes" if r.covered else "No",
                ]
            )
        add(_table(["Stated responsibility", "Similarity", "Covered"], rows))
        add("")

    # --- ATS checks -----------------------------------------------------
    add("## ATS readability and parsing")
    add("")
    ats = report.category("ats_readability")
    if ats:
        add(f"Score: **{ats.score:.1f} / 100**")
        add("")
    if report.ats_issues:
        rows = [
            [i.severity, i.label, i.message]
            for i in sorted(
                report.ats_issues,
                key=lambda i: {"high": 0, "medium": 1, "low": 2, "info": 3}.get(i.severity, 4),
            )
        ]
        add(_table(["Severity", "Check", "Finding"], rows))
    else:
        add("No readability problems were detected.")
    add("")

    # --- actions --------------------------------------------------------
    add("## Recommended actions, in priority order")
    add("")
    if report.actions:
        for action in report.actions:
            add(f"{action.priority}. **{action.title}** ({action.impact} impact) — {action.detail}")
    else:
        add("No actionable gaps were found by the current rules.")
    add("")

    # --- edits ----------------------------------------------------------
    if edits:
        add("## Edits made to the tailored resume")
        add("")
        for i, edit in enumerate(edits, 1):
            data = edit.to_dict() if hasattr(edit, "to_dict") else dict(edit)
            add(f"### {i}. [{data.get('kind')}] {data.get('section')} — {data.get('summary')}")
            add("")
            if data.get("reason"):
                add(f"*Why:* {data['reason']}")
                add("")
            if data.get("before"):
                add("Before:")
                add("")
                add("```")
                add(str(data["before"]))
                add("```")
                add("")
            if data.get("after"):
                add("After:")
                add("")
                add("```")
                add(str(data["after"]))
                add("```")
                add("")

    # --- compile --------------------------------------------------------
    if compile_result is not None:
        data = (
            compile_result.to_dict()
            if hasattr(compile_result, "to_dict")
            else dict(compile_result)
        )
        add("## PDF validation")
        add("")
        add(f"- Compiled successfully: **{data.get('success')}**")
        add(f"- Page count: **{data.get('page_count')}**")
        add(f"- Page size (mm): {data.get('page_size_mm')}")
        add(f"- Spacing fit level applied: {data.get('fit_level')} (attempts: {data.get('attempts')})")
        add(f"- Overfull hboxes: {data.get('overfull_hboxes')}")
        add(f"- Underfull hboxes: {data.get('underfull_hboxes')}")
        if data.get("missing_characters"):
            add(f"- Missing glyphs: {data['missing_characters']}")
        if data.get("errors"):
            add("")
            add("**LaTeX errors:**")
            for err in data["errors"][:10]:
                add(f"- {err}")
        if data.get("warnings"):
            add("")
            add("**LaTeX warnings:**")
            for warn in data["warnings"][:10]:
                add(f"- {warn}")
        if data.get("notes"):
            add("")
            for note in data["notes"]:
                add(f"- {note}")
        add("")

    # --- baseline comparison -------------------------------------------
    if baseline is not None:
        add("## Comparison with the original resume")
        add("")
        delta = report.overall - baseline.overall
        add(f"Overall: **{baseline.overall:.1f} -> {report.overall:.1f}** ({delta:+.1f})")
        add("")
        rows = []
        base_map = {c.key: c for c in baseline.categories}
        for c in report.categories:
            old = base_map.get(c.key)
            if old is None:
                continue
            rows.append(
                [c.label, f"{old.score:.1f}", f"{c.score:.1f}", f"{c.score - old.score:+.1f}"]
            )
        add(_table(["Dimension", "Before", "After", "Change"], rows))
        add("")
        gained = [
            s.skill for s in report.skills
            if s.status in (MATCHED, LISTED_ONLY)
        ]
        lost = [
            s.skill for s in baseline.skills
            if s.status in (MATCHED, LISTED_ONLY)
        ]
        newly = sorted(set(gained) - set(lost))
        if newly:
            add("Newly covered by the tailored version: " + ", ".join(newly))
            add("")

    # --- artifacts ------------------------------------------------------
    if artifact_paths:
        add("## Files produced")
        add("")
        for label, path in artifact_paths.items():
            add(f"- **{label}:** `{path}`")
        add("")

    if llm_notes:
        add("## Local model commentary (optional)")
        add("")
        for note in llm_notes:
            add(note)
            add("")

    # --- limitations ----------------------------------------------------
    add("## Limitations and how to read this report")
    add("")
    add(
        "- Scores are produced by documented rules, not by a real ATS. Treat them as a "
        "structured checklist, not a verdict."
    )
    add(
        "- Keyword matching is deliberately wording-sensitive. A synonym the engine does not "
        "know can appear as \"missing\"; extend `config/skills.yaml` when that happens."
    )
    add(
        "- Project relevance uses TF-IDF text similarity, which rewards shared vocabulary. "
        "Read the per-project reasons rather than trusting the number alone."
    )
    if report.confidence_notes:
        add("")
        add("Confidence caveats:")
        for note in report.confidence_notes:
            add(f"- {note}")
    add("")
    return "\n".join(lines)


def _skill_table(add: Any, report: ScoreReport, importance: str) -> None:
    items = [s for s in report.skills if s.importance == importance]
    if not items:
        add(f"_The posting lists no {importance} technologies that the engine recognised._")
        add("")
        return
    rows = []
    for s in items:
        rows.append(
            [
                s.skill,
                STATUS_LABEL.get(s.status, s.status),
                ", ".join(s.surfaces) or "—",
                (s.evidence[0][:120] if s.evidence else s.note),
            ]
        )
    add(_table(["Skill", "Status", "Found in", "Evidence / note"], rows))
    add("")


def summarise_for_console(report: ScoreReport) -> str:
    """A short terminal summary."""
    out: List[str] = []
    out.append(f"Overall estimated match: {report.overall:.1f}/100 ({report.confidence} confidence)")
    if report.gates_applied:
        for gate in report.gates_applied:
            out.append(f"  ! {gate}")
    for c in report.categories:
        bar_len = int(round(c.score / 5))
        bar = "#" * bar_len + "." * (20 - bar_len)
        out.append(f"  {c.label:<28} {c.score:5.1f}  [{bar}] w={c.weight:g}")
    selected = [p.display_name for p in report.projects if p.selected]
    if selected:
        out.append("Selected projects: " + "; ".join(selected))
    missing = [s.skill for s in report.skills if s.importance == IMPORTANCE_REQUIRED and s.status == MISSING]
    if missing:
        out.append("Missing required: " + ", ".join(missing))
    return "\n".join(out)
