# ATS Resume Agent

ATS Resume Agent has two actual surfaces in this repository:

1. **Local CLI engine** (`src/ats/`) - deterministic Python resume analysis,
   explainable scoring, and LaTeX-preserving one-page A4 tailoring.
2. **Web workspace** (`web/frontend/`, `web/backend/`, `supabase/`) - a React
   + Vite dashboard backed by Express/TypeScript, Supabase Auth/PostgreSQL/RLS/
   Storage, and optional provider integrations.

The surfaces share the Python engine, but they have different privacy,
account, and cloud-service requirements.

## 1. Local CLI engine

The local CLI is the fully local surface:

- Deterministic Python scoring with documented rules.
- LaTeX template preservation and one-page A4 PDF verification.
- Optional local Ollama review.
- No cloud API, account, or upload is required for CLI mode.
- No GPU, PyTorch, or model download is required for deterministic scoring.

The local CLI's privacy statement is intentionally limited to this surface.
The web workspace is not covered by the CLI-only "no cloud APIs, no accounts,
no uploads" contract.

### CLI install

```powershell
py -3.12 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -e .
```

### CLI use

```powershell
& .\.venv\Scripts\ats doctor
& .\.venv\Scripts\ats analyze --resume templates\master_resume.tex --jd data\jds\myjob.txt
& .\.venv\Scripts\ats tailor --jd data\jds\myjob.txt
& .\.venv\Scripts\ats check --resume templates\master_resume.tex
& .\.venv\Scripts\ats projects --jd data\jds\myjob.txt
& .\.venv\Scripts\ats review --analysis output\<run>\analysis_after.json
```

The CLI supports JSON output for agent consumption. Optional Ollama review is
loopback-only and never required for deterministic analysis.

## 2. Web workspace

The web workspace is a separate cloud-aware application surface:

- React + Vite frontend.
- Express + TypeScript backend.
- Supabase Auth for user sessions.
- Supabase PostgreSQL with RLS for user-scoped data.
- Supabase Storage for user artifacts.
- BYOK provider keys encrypted server-side, with optional provider fallback.
- The Python ATS engine remains the scoring authority.

The web workspace can require accounts, cloud APIs, Supabase, and provider
accounts. Its provider keys and user data are not equivalent to the local CLI's
offline contract.

## Current Verification Status

Verified on 2026-12-24:

- `python -m pip install -e ".[dev]"` - passed.
- `python -m pytest -m "not slow"` - 36 passed, 6 failed, 1 deselected.
  - Five failures are caused by intentionally excluded local
    `data/projects/evidence_base.yaml` fixtures.
  - One failure is a test gap because
    `tests/fixtures/resume_skills_only.tex` is absent.
- Web checks (`typecheck`, `test`, and `build`) were not re-run in that pass.

The October 2026 `TEST_RESULTS.md` and `PROJECT_AUDIT.md` reports are
historical reports, not current proof of the 2026-12-24 repository state.

## Deeper documentation

- [Web workspace guide](README_WEB.md)
- [CLI usage](USAGE.md)
- [Windows setup](SETUP_WINDOWS.md)
- [Cloud deployment](DEPLOYMENT_CLOUD.md)
- [Historical project audit](PROJECT_AUDIT.md)
- [Historical test results](TEST_RESULTS.md)

## Disclaimer

Scores are produced by documented rules, not by a real ATS vendor algorithm.
No score predicts or guarantees a shortlisting decision.
