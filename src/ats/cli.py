"""Command-line interface — the surface an AI coding agent drives.

Every command prints machine-readable JSON when ``--json`` is passed, so an agent
can parse results without scraping prose.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import List, Optional

import typer
from rich.console import Console
from rich.table import Table

from . import llm as llm_mod
from .config import AppConfig
from .latex import find_pdflatex
from .pipeline import (
    analyse,
    backup_file,
    load_job_text,
    slugify,
    tailor,
    write_analysis,
)
from .report import render_markdown, summarise_for_console, write_json
from .extract import extract_text, tex_to_text

app = typer.Typer(
    add_completion=False,
    help="Local, explainable ATS resume analysis and LaTeX tailoring.",
    no_args_is_help=True,
)

# Windows consoles default to cp1252, which mangles the em-dashes and arrows the
# reports legitimately contain. Force UTF-8 where the runtime allows it.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):  # pragma: no cover - non-reconfigurable stream
        pass

console = Console()
err_console = Console(stderr=True)


def _load_config(config_dir: Optional[Path]) -> AppConfig:
    try:
        return AppConfig.load(config_dir)
    except (FileNotFoundError, ValueError) as exc:
        err_console.print(f"[red]Configuration error:[/red] {exc}")
        raise typer.Exit(code=2) from exc


def _emit(payload: dict, as_json: bool) -> None:
    if as_json:
        console.print_json(json.dumps(payload, ensure_ascii=False, default=str))


@app.command()
def doctor(
    config_dir: Optional[Path] = typer.Option(None, "--config-dir", help="Override the config directory."),
    as_json: bool = typer.Option(False, "--json", help="Emit JSON."),
) -> None:
    """Check that the local environment is ready."""
    config = _load_config(config_dir)
    pdflatex = find_pdflatex(config.settings.pdflatex)
    ollama = llm_mod.status(config.settings.ollama_host)
    master = config.settings.master_resume

    checks = {
        "python": sys.version.split()[0],
        "config_loaded": True,
        "weights_sum": sum(config.weights.weights.values()),
        "skill_taxonomy_entries": len(config.taxonomy.canonical),
        "evidence_projects": [p.get("alias") for p in config.evidence.projects],
        "master_resume": str(master) if master else None,
        "master_resume_exists": bool(master and Path(master).exists()),
        "pdflatex": pdflatex,
        "pdflatex_found": bool(pdflatex),
        "ollama_host": config.settings.ollama_host,
        "ollama_available": ollama.available,
        "ollama_models": ollama.models,
        "ollama_error": ollama.error or None,
        "output_dir": str(config.settings.output_dir),
    }

    if as_json:
        _emit(checks, True)
        return

    console.print("[bold]Environment check[/bold]\n")
    console.print(f"  Python                : {checks['python']}")
    console.print(f"  Scoring weights sum   : {checks['weights_sum']}")
    console.print(f"  Skill taxonomy        : {checks['skill_taxonomy_entries']} canonical skills")
    console.print(f"  Evidence projects     : {', '.join(checks['evidence_projects']) or 'NONE'}")
    console.print(
        f"  Master LaTeX resume   : {master if master else '[yellow]not configured[/yellow]'}"
    )
    if not checks["master_resume_exists"]:
        console.print("      [yellow]file missing — run `ats init-master --from <your.tex>`[/yellow]")
    console.print(
        f"  pdflatex              : {pdflatex or '[red]NOT FOUND[/red]'}"
    )
    if not pdflatex:
        console.print("      [yellow]install MiKTeX, then re-run `ats doctor`[/yellow]")
    console.print(
        f"  Ollama ({config.settings.ollama_host}): "
        + (f"[green]up[/green], models: {', '.join(ollama.models) or 'none pulled'}"
           if ollama.available else f"[yellow]unavailable[/yellow] ({ollama.error})")
    )
    console.print("\n[dim]Ollama is optional; the deterministic analysis never needs it.[/dim]")


@app.command("init-master")
def init_master(
    source: Path = typer.Option(..., "--from", help="Your master .tex resume to install."),
    force: bool = typer.Option(False, "--force", help="Overwrite an existing master copy."),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Install a copy of your master LaTeX resume as the tailoring template."""
    config = _load_config(config_dir)
    source = Path(source)
    if not source.exists():
        err_console.print(f"[red]Not found:[/red] {source}")
        raise typer.Exit(code=2)
    target = config.settings.repo_root / "templates" / "master_resume.tex"
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and not force:
        err_console.print(f"[yellow]{target} already exists.[/yellow] Use --force to overwrite.")
        raise typer.Exit(code=1)
    if target.exists():
        backup_file(target, config.settings.backup_dir)
    target.write_text(source.read_text(encoding="utf-8", errors="replace"), encoding="utf-8")
    console.print(f"Master template installed at [bold]{target}[/bold]")
    console.print("Your original file was not modified.")


