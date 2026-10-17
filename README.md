# ats-resume-agent

A fully local, explainable ATS resume analyser and LaTeX-preserving resume
tailorer for Windows. Your resume and job descriptions never leave your machine.

- **No cloud APIs, no accounts, no uploads.** Scoring is plain Python.
- **No GPU, no PyTorch, no model download required.** The deterministic engine
  runs on a CPU in well under a second. A local Ollama model is an optional
  extra, never a dependency.
- **Your LaTeX template is preserved.** Document class, page size, margins,
  fonts, custom commands, contact block, heading style and the nine-section
  order are copied through untouched.
- **One-page A4 is enforced and verified**, not assumed: the PDF is compiled and
  its page count and page size are measured. Overflow is fixed by tightening
  spacing, never by deleting content or shrinking the font.

## What it produces

For each job, one folder under `output/` containing:

| File | Contents |
|---|---|
| `report.md` | The full human-readable analysis and explanation of every edit |
| `analysis.json` | Machine-readable findings (before tailoring) |
| `analysis_after.json` | Machine-readable findings (after tailoring) |
| `<Name>_<Role>.tex` | The tailored LaTeX resume |
| `<Name>_<Role>.pdf` | The compiled, verified one-page PDF |
| `<Name>_<Role>.log` | The raw LaTeX log, so nothing is hidden |

## Install

```powershell
cd D:\ats-resume-agent
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
```

See `SETUP_WINDOWS.md` for prerequisites (MiKTeX, optional Ollama),
troubleshooting and clean uninstall.

## Use

```powershell
# 1. Check the environment
.\.venv\Scripts\ats doctor

# 2. Analyse only (no files generated, maximum detail)
.\.venv\Scripts\ats analyze --resume templates\master_resume.tex --jd data\jds\myjob.txt

# 3. Tailor + compile + verify
.\.venv\Scripts\ats tailor --jd data\jds\myjob.txt

# 4. Just the ATS readability checks
.\.venv\Scripts\ats check --resume templates\master_resume.tex

# 5. Which projects fit this posting?
.\.venv\Scripts\ats projects --jd data\jds\myjob.txt

# 6. Optional local-model second opinion
.\.venv\Scripts\ats review --analysis output\<run>\analysis_after.json
```

Every command accepts `--json` for agent consumption.

## How the score works

Nine dimensions are scored independently and reported separately. The headline
number is a weighted summary of them, never a black box.

| Dimension | Weight |
|---|---|
| Required skill coverage | 28 |
| Preferred skill coverage | 8 |
| Responsibility / task alignment | 14 |
| Relevant project evidence | 14 |
| Education and eligibility | 8 |
| Experience and seniority | 5 |
| Keyword coverage and terminology | 10 |
| ATS parsing and readability | 6 |
| Unsupported claims and contradictions | 7 |

Weights live in `config/weights.yaml` and must sum to 100.

### The rules that matter

- **A skill proved by a project is worth more than one merely listed.**
  `matched` earns full credit, `listed_only` earns 0.6, `partial` (an adjacent
  technology is present) earns 0.35.
- **Preferred is never scored as mandatory.** The job-description parser
  classifies each technology as required, preferred or optional, and records the
  exact posting line that justified the decision (`jd_context` in the JSON).
- **Repetition is not proficiency.** Keyword coverage is presence-based;
  repeating a term does not raise it.
- **Hard gates cap the score and are always disclosed.** A missing mandatory
  stack, a graduation batch that excludes you, or an unreadable PDF caps the
  overall score, and the report shows both the capped and uncapped totals.
- **Unsupported claims are penalised.** Every skill claimed in a project bullet
  is checked against `data/projects/evidence_base.yaml`, which was compiled from
  your project documentation and includes an explicit "claims to avoid" list.

## Configuration

| File | Purpose |
|---|---|
| `config/profile.yaml` | Your verified facts: contact, education, section order |
| `config/weights.yaml` | Scoring weights, credit table, hard gates |
| `config/skills.yaml` | Skill taxonomy and aliases - extend this when a synonym is missed |
| `config/settings.yaml` | Paths, pdflatex, optional Ollama |
| `data/projects/evidence_base.yaml` | Documented project evidence used for claim checking |

## Privacy

`src/ats/llm.py` refuses to contact any host that is not loopback
(`127.0.0.1`, `localhost`, `::1`). There is no telemetry, no analytics and no
update check anywhere in this codebase. Verify it yourself:

```powershell
findstr /s /i /c:"http" src\ats\*.py
```

The only outbound requests are to your own Ollama server, and only when you run
`ats review`.

## Disclaimer

Scores are produced by documented rules, not by a real ATS. No ATS vendor's
algorithm is reproduced, and no score predicts or guarantees a shortlisting
decision.
