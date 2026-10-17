"""End-to-end orchestration used by the CLI and by tests."""

from __future__ import annotations

import datetime as _dt
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from .ats_check import AtsResult, check_ats
from .config import AppConfig
from .extract import ExtractionError, extract_text, read_tex
from .jd_parse import parse_job_description
from .latex import compile_to_one_page
from .models import ScoreReport
from .report import render_markdown, write_json
from .resume_parse import parse_resume
from .scoring import explain_regression, score_resume
from .skills import SkillMatcher
from .tailor import tailor_resume


@dataclass
class AnalysisResult:
    report: ScoreReport
    ats: AtsResult
    job_text: str
    matcher: SkillMatcher
    resume_kind: str = ""
    resume_text: str = ""


@dataclass
class TailorResult:
    report: ScoreReport
    baseline: ScoreReport
    ats: AtsResult
    edits: List[Any] = field(default_factory=list)
    tex_path: Optional[Path] = None
    pdf_path: Optional[Path] = None
    compile_result: Any = None
    out_dir: Optional[Path] = None
    artifacts: Dict[str, str] = field(default_factory=dict)


def slugify(value: str, fallback: str = "job") -> str:
    text = re.sub(r"[^A-Za-z0-9]+", "-", (value or "").strip()).strip("-").lower()
    return (text[:60] or fallback)


def load_job_text(jd_path: Optional[Path] = None, jd_text: str = "") -> str:
    if jd_path is not None:
        path = Path(jd_path)
        if not path.exists():
            raise FileNotFoundError(f"Job description file not found: {path}")
        text, _kind, _warnings = extract_text(path)
        if not text.strip():
            raise ValueError(f"No readable text could be extracted from {path}.")
        return text
    if not jd_text or not jd_text.strip():
        raise ValueError("No job description supplied. Pass --jd <file> or --jd-text \"...\".")
    return jd_text


def analyse(
    resume_path: Path,
    jd_text: str,
    config: AppConfig,
    top_n: Optional[int] = None,
) -> AnalysisResult:
    """Analyse a resume against a job description. No files are written."""
    matcher = SkillMatcher(config.taxonomy)
    resume_path = Path(resume_path)
    text, kind, warnings = extract_text(resume_path)

    doc = parse_resume(
        text, matcher, config.profile,
        source_path=str(resume_path), source_kind=kind,
    )
    for warning in warnings:
        if warning not in doc.extraction_warnings:
            doc.extraction_warnings.append(warning)

    spec = parse_job_description(jd_text, matcher, config.taxonomy)

    tex_source = read_tex(resume_path) if kind == "tex" else None
    ats = check_ats(doc, config.profile, pdf_path=None, tex_source=tex_source)

    if top_n is not None:
        config.weights.gates = dict(config.weights.gates or {})
        config.weights.gates["projects_to_select"] = top_n

    report = score_resume(
        spec, doc, config.evidence, matcher, config.weights, config.profile, ats
    )
    return AnalysisResult(
        report=report, ats=ats, job_text=jd_text, matcher=matcher,
        resume_kind=kind, resume_text=text,
    )