@app.command()
def analyze(
    resume: Path = typer.Option(..., "--resume", "-r", help="Resume: .tex, .pdf, .docx or .txt"),
    jd: Optional[Path] = typer.Option(None, "--jd", "-j", help="Job description file."),
    jd_text: str = typer.Option("", "--jd-text", help="Job description as inline text."),
    out: Optional[Path] = typer.Option(None, "--out", "-o", help="Output directory."),
    top_n: int = typer.Option(2, "--projects", help="How many projects to select."),
    as_json: bool = typer.Option(False, "--json", help="Emit JSON to stdout."),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Score a resume against a job description and write a report."""
    config = _load_config(config_dir)
    try:
        job_text = load_job_text(jd, jd_text)
        result = analyse(resume, job_text, config, top_n=top_n)
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        err_console.print(f"[red]Analysis failed:[/red] {exc}")
        raise typer.Exit(code=2) from exc

    role = slugify(result.report.job.title, "job")
    out_dir = Path(out) if out else (config.settings.output_dir / f"analysis-{role}")
    artifacts = write_analysis(result, out_dir)

    if as_json:
        _emit({"summary": result.report.to_dict(), "artifacts": artifacts}, True)
        return

    console.print(f"\n[bold]{result.report.job.title or 'Job'}[/bold]\n")
    console.print(summarise_for_console(result.report))
    console.print("")
    for label, path in artifacts.items():
        console.print(f"  {label}: [dim]{path}[/dim]")
    console.print("\n[dim]Score is an independent estimate, not an employer ATS score.[/dim]")


@app.command()
def tailor_resume_cmd(
    ctx: typer.Context,
    jd: Optional[Path] = typer.Option(None, "--jd", "-j", help="Job description file."),
    jd_text: str = typer.Option("", "--jd-text", help="Job description text."),
    out: Optional[Path] = typer.Option(None, "--out", "-o"),
    projects: int = typer.Option(2, "--projects", help="How many projects to keep."),
    master: Optional[Path] = typer.Option(None, "--master", help="Override the master .tex."),
    no_compile: bool = typer.Option(False, "--no-compile", help="Write the .tex only."),
    objective: str = typer.Option("", "--objective", help="Replace the generated objective."),
    as_json: bool = typer.Option(False, "--json"),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Tailor the master LaTeX resume, compile it, and verify the PDF."""
    config = _load_config(config_dir)
    master_path = master or config.settings.master_resume
    if not master_path:
        err_console.print(
            "[red]No master resume configured.[/red] Run `ats init-master --from <your.tex>` "
            "or pass --master."
        )
        raise typer.Exit(code=2)
    try:
        job_text = load_job_text(jd, jd_text)
        result = tailor(
            Path(master_path), job_text, config,
            out_dir=out, top_n=projects,
            do_compile=not no_compile,
            objective_override=objective,
        )
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        err_console.print(f"[red]Tailoring failed:[/red] {exc}")
        raise typer.Exit(code=2) from exc

    payload = {
        "before_score": result.baseline.overall,
        "after_score": result.report.overall,
        "tex": str(result.tex_path),
        "pdf": str(result.pdf_path) if result.pdf_path else None,
        "compile": result.compile_result.to_dict() if result.compile_result else None,
        "edits": [e.to_dict() for e in result.edits],
        "artifacts": result.artifacts,
        "out_dir": str(result.out_dir),
    }
    if as_json:
        _emit(payload, True)
        return

    console.print(
        f"\n[bold]Score: {result.baseline.overall:.1f} -> {result.report.overall:.1f}[/bold]"
    )
    compiled = result.compile_result
    if compiled is not None:
        if compiled.success and compiled.page_count == 1:
            console.print(
                f"[green]Compiled and verified:[/green] {compiled.page_count} page, "
                f"{compiled.page_size_mm[0]:.0f}x{compiled.page_size_mm[1]:.0f} mm, "
                f"fit level {compiled.fit_level}"
            )
        else:
            console.print(
                f"[yellow]Compilation issue:[/yellow] success={compiled.success} "
                f"pages={compiled.page_count}"
            )
            for error in compiled.errors[:5]:
                console.print(f"    [red]{error}[/red]")
    console.print(f"\n  LaTeX : [dim]{result.tex_path}[/dim]")
    if result.pdf_path:
        console.print(f"  PDF   : [dim]{result.pdf_path}[/dim]")
    console.print(f"  Report: [dim]{result.artifacts.get('Analysis (after) JSON')}[/dim]")
    console.print(f"  Markdown report in: [dim]{result.out_dir}[/dim]")


@app.command()
def projects(
    jd: Optional[Path] = typer.Option(None, "--jd", "-j"),
    jd_text: str = typer.Option("", "--jd-text"),
    top_n: int = typer.Option(5, "--top", help="How many to list."),
    as_json: bool = typer.Option(False, "--json"),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Rank your documented projects against a job description."""
    from .evidence import rank_projects
    from .jd_parse import parse_job_description
    from .skills import SkillMatcher

    config = _load_config(config_dir)
    matcher = SkillMatcher(config.taxonomy)
    try:
        job_text = load_job_text(jd, jd_text)
    except (FileNotFoundError, ValueError) as exc:
        err_console.print(f"[red]{exc}[/red]")
        raise typer.Exit(code=2) from exc

    spec = parse_job_description(job_text, matcher, config.taxonomy)
    ranked = rank_projects(spec, config.evidence, matcher, top_n=top_n)

    if as_json:
        _emit(
            {"role_family": spec.role_family,
             "projects": [p.to_dict() for p in ranked]},
            True,
        )
        return

    table = Table(title=f"Project relevance — role family: {spec.role_family or 'general'}")
    table.add_column("Project", overflow="fold")
    table.add_column("Score", justify="right")
    table.add_column("Sel", justify="center")
    table.add_column("Requested skills proven", overflow="fold")
    for p in ranked[:top_n]:
        table.add_row(
            p.display_name,
            f"{p.relevance:.1f}",
            "[green]yes[/green]" if p.selected else "",
            ", ".join(p.tech_overlap[:8]) or "-",
        )
    console.print(table)


@app.command()
def check(
    resume: Path = typer.Option(..., "--resume", "-r"),
    pdf: Optional[Path] = typer.Option(None, "--pdf", help="Compiled PDF to validate."),
    as_json: bool = typer.Option(False, "--json"),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Run only the ATS readability and parsing checks."""
    from .ats_check import check_ats
    from .resume_parse import parse_resume
    from .skills import SkillMatcher

    config = _load_config(config_dir)
    matcher = SkillMatcher(config.taxonomy)
    try:
        text, kind, warnings = extract_text(resume)
        doc = parse_resume(text, matcher, config.profile, str(resume), kind)
        doc.extraction_warnings.extend(w for w in warnings if w not in doc.extraction_warnings)
        tex_source = resume.read_text(encoding="utf-8", errors="replace") if kind == "tex" else None
        result = check_ats(doc, config.profile, pdf_path=pdf, tex_source=tex_source)
    except (FileNotFoundError, RuntimeError) as exc:
        err_console.print(f"[red]{exc}[/red]")
        raise typer.Exit(code=2) from exc

    if as_json:
        _emit(
            {"score": result.score,
             "issues": [i.to_dict() for i in result.issues],
             "details": result.details},
            True,
        )
        return

    console.print(f"\n[bold]ATS readability score: {result.score:.1f}/100[/bold]\n")
    if not result.issues:
        console.print("[green]No problems detected.[/green]")
    for issue in sorted(
        result.issues, key=lambda i: {"high": 0, "medium": 1, "low": 2, "info": 3}.get(i.severity, 4)
    ):
        colour = {"high": "red", "medium": "yellow", "low": "cyan"}.get(issue.severity, "white")
        console.print(f"  [{colour}]{issue.severity:<6}[/{colour}] {issue.label}: {issue.message}")


@app.command("extract")
def extract_cmd(
    resume: Path = typer.Option(..., "--resume", "-r"),
    out: Optional[Path] = typer.Option(None, "--out", "-o", help="Write text to a file."),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Dump the text the engine extracts — use this to debug a bad PDF."""
    try:
        if resume.suffix.lower() in (".tex", ".latex"):
            text = tex_to_text(resume.read_text(encoding="utf-8", errors="replace"))
            warnings: List[str] = []
        else:
            text, _kind, warnings = extract_text(resume)
    except (FileNotFoundError, RuntimeError) as exc:
        err_console.print(f"[red]{exc}[/red]")
        raise typer.Exit(code=2) from exc
    for warning in warnings:
        err_console.print(f"[yellow]warning:[/yellow] {warning}")
    if out:
        Path(out).write_text(text, encoding="utf-8")
        console.print(f"Wrote {len(text)} characters to {out}")
    else:
        console.print(text)


@app.command("models")
def models_cmd(
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Show local Ollama models and CPU-friendly recommendations."""
    config = _load_config(config_dir)
    ollama = llm_mod.status(config.settings.ollama_host)
    if ollama.available:
        console.print(
            f"[green]Ollama is running[/green] at {config.settings.ollama_host}"
        )
        if ollama.models:
            console.print("\nInstalled models:")
            for name in ollama.models:
                console.print(f"  - {name}")
        else:
            console.print("\n[yellow]No models pulled yet.[/yellow] Pull one with:")
            console.print("  ollama pull qwen2.5:3b-instruct")
    else:
        console.print(f"[yellow]Ollama not reachable[/yellow] at {config.settings.ollama_host}")
        console.print(f"  {ollama.error}")
        console.print("  Start it with: [bold]ollama serve[/bold]")
    console.print("\n[bold]Recommended for a 4-core / 16 GB CPU-only laptop:[/bold]")
    table = Table()
    table.add_column("Model")
    table.add_column("RAM")
    table.add_column("Why")
    for model in llm_mod.RECOMMENDED_MODELS:
        table.add_row(model["name"], model["size"], model["note"])
    console.print(table)


@app.command("review")
def review_cmd(
    analysis: Path = typer.Option(..., "--analysis", help="analysis.json from `ats analyze`."),
    model: str = typer.Option("", "--model", help="Ollama model name."),
    as_json: bool = typer.Option(False, "--json"),
    config_dir: Optional[Path] = typer.Option(None, "--config-dir"),
) -> None:
    """Ask a local Ollama model to critique an existing analysis (optional)."""
    from .models import ScoreReport

    config = _load_config(config_dir)
    path = Path(analysis)
    if not path.exists():
        err_console.print(f"[red]Not found:[/red] {path}")
        raise typer.Exit(code=2)
    payload = json.loads(path.read_text(encoding="utf-8"))

    # Rebuild a minimal report view for prompting without re-running the analysis.
    class _View:
        pass

    view = _View()
    view.job = _View()
    view.job.title = (payload.get("job") or {}).get("title", "")
    view.job.role_family = (payload.get("job") or {}).get("role_family", "")
    view.overall = payload.get("overall_estimated_match", 0)
    view.skills = [_View() for _ in (payload.get("skills") or [])]
    for obj, src in zip(view.skills, payload.get("skills") or []):
        obj.skill = src.get("skill", "")
        obj.status = src.get("status", "")
    view.projects = [_View() for _ in (payload.get("projects") or [])]
    for obj, src in zip(view.projects, payload.get("projects") or []):
        obj.display_name = src.get("display_name", "")
        obj.selected = bool(src.get("selected"))
    view.actions = [_View() for _ in (payload.get("actions") or [])]
    for obj, src in zip(view.actions, payload.get("actions") or []):
        obj.title = src.get("title", "")

    chosen = model or config.settings.ollama_model
    if not chosen:
        ollama = llm_mod.status(config.settings.ollama_host)
        chosen = ollama.models[0] if ollama.models else ""
    if not chosen:
        err_console.print(
            "[red]No Ollama model available.[/red] Pull one (e.g. `ollama pull qwen2.5:3b-instruct`) "
            "or pass --model."
        )
        raise typer.Exit(code=2)

    answer = llm_mod.generate(
        llm_mod.review_prompt(view), chosen, config.settings.ollama_host,
        timeout_s=config.settings.ollama_timeout_s,
    )
    if as_json:
        _emit({"model": chosen, "review": answer}, True)
    else:
        console.print(f"[bold]Review from {chosen}[/bold] (local, no data left this machine)\n")
        console.print(answer)
        console.print("")
        console.print(
            "[yellow]Treat this as a suggestion, not fact.[/yellow] A small local model can "
            "invent technologies or metrics that are not in your evidence base. The "
            "deterministic analysis above is the authoritative part; verify anything the model "
            "says against [bold]data/projects/evidence_base.yaml[/bold] before using it."
        )


app.command("tailor")(tailor_resume_cmd)


if __name__ == "__main__":  # pragma: no cover
    app()
