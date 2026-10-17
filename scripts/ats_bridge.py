"""JSON bridge between the web backend and the existing ATS engine.

This module contains NO scoring, tailoring, parsing or ATS logic of its own. It
is a thin, strictly-validated adapter that calls the documented Python API in
``ats.pipeline`` and serialises the result. The Python engine remains the single
source of truth.

Protocol
--------
Reads one JSON request object from stdin, writes one JSON response object to
stdout, and nothing else. Diagnostics go to stderr only.

    {"op": "analysis", "jdText": "...", "resumePath": "templates/master_resume.tex"}

Responses are ``{"ok": true, ...}`` or ``{"ok": false, "error": {...}}``.
Exit code is 0 on success, 1 on a handled error, 2 on a malformed request.

Safety
------
* ``resumePath`` must resolve inside an allow-listed directory under the project
  root. Traversal outside those roots is rejected before any file is opened.
* ``outDir`` is never accepted from the caller; the bridge derives it from a
  validated ``runId`` under ``output/web/``.
* No operation accepts extra CLI flags or an executable name.
"""

from __future__ import annotations

import json
import re
import sys
import traceback
from pathlib import Path
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parents[1]
SRC = PROJECT_ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

# Directories a resume may legitimately live in. Anything else is refused.
RESUME_ROOTS = ("templates", "uploads", "data")
RUN_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
MAX_JD_CHARS = 200_000


