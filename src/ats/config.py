"""Configuration loading for the local ATS resume agent.

All tunable behaviour (weights, skill taxonomy, paths, thresholds) lives in
YAML under ``config/`` so it can be edited without touching code.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

import yaml

# Repository root = two levels up from this file (src/ats/config.py -> repo).
REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = REPO_ROOT / "config"


def _read_yaml(path: Path) -> Dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Config file not found: {path}")
    with path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh) or {}
    if not isinstance(data, dict):
        raise ValueError(f"Config file must contain a YAML mapping: {path}")
    return data


@dataclass
class Settings:
    """Runtime settings (paths, LaTeX binary, Ollama endpoint)."""

    repo_root: Path = REPO_ROOT
    output_dir: Path = REPO_ROOT / "output"
    data_dir: Path = REPO_ROOT / "data"
    jd_dir: Path = REPO_ROOT / "data" / "jds"
    project_dir: Path = REPO_ROOT / "data" / "projects"
    template_dir: Path = REPO_ROOT / "templates"
    master_resume: Optional[Path] = None
    pdflatex: str = "pdflatex"
    latex_timeout_s: int = 180
    one_page_required: bool = True
    page_size: str = "a4paper"
    ollama_host: str = "http://127.0.0.1:11434"
    ollama_model: str = ""
    ollama_timeout_s: int = 120
    ollama_enabled: bool = False
    backup_dir: Path = REPO_ROOT / "backups"
    raw: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "Settings":
        path = path or (CONFIG_DIR / "settings.yaml")
        data = _read_yaml(path) if path.exists() else {}
        paths = data.get("paths", {}) or {}
        latex = data.get("latex", {}) or {}
        ollama = data.get("ollama", {}) or {}

        def _p(rel: str, default: Path) -> Path:
            if not rel:
                return default
            candidate = Path(os.path.expandvars(str(rel)))
            return candidate if candidate.is_absolute() else (REPO_ROOT / candidate)

        master = paths.get("master_resume") or ""
        s = cls(
            output_dir=_p(paths.get("output_dir", ""), REPO_ROOT / "output"),
            data_dir=_p(paths.get("data_dir", ""), REPO_ROOT / "data"),
            jd_dir=_p(paths.get("jd_dir", ""), REPO_ROOT / "data" / "jds"),
            project_dir=_p(paths.get("project_dir", ""), REPO_ROOT / "data" / "projects"),
            template_dir=_p(paths.get("template_dir", ""), REPO_ROOT / "templates"),
            master_resume=_p(master, Path("")) if master else None,
            pdflatex=str(latex.get("pdflatex", "pdflatex")),
            latex_timeout_s=int(latex.get("timeout_s", 180)),
            one_page_required=bool(latex.get("one_page_required", True)),
            page_size=str(latex.get("page_size", "a4paper")),
            ollama_host=str(ollama.get("host", "http://127.0.0.1:11434")),
            ollama_model=str(ollama.get("model", "") or ""),
            ollama_timeout_s=int(ollama.get("timeout_s", 120)),
            ollama_enabled=bool(ollama.get("enabled", False)),
            backup_dir=_p(paths.get("backup_dir", ""), REPO_ROOT / "backups"),
            raw=data,
        )
        for d in (s.output_dir, s.data_dir, s.jd_dir, s.project_dir, s.backup_dir):
            d.mkdir(parents=True, exist_ok=True)
        return s


@dataclass
class Weights:
    """Category weights plus the credit table used for skill coverage.

    ``weights`` must sum to 100.  ``gates`` describe score caps applied when a
    hard requirement is unmet (for example a missing mandatory technology).
    """

    weights: Dict[str, float] = field(default_factory=dict)
    labels: Dict[str, str] = field(default_factory=dict)
    credit: Dict[str, float] = field(default_factory=dict)
    importance_weight: Dict[str, float] = field(default_factory=dict)
    gates: Dict[str, Any] = field(default_factory=dict)
    thresholds: Dict[str, float] = field(default_factory=dict)
    category_order: List[str] = field(default_factory=list)
    raw: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "Weights":
        path = path or (CONFIG_DIR / "weights.yaml")
        data = _read_yaml(path)
        weights = {k: float(v) for k, v in (data.get("weights") or {}).items()}
        total = sum(weights.values())
        if abs(total - 100.0) > 0.01:
            raise ValueError(
                f"Scoring weights must sum to 100 (got {total}). Fix config/weights.yaml."
            )
        return cls(
            weights=weights,
            labels={k: str(v) for k, v in (data.get("labels") or {}).items()},
            credit={k: float(v) for k, v in (data.get("credit") or {}).items()},
            importance_weight={
                k: float(v) for k, v in (data.get("importance_weight") or {}).items()
            },
            gates=data.get("gates") or {},
            thresholds={k: float(v) for k, v in (data.get("thresholds") or {}).items()},
            category_order=list(weights.keys()),
            raw=data,
        )

    def weight(self, key: str) -> float:
        return float(self.weights.get(key, 0.0))

    def label(self, key: str) -> str:
        return self.labels.get(key, key.replace("_", " ").title())


@dataclass
class SkillTaxonomy:
    """Canonical skill names with alias lists for normalisation."""

    canonical: Dict[str, List[str]] = field(default_factory=dict)
    importance_markers: Dict[str, List[str]] = field(default_factory=dict)
    optional_markers: List[str] = field(default_factory=list)
    eligibility_markers: Dict[str, List[str]] = field(default_factory=dict)
    stopwords: List[str] = field(default_factory=list)
    raw: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "SkillTaxonomy":
        path = path or (CONFIG_DIR / "skills.yaml")
        data = _read_yaml(path)
        return cls(
            canonical={k: list(v or []) for k, v in (data.get("canonical") or {}).items()},
            importance_markers={
                k: list(v or [])
                for k, v in (data.get("importance_markers") or {}).items()
            },
            optional_markers=list(data.get("optional_markers") or []),
            eligibility_markers={
                k: list(v or [])
                for k, v in (data.get("eligibility_markers") or {}).items()
            },
            stopwords=[str(w).lower() for w in (data.get("stopwords") or [])],
            raw=data,
        )


@dataclass
class Profile:
    """The candidate profile (editable by the user)."""

    name: str = ""
    email: str = ""
    phone: str = ""
    location: str = ""
    links: Dict[str, str] = field(default_factory=dict)
    degree: str = ""
    institution: str = ""
    grad_year: Optional[int] = None
    cgpa: Optional[float] = None
    experience_years: float = 0.0
    languages: List[str] = field(default_factory=list)
    section_order: List[str] = field(default_factory=list)
    section_aliases: Dict[str, List[str]] = field(default_factory=dict)
    raw: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "Profile":
        path = path or (CONFIG_DIR / "profile.yaml")
        data = _read_yaml(path)
        edu = data.get("education") or {}
        contact = data.get("contact") or {}
        layout = data.get("layout") or {}
        return cls(
            name=str(data.get("name", "")),
            email=str(contact.get("email", "")),
            phone=str(contact.get("phone", "")),
            location=str(contact.get("location", "")),
            links={k: str(v) for k, v in (contact.get("links") or {}).items()},
            degree=str(edu.get("degree", "")),
            institution=str(edu.get("institution", "")),
            grad_year=edu.get("graduation_year"),
            cgpa=edu.get("cgpa"),
            experience_years=float(data.get("experience_years", 0.0)),
            languages=list(data.get("languages") or []),
            section_order=list(layout.get("section_order") or []),
            section_aliases={
                k: list(v or []) for k, v in (layout.get("section_aliases") or {}).items()
            },
            raw=data,
        )


@dataclass
class ProjectEvidence:
    """Documented projects used as the evidence base for claim checking."""

    projects: List[Dict[str, Any]] = field(default_factory=list)
    raw: Dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "ProjectEvidence":
        path = path or (REPO_ROOT / "data" / "projects" / "evidence_base.yaml")
        if not path.exists():
            return cls(projects=[], raw={})
        data = _read_yaml(path)
        projects = data.get("projects") or []
        if isinstance(projects, dict):
            projects = [dict(v, alias=k) for k, v in projects.items()]
        return cls(projects=list(projects), raw=data)

    def by_alias(self) -> Dict[str, Dict[str, Any]]:
        out: Dict[str, Dict[str, Any]] = {}
        for p in self.projects:
            key = str(p.get("alias") or p.get("display_name") or "").strip().lower()
            if key:
                out[key] = p
        return out


@dataclass
class AppConfig:
    """Everything the engine needs, loaded in one place."""

    settings: Settings
    weights: Weights
    taxonomy: SkillTaxonomy
    profile: Profile
    evidence: ProjectEvidence

    @classmethod
    def load(cls, config_dir: Optional[Path] = None) -> "AppConfig":
        global CONFIG_DIR
        if config_dir is not None:
            CONFIG_DIR = Path(config_dir)
        return cls(
            settings=Settings.load(),
            weights=Weights.load(),
            taxonomy=SkillTaxonomy.load(),
            profile=Profile.load(),
            evidence=ProjectEvidence.load(),
        )
