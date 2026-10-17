"""Optional local-LLM support via Ollama.

Design constraints, deliberately enforced:

* The engine is fully functional with this module unused. Nothing here is on the
  critical path.
* Only a loopback endpoint is contacted. A non-local host must be opted into
  explicitly, so a resume can never be silently sent to a third party.
* Failures are returned as text, never raised into the analysis flow.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence
from urllib.parse import urlparse

import requests

ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1", "0.0.0.0"}

# Small, CPU-friendly models that fit comfortably in 16 GB of RAM.
RECOMMENDED_MODELS: Sequence[Dict[str, str]] = (
    {"name": "qwen2.5:3b-instruct", "size": "~2 GB", "note": "Strong instruction following for its size."},
    {"name": "llama3.2:3b-instruct", "size": "~2 GB", "note": "Good general-purpose small model."},
    {"name": "gemma2:2b", "size": "~1.6 GB", "note": "Fastest option; lighter reasoning."},
    {"name": "phi3.5:3.8b-mini-instruct", "size": "~2.2 GB", "note": "Good at structured rewriting."},
    {"name": "qwen2.5:7b-instruct", "size": "~4.5 GB", "note": "Better quality; slower on 4 CPU cores."},
)


@dataclass
class OllamaStatus:
    available: bool = False
    host: str = ""
    models: List[str] = None  # type: ignore[assignment]
    error: str = ""

    def __post_init__(self) -> None:
        if self.models is None:
            self.models = []


def _is_local(host: str) -> bool:
    try:
        parsed = urlparse(host)
        return (parsed.hostname or "") in ALLOWED_HOSTS
    except Exception:  # noqa: BLE001
        return False


def status(host: str, timeout_s: int = 5) -> OllamaStatus:
    """Check whether a local Ollama server is reachable and list its models."""
    result = OllamaStatus(host=host)
    if not _is_local(host):
        result.error = f"Refusing to contact non-local host '{host}'."
        return result
    try:
        response = requests.get(f"{host.rstrip('/')}/api/tags", timeout=timeout_s)
        response.raise_for_status()
        payload = response.json()
        result.models = sorted(
            m.get("name", "") for m in payload.get("models", []) if m.get("name")
        )
        result.available = True
    except requests.RequestException as exc:
        result.error = f"{type(exc).__name__}: {exc}"
    except ValueError as exc:
        result.error = f"Malformed response from Ollama: {exc}"
    return result


def generate(
    prompt: str,
    model: str,
    host: str,
    timeout_s: int = 120,
    system: str = "",
    temperature: float = 0.2,
) -> str:
    """Run one completion. Returns an error string prefixed with 'ERROR:' on failure."""
    if not _is_local(host):
        return f"ERROR: refusing to contact non-local host '{host}'."
    if not model:
        return "ERROR: no Ollama model configured (set ollama.model in config/settings.yaml)."
    body: Dict[str, Any] = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "options": {"temperature": temperature, "num_ctx": 4096},
    }
    if system:
        body["system"] = system
    try:
        response = requests.post(
            f"{host.rstrip('/')}/api/generate", json=body, timeout=timeout_s
        )
        response.raise_for_status()
        return str(response.json().get("response", "")).strip()
    except requests.RequestException as exc:
        return f"ERROR: {type(exc).__name__}: {exc}"
    except ValueError as exc:
        return f"ERROR: malformed response: {exc}"


def review_prompt(report: Any) -> str:
    """Build a compact, privacy-preserving review prompt.

    Only the *analysis findings* are sent, not the whole resume text.
    """
    missing = [s.skill for s in report.skills if s.status == "missing"]
    listed = [s.skill for s in report.skills if s.status == "listed_only"]
    selected = [p.display_name for p in report.projects if p.selected]
    return (
        "You are reviewing an automated resume-to-job-description analysis. "
        "Be concise, specific and sceptical. Do not invent facts about the candidate.\n\n"
        f"Role: {report.job.title or 'unspecified'}\n"
        f"Role family: {report.job.role_family}\n"
        f"Overall estimated match: {report.overall:.0f}/100\n"
        f"Missing requested skills: {', '.join(missing) or 'none'}\n"
        f"Skills claimed but not project-evidenced: {', '.join(listed) or 'none'}\n"
        f"Selected projects: {', '.join(selected) or 'none'}\n"
        f"Top action items: {'; '.join(a.title for a in report.actions[:5])}\n\n"
        "Task: in at most 6 bullet points, state (a) which of these findings is most "
        "consequential, (b) any finding that looks like a false positive, and (c) one "
        "concrete wording improvement for the resume. Do not add new skills."
    )


def objective_prompt(job_text: str, matched_skills: Sequence[str], degree: str,
                     grad_year: Optional[int]) -> str:
    return (
        "Write a single-sentence career objective for a resume. Rules: "
        "use ONLY the skills listed below; do not invent technologies, employers or metrics; "
        "keep it under 55 words; no first person pronouns; no buzzwords like 'passionate'.\n\n"
        f"Degree: {degree}\nGraduation year: {grad_year}\n"
        f"Available evidence-backed skills: {', '.join(matched_skills)}\n\n"
        f"Job description (truncated):\n{job_text[:1800]}\n\n"
        "Reply with the objective sentence only."
    )