def tailor(
    master_tex_path: Path,
    jd_text: str,
    config: AppConfig,
    out_dir: Optional[Path] = None,
    top_n: int = 2,
    do_compile: bool = True,
    objective_override: str = "",
) -> TailorResult:
    """Analyse the master resume, tailor it, compile it, and write every artifact."""
    master_tex_path = Path(master_tex_path)
    if not master_tex_path.exists():
        raise FileNotFoundError(f"Master LaTeX resume not found: {master_tex_path}")
    master_tex = read_tex(master_tex_path)

    matcher = SkillMatcher(config.taxonomy)

    # Baseline analysis of the master resume.
    baseline = analyse(master_tex_path, jd_text, config, top_n=top_n)

    # Tailored LaTeX.
    tailored_tex, edits = tailor_resume(
        master_tex,
        baseline.report.job,
        baseline.report,
        config.evidence.projects,
        baseline.report.projects,
        matcher,
        config.profile,
        objective_override=objective_override,
    )

    stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    role = slugify(baseline.report.job.title, "role")
    out_dir = Path(out_dir) if out_dir else (config.settings.output_dir / f"{role}-{stamp}")
    out_dir.mkdir(parents=True, exist_ok=True)

    stem = f"Balaji_M_{slugify(baseline.report.job.company or '', '').title() or 'Tailored'}".strip("_")
    stem = re.sub(r"[^A-Za-z0-9_]+", "_", stem) or "Tailored_Resume"

    compile_result = None
    tex_path = out_dir / f"{stem}.tex"
    pdf_path: Optional[Path] = None

    if do_compile:
        compile_result, source = compile_to_one_page(
            tailored_tex,
            out_dir,
            stem,
            pdflatex=config.settings.pdflatex,
            timeout_s=config.settings.latex_timeout_s,
            target_pages=1 if config.settings.one_page_required else 2,
        )
        # compile_to_one_page wrote the final fitted source.
        tex_path.write_text(source, encoding="utf-8")
        tailored_tex = source
        if compile_result.pdf_path:
            pdf_path = compile_result.pdf_path
    else:
        tex_path.write_text(tailored_tex, encoding="utf-8")

    # Re-analyse the tailored LaTeX so the "after" numbers are measured, not guessed.
    after_text, _kind, after_warnings = extract_text(tex_path)
    after_doc = parse_resume(
        after_text, matcher, config.profile, source_path=str(tex_path), source_kind="tex"
    )
    for warning in after_warnings:
        if warning not in after_doc.extraction_warnings:
            after_doc.extraction_warnings.append(warning)

    after_ats = check_ats(
        after_doc, config.profile, pdf_path=pdf_path, tex_source=tailored_tex
    )
    after_report = score_resume(
        baseline.report.job, after_doc, config.evidence, matcher,
        config.weights, config.profile, after_ats,
    )
    # Explain any evidence the one-page trim gave up, ahead of the generic actions.
    after_report.actions = explain_regression(baseline.report, after_report) + after_report.actions
    after_report.actions.sort(key=lambda a: (a.priority, a.category))

    artifacts: Dict[str, str] = {
        "Tailored LaTeX": str(tex_path),
    }

    report_path = out_dir / "report.md"
    analysis_path = out_dir / "analysis.json"
    after_json_path = out_dir / "analysis_after.json"

    write_json(after_report, after_json_path)
    write_json(baseline.report, analysis_path)
    artifacts["Analysis (before) JSON"] = str(analysis_path)
    artifacts["Analysis (after) JSON"] = str(after_json_path)

    if pdf_path and pdf_path.exists():
        artifacts["Compiled PDF"] = str(pdf_path)
    if compile_result is not None and getattr(compile_result, "log_path", None):
        artifacts["LaTeX log"] = str(compile_result.log_path)

    markdown = render_markdown(
        after_report,
        edits=edits,
        compile_result=compile_result,
        baseline=baseline.report,
        artifact_paths=artifacts,
    )
    report_path.write_text(markdown, encoding="utf-8")

    return TailorResult(
        report=after_report,
        baseline=baseline.report,
        ats=after_ats,
        edits=edits,
        tex_path=tex_path,
        pdf_path=pdf_path,
        compile_result=compile_result,
        out_dir=out_dir,
        artifacts=artifacts,
    )


def write_analysis(
    result: AnalysisResult,
    out_dir: Path,
    label: str = "",
) -> Dict[str, str]:
    """Write the JSON + Markdown analysis artifacts for a plain analysis run."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    artifacts: Dict[str, str] = {}

    json_path = out_dir / "analysis.json"
    write_json(result.report, json_path)
    artifacts["Analysis JSON"] = str(json_path)

    md_path = out_dir / "report.md"
    md_path.write_text(
        render_markdown(result.report, artifact_paths=artifacts), encoding="utf-8"
    )
    artifacts["Report (Markdown)"] = str(md_path)

    text_path = out_dir / "extracted_text.txt"
    text_path.write_text(result.resume_text, encoding="utf-8")
    artifacts["Extracted resume text"] = str(text_path)
    return artifacts


def backup_file(path: Path, backup_dir: Path) -> Optional[Path]:
    """Copy a file into the backup directory before it is modified."""
    path = Path(path)
    if not path.exists():
        return None
    backup_dir = Path(backup_dir)
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    target = backup_dir / f"{path.stem}.{stamp}{path.suffix}"
    shutil.copy2(path, target)
    return target
