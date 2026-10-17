# Stage 5 — Daily usage

## The short version

For each new job:

```powershell
cd D:\ats-resume-agent
.\.venv\Scripts\ats.exe tailor --jd "C:\path\to\job-description.txt"
```

That single command: analyses your master resume against the posting, scores it,
picks your two most relevant projects, rewrites the objective, reorders your
skills, compiles the PDF, verifies it is one A4 page, and writes the report.

## Giving it a job description

**From a file** (`.txt`, `.pdf`, `.docx` all work):

```powershell
.\.venv\Scripts\ats.exe tailor --jd "D:\job.txt"
.\.venv\Scripts\ats.exe tailor --jd "C:\Users\balaj\Downloads\Luxmor AI Technologies JD.pdf"
```

**By pasting text** — save it first, then pass the path. For a one-off you can
pass the text inline:

```powershell
.\.venv\Scripts\ats.exe analyze --resume templates\master_resume.tex --jd-text "Requirements: Node.js, PostgreSQL. Preferred: Docker."
```

Keeping job descriptions in `data\jds\` makes them reusable:

```powershell
notepad data\jds\zoho.txt        # paste the posting, save
.\.venv\Scripts\ats.exe tailor --jd data\jds\zoho.txt
```

## Where everything is saved

Each run creates one folder under `output\`:

```
output\software-engineer-backend-node-js-20261015-123816\
    report.md                     <- read this first: full analysis + every edit explained
    analysis.json                 <- machine-readable, your resume as scored
    analysis_after.json           <- machine-readable, the tailored resume as scored
    Balaji_M_Zoho_Corporation.tex <- the tailored LaTeX
    Balaji_M_Zoho_Corporation.pdf <- the compiled, verified one-page A4 PDF
    Balaji_M_Zoho_Corporation.log <- raw LaTeX log, so nothing is hidden
```

Nothing overwrites anything. Your master template and your original resume in
`Downloads` are never modified.

## The commands

| Command | When to use it |
|---|---|
| `ats doctor` | First thing on a new machine, or when something breaks |
| `ats analyze -r <resume> -j <jd>` | Analysis only, no files generated from your resume |
| `ats tailor -j <jd>` | The main workflow: tailor + compile + validate |
| `ats tailor -j <jd> --no-compile` | Produce the `.tex` only (no LaTeX installed) |
| `ats check -r <resume>` | Just the ATS readability checks |
| `ats projects -j <jd>` | Which of my projects fit this posting, ranked |
| `ats extract -r <file.pdf>` | Debug a PDF that extracts badly |
| `ats review --analysis <run>\analysis_after.json` | Optional local-model second opinion |
| `ats models` | What Ollama models you have, and what to pull |

Useful flags:

```powershell
--projects 3        # keep three projects instead of two
--json              # machine-readable output on stdout, for agents
--objective "..."   # replace the generated objective with your own sentence
--out D:\somewhere  # write results elsewhere
```

## Using it from Antigravity or GitHub Copilot

Every command supports `--json`, so the agent can read structured results
instead of scraping prose. Paste this into your agent:

> You have a local ATS resume tool at `D:\ats-resume-agent`. Its CLI is
> `.\.venv\Scripts\ats.exe`. To analyse a job, run:
>
> `.\.venv\Scripts\ats.exe tailor --jd "<path to job description>" --json`
>
> It returns JSON with `before_score`, `after_score`, `tex`, `pdf`, `compile`
> (including `page_count` and `success`), `edits`, and `out_dir`. Always check
> `compile.success` is true and `compile.page_count` is 1 before telling me it
> worked. Never report success unless the JSON says so.
>
> If `compile.success` is false, show me `compile.errors`. If `page_count` is
> greater than 1, show me the action list from `report.md` in `out_dir` and ask
> me which bullet to trim — do not delete content yourself.
>
> To see what it changed and why, read `report.md` in `out_dir`.
>
> Never edit `templates\master_resume.tex` without asking me first.

A worked example of the same flow by hand:

```powershell
.\.venv\Scripts\ats.exe tailor --jd data\jds\zoho.txt --json | ConvertFrom-Json |
    Select-Object before_score, after_score, out_dir,
        @{n='pages';e={$_.compile.page_count}},
        @{n='compiled';e={$_.compile.success}}
```

## Updating your candidate profile

Edit `config\profile.yaml` — contact details, education, CGPA, graduation year,
languages, and the nine-section order. These values override anything the engine
guesses from a document.

If a report says your graduation year or CGPA is wrong, fix it there rather than
in the `.tex`; the next run picks it up.

## Updating your project evidence

`data\projects\evidence_base.yaml` is the record of what each project actually
does. It drives three things: which technologies count as *proven*, which claims
are flagged as unsupported, and which projects get selected.

Each project has:

| Field | Meaning |
|---|---|
| `tech` | Technologies verified in the source. These earn full credit |
| `tech_weak` | Mentioned but not verified. Claiming these raises a warning |
| `claims_to_avoid` | Sentences you must not put on a resume, shown as advisories |
| `evidence_bullets` | Documentation-backed achievements, used if a project is not in your `.tex` |
| `best_for_roles` | Role families this project supports, used for ranking |

When you finish a new project, add an entry. When a technology stops being
accurate, move it from `tech` to `tech_weak` — the engine will then warn you if a
resume still claims it.

## Teaching it new vocabulary

If a report marks something as *missing* that you know you have, add the synonym
to `config\skills.yaml`:

```yaml
canonical:
  YourTechnology: ["Synonym One", "Synonym Two", "abbreviation"]
```

Then re-run. Matching is longest-alias-first with word boundaries, so
`JavaScript` never triggers `Java`.

## Tuning the scoring

`config\weights.yaml` holds the nine dimension weights (they must sum to 100),
the credit each match status earns, and the hard-gate caps. Change them and the
report will explain the new result. The default weighting is documented in
`README.md`.

## Day-to-day tips

- **Re-run `ats analyze -r templates\master_resume.tex -j <jd>` first** for a
  posting you are unsure about. It tells you whether tailoring is worth the
  effort and what the two-project limit will cost you.
- **Read "Evidence lost" actions.** Trimming to two projects sometimes removes
  the only support for a mandatory skill. The report names it and tells you
  whether to keep the project or add the skill to your skills list — truthfully.
- **Check `confidence`.** If it says `low`, the PDF or DOCX did not extract
  cleanly. Run `ats extract -r <file>` and look at the text before trusting any
  number.
- **The Ollama review is a suggestion, not fact.** A 3B model can invent
  technologies. The deterministic analysis is the authoritative part.