class BridgeError(Exception):
    """A handled, user-safe error."""

    def __init__(self, code: str, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail


# ---------------------------------------------------------------------------
# Validation helpers
# ---------------------------------------------------------------------------
def _require_str(payload: Dict[str, Any], key: str, *, max_len: int = 0,
                 allow_empty: bool = False) -> str:
    value = payload.get(key)
    if value is None:
        raise BridgeError("missing_field", f"'{key}' is required.")
    if not isinstance(value, str):
        raise BridgeError("invalid_field", f"'{key}' must be a string.")
    value = value.strip()
    if not value and not allow_empty:
        raise BridgeError("empty_field", f"'{key}' must not be empty.")
    if max_len and len(value) > max_len:
        raise BridgeError(
            "field_too_long", f"'{key}' exceeds the {max_len} character limit."
        )
    return value


def _resolve_resume(raw: Optional[str], config: Any) -> Path:
    """Resolve a resume path, refusing anything outside the allow-listed roots."""
    if not raw:
        configured = config.settings.master_resume
        if not configured:
            raise BridgeError(
                "resume_not_configured",
                "No resume is configured. Install a master template first.",
            )
        return Path(configured)

    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = PROJECT_ROOT / candidate
    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise BridgeError("resume_not_found", f"Resume file not found: {raw}") from exc

    allowed = False
    for root_name in RESUME_ROOTS:
        root = (PROJECT_ROOT / root_name).resolve()
        try:
            resolved.relative_to(root)
            allowed = True
            break
        except ValueError:
            continue
    if not allowed:
        raise BridgeError(
            "resume_path_rejected",
            "Resume path is outside the permitted directories "
            f"({', '.join(RESUME_ROOTS)}).",
        )
    if resolved.suffix.lower() not in (".tex", ".pdf", ".docx", ".txt"):
        raise BridgeError(
            "resume_type_rejected",
            f"Unsupported resume type '{resolved.suffix}'. Use .tex, .pdf, .docx or .txt.",
        )
    return resolved


def _resolve_out_dir(run_id: str) -> Path:
    if not RUN_ID_RE.match(run_id):
        raise BridgeError("invalid_run_id", "runId may contain only letters, digits, '.', '_' and '-'.")
    out_dir = (PROJECT_ROOT / "output" / "web" / run_id).resolve()
    web_root = (PROJECT_ROOT / "output" / "web").resolve()
    try:
        out_dir.relative_to(web_root)
    except ValueError as exc:  # pragma: no cover - RUN_ID_RE already prevents this
        raise BridgeError("invalid_run_id", "runId escapes the output directory.") from exc
    return out_dir


def _artifact_map(paths: Dict[str, Any]) -> Dict[str, str]:
    """Keep only files that actually exist, absolute and inside the project."""
    out: Dict[str, str] = {}
    for key, value in (paths or {}).items():
        if not value:
            continue
        path = Path(str(value))
        try:
            resolved = path.resolve(strict=True)
        except (OSError, RuntimeError):
            continue
        try:
            resolved.relative_to(PROJECT_ROOT)
        except ValueError:
            continue
        if resolved.is_file():
            out[str(key)] = str(resolved)
    return out


# ---------------------------------------------------------------------------
# Operations
# ---------------------------------------------------------------------------
def op_analysis(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.config import AppConfig
    from ats.pipeline import analyse, write_analysis

    jd_text = _require_str(payload, "jdText", max_len=MAX_JD_CHARS)
    config = AppConfig.load()
    resume = _resolve_resume(payload.get("resumePath"), config)
    top_n = int(payload.get("topN") or 2)
    if not 1 <= top_n <= 5:
        raise BridgeError("invalid_option", "topN must be between 1 and 5.")

    result = analyse(resume, jd_text, config, top_n=top_n)

    run_id = str(payload.get("runId") or "").strip()
    artifacts: Dict[str, str] = {}
    out_dir: Optional[Path] = None
    if run_id:
        out_dir = _resolve_out_dir(run_id)
        artifacts = _artifact_map(write_analysis(result, out_dir))

    return {
        "resumePath": str(resume),
        "resumeKind": result.resume_kind,
        "extractedTextChars": len(result.resume_text or ""),
        "report": result.report.to_dict(),
        "ats": {
            "score": result.ats.score,
            "issues": [i.to_dict() for i in result.ats.issues],
            "details": result.ats.details,
        },
        "outDir": str(out_dir) if out_dir else None,
        "artifacts": artifacts,
    }


def op_tailor(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.config import AppConfig
    from ats.pipeline import tailor

    jd_text = _require_str(payload, "jdText", max_len=MAX_JD_CHARS)
    config = AppConfig.load()
    resume = _resolve_resume(payload.get("resumePath"), config)
    run_id = _require_str(payload, "runId")
    out_dir = _resolve_out_dir(run_id)

    top_n = int(payload.get("topN") or 2)
    if not 1 <= top_n <= 5:
        raise BridgeError("invalid_option", "topN must be between 1 and 5.")
    compile_pdf = bool(payload.get("compile", True))
    objective = str(payload.get("objectiveOverride") or "").strip()
    if len(objective) > 600:
        raise BridgeError("field_too_long", "objectiveOverride exceeds 600 characters.")

    result = tailor(
        resume,
        jd_text,
        config,
        out_dir=out_dir,
        top_n=top_n,
        do_compile=compile_pdf,
        objective_override=objective,
    )

    compile_info = (
        result.compile_result.to_dict() if result.compile_result is not None else None
    )
    return {
        "runId": run_id,
        "resumePath": str(resume),
        "before": result.baseline.to_dict(),
        "after": result.report.to_dict(),
        "edits": [e.to_dict() for e in result.edits],
        "compile": compile_info,
        "outDir": str(result.out_dir),
        "artifacts": _artifact_map(result.artifacts),
        "scoreDelta": round(result.report.overall - result.baseline.overall, 2),
    }


def op_doctor(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.config import AppConfig
    from ats.latex import find_pdflatex

    config = AppConfig.load()
    master = config.settings.master_resume
    pdflatex = find_pdflatex(config.settings.pdflatex)
    return {
        "python": sys.version.split()[0],
        "projectRoot": str(PROJECT_ROOT),
        "weightsSum": sum(config.weights.weights.values()),
        "dimensions": len(config.weights.weights),
        "skillTaxonomyEntries": len(config.taxonomy.canonical),
        "evidenceProjects": [p.get("alias") for p in config.evidence.projects],
        "masterResume": str(master) if master else None,
        "masterResumeExists": bool(master and Path(master).exists()),
        "pdflatex": pdflatex,
        "pdflatexFound": bool(pdflatex),
        "outputDir": str(config.settings.output_dir),
        "gates": config.weights.gates,
    }


def op_check(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.ats_check import check_ats
    from ats.config import AppConfig
    from ats.extract import extract_text
    from ats.resume_parse import parse_resume
    from ats.skills import SkillMatcher

    config = AppConfig.load()
    resume = _resolve_resume(payload.get("resumePath"), config)
    matcher = SkillMatcher(config.taxonomy)
    text, kind, warnings = extract_text(resume)
    doc = parse_resume(text, matcher, config.profile, str(resume), kind)
    doc.extraction_warnings.extend(w for w in warnings if w not in doc.extraction_warnings)
    tex_source = resume.read_text(encoding="utf-8", errors="replace") if kind == "tex" else None
    result = check_ats(doc, config.profile, tex_source=tex_source)
    return {
        "resumePath": str(resume),
        "resumeKind": kind,
        "extractedText": text,
        "score": result.score,
        "issues": [i.to_dict() for i in result.issues],
        "details": result.details,
        "sections": doc.sections,
        "skillsByCategory": doc.skills_by_category,
    }


def op_compile_latex(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.config import AppConfig
    from ats.latex import compile_to_one_page, find_pdflatex

    run_id = _require_str(payload, "runId")
    tex_source = _require_str(payload, "texSource", max_len=1_000_000)
    out_dir = _resolve_out_dir(run_id)
    out_dir.mkdir(parents=True, exist_ok=True)

    config = AppConfig.load()
    pdflatex_bin = find_pdflatex(config.settings.pdflatex)
    if not pdflatex_bin:
        raise BridgeError("pdflatex_not_found", "pdflatex was not found. Please install MiKTeX or TeX Live.")

    res, final_source = compile_to_one_page(
        tex_source,
        out_dir,
        stem="resume_revised",
        pdflatex=pdflatex_bin,
        target_pages=1,
    )

    pdf_path = out_dir / "resume_revised.pdf"
    tex_path = out_dir / "resume_revised.tex"
    if not pdf_path.exists() or not res.success:
        err_msg = "; ".join(res.errors) if res.errors else "pdflatex failed to produce PDF"
        raise BridgeError("compile_failed", f"LaTeX compilation failed: {err_msg}", detail="\n".join(res.errors + res.warnings))

    return {
        "runId": run_id,
        "success": res.success,
        "pdfPath": str(pdf_path),
        "texPath": str(tex_path),
        "pageCount": res.page_count,
        "fitLevel": res.fit_level,
        "errors": res.errors,
        "warnings": res.warnings,
        "notes": res.notes,
    }


def op_export_docx(payload: Dict[str, Any]) -> Dict[str, Any]:
    from ats.docx_export import export_tex_to_docx

    run_id = _require_str(payload, "runId")
    tex_source = _require_str(payload, "texSource", max_len=1_000_000)
    out_dir = _resolve_out_dir(run_id)
    out_dir.mkdir(parents=True, exist_ok=True)
    docx_path = out_dir / "resume_revised.docx"

    try:
        export_tex_to_docx(tex_source, docx_path)
    except Exception as exc:
        raise BridgeError("docx_export_failed", f"Failed generating Word document: {exc}") from exc

    return {
        "runId": run_id,
        "success": True,
        "docxPath": str(docx_path),
        "sizeBytes": docx_path.stat().st_size,
    }


OPERATIONS = {
    "analysis": op_analysis,
    "tailor": op_tailor,
    "doctor": op_doctor,
    "check": op_check,
    "compile_latex": op_compile_latex,
    "export_docx": op_export_docx,
}


def main() -> int:
    raw = sys.stdin.read()
    if not raw.strip():
        json.dump({"ok": False, "error": {"code": "empty_request", "message": "No request supplied."}},
                  sys.stdout)
        return 2
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        json.dump({"ok": False, "error": {"code": "bad_json", "message": f"Invalid JSON: {exc.msg}"}},
                  sys.stdout)
        return 2
    if not isinstance(payload, dict):
        json.dump({"ok": False, "error": {"code": "bad_request", "message": "Request must be a JSON object."}},
                  sys.stdout)
        return 2

    op = str(payload.get("op") or "").strip()
    handler = OPERATIONS.get(op)
    if handler is None:
        json.dump(
            {"ok": False,
             "error": {"code": "unknown_op",
                       "message": f"Unknown op '{op}'. Valid ops: {', '.join(sorted(OPERATIONS))}."}},
            sys.stdout,
        )
        return 2

    try:
        result = handler(payload)
    except BridgeError as exc:
        json.dump(
            {"ok": False, "error": {"code": exc.code, "message": exc.message, "detail": exc.detail}},
            sys.stdout,
        )
        return 1
    except FileNotFoundError as exc:
        json.dump({"ok": False, "error": {"code": "not_found", "message": str(exc)}}, sys.stdout)
        return 1
    except (ValueError, RuntimeError) as exc:
        json.dump(
            {"ok": False, "error": {"code": "engine_error", "message": f"{type(exc).__name__}: {exc}"}},
            sys.stdout,
        )
        return 1
    except Exception as exc:  # noqa: BLE001 - never leak a traceback to the client
        print(traceback.format_exc(), file=sys.stderr)
        json.dump(
            {"ok": False,
             "error": {"code": "internal_error",
                       "message": f"Unexpected engine failure ({type(exc).__name__}). See server logs."}},
            sys.stdout,
        )
        return 1

    json.dump({"ok": True, "op": op, **result}, sys.stdout, ensure_ascii=False, default=str)
    return 0


if __name__ == "__main__":
    sys.exit(main())
