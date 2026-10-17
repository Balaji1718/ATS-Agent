# Windows setup guide

Everything below was executed on this machine. Versions are the ones actually
installed at the time of writing, not estimates.

| Component | Version installed | Required? | Purpose |
|---|---|---|---|
| Python | 3.12.10 | **Yes** | Runs the engine |
| MiKTeX | 25.12 | Only to compile PDFs | Compiles the tailored `.tex` |
| Ollama | 0.40.4 | No | Optional second-opinion review |
| `qwen2.5:3b-instruct` | 1.9 GB | No | The model used for that review |

> **Python version matters.** This machine has 3.14, 3.13 and 3.12 installed.
> Use **3.12**. The dependency set is verified against 3.12; newer interpreters
> are not guaranteed to have wheels for every package yet.

---

## 1. Prerequisites

### Python 3.12

Check what you already have:

```powershell
py -0
```

If `-V:3.12` is missing:

```powershell
winget install --id Python.Python.3.12 --exact --accept-package-agreements --accept-source-agreements
```

### MiKTeX (only needed for PDF output)

Check first — it may already be installed:

```powershell
Get-Command pdflatex -ErrorAction SilentlyContinue
Test-Path "$env:LOCALAPPDATA\Programs\MiKTeX\miktex\bin\x64\pdflatex.exe"
```

If neither is present:

```powershell
winget install --id MiKTeX.MiKTeX --exact --accept-package-agreements --accept-source-agreements
```

**Critical next step.** MiKTeX otherwise stops and asks permission every time it
needs a LaTeX package, which makes automated compilation hang:

```powershell
$mx = "$env:LOCALAPPDATA\Programs\MiKTeX\miktex\bin\x64"
& "$mx\initexmf.exe" --set-config-value "[MPM]AutoInstall=1"
```

Then warm the package cache once (this took ~90 seconds the first time and pulls
the packages the resume template needs):

```powershell
& "$mx\pdflatex.exe" -interaction=nonstopmode -version
```

### Ollama (optional)

```powershell
winget install --id Ollama.Ollama --exact --accept-package-agreements --accept-source-agreements
```

Start it and pull a small model that fits 16 GB of RAM comfortably:

```powershell
& "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" serve
# in a second terminal:
& "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" pull qwen2.5:3b-instruct
```

CPU-only guidance for this machine (Ryzen 5 7520U, 16 GB, no GPU):

| Model | Size | Notes |
|---|---|---|
| `gemma2:2b` | ~1.6 GB | Fastest; lightest reasoning |
| `qwen2.5:3b-instruct` | ~1.9 GB | **Used here.** Good instruction following |
| `llama3.2:3b-instruct` | ~2 GB | Solid general alternative |
| `qwen2.5:7b-instruct` | ~4.5 GB | Better quality, noticeably slower on 4 cores |

Measured on this machine: one `ats review` call with `qwen2.5:3b-instruct` took
**44 seconds**. Do not expect chat-like latency.

---

## 2. Install the agent

```powershell
cd D:\ats-resume-agent
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e .
```

Verify:

```powershell
.\.venv\Scripts\ats.exe doctor
```

Expected output (abridged):

```
  Python                : 3.12.10
  Scoring weights sum   : 100.0
  Skill taxonomy        : 153 canonical skills
  Evidence projects     : findback, airquality_analytics, healthguardian_ai, skillbridge, spendpilot
  Master LaTeX resume   : D:\ats-resume-agent\templates\master_resume.tex
  pdflatex              : ...\MiKTeX\miktex\bin\x64\pdflatex.exe
  Ollama (http://127.0.0.1:11434): up, models: qwen2.5:3b-instruct
```

`pdflatex` missing → the engine still analyses; it just cannot produce a PDF.
`Ollama` unavailable → everything except `ats review` still works.

---

## 3. Your master resume

Your original file was **never modified**. The setup created:

| Path | What it is |
|---|---|
| `templates/original/master_resume.original.tex` | A byte-for-byte copy of your file |
| `templates/master_resume.tex` | The working template the engine tailors |

Exactly two changes were made to produce the working template, and you can see
them by diffing the two files:

1. Education year `2023--2026` → `2027 (Expected)`.
   Your stated profile says graduation in 2027, and your most recent tailored
   file (`Balaji_M_Bank_of_America_*.tex`, dated after the master) already said
   `2027 (Expected)`. The master was stale. **Confirm this is right.**
2. An empty `\section*{Volunteer Experience}` was inserted before `Languages`,
   so all nine sections you specified exist in the required order.

To use a different file:

```powershell
.\.venv\Scripts\ats.exe init-master --from "C:\path\to\your\resume.tex" --force
```

The engine refuses to tailor a file whose `\section*{}` structure it cannot
parse, rather than guessing.

---

## 4. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `No module named ats` | Package not installed | `.\.venv\Scripts\python.exe -m pip install -e .` |
| `pdflatex was not found` | MiKTeX absent or not on PATH | Install MiKTeX; `ats doctor` searches the standard locations automatically |
| Compilation hangs, then `timed out` | MiKTeX waiting for a package-install prompt | Set `AutoInstall=1` (above) |
| `LaTeX Error: Missing \begin{document}` | Only possible if the template is malformed | Check the `.tex` has no stray content before `\documentclass` |
| `Lonely \item` | Custom list macros the engine does not know | Add them to `TEX_RESUME_MACROS` in `src/ats/extract.py` |
| PDF is 2 pages | Content genuinely exceeds one page at the floor layout | Read the report's action list; remove or shorten a bullet. The engine will not shrink the font below 10pt or delete content |
| Score seems too low | A synonym is not in the taxonomy | Add it to `config/skills.yaml` under the right canonical skill |
| `Refusing to contact non-local host` | Ollama host is not loopback | Intended. Set `ollama.host` to `http://127.0.0.1:11434` |
| Console shows `?` instead of `—` | Old console encoding | The CLI forces UTF-8; if it persists, run `chcp 65001` |

### Verify nothing is sent anywhere

```powershell
cd D:\ats-resume-agent
Select-String -Path src\ats\*.py -Pattern "https?://" | Select-Object -ExpandProperty Line
```

The only non-loopback strings are documentation URLs and the MiKTeX/TeX Live
*paths* in `latex.py`. The single outbound request the tool can make is
`POST http://127.0.0.1:11434/api/generate`, and only from `ats review`.

---

## 5. Clean uninstall

```powershell
# 1. Remove the virtual environment (the only thing pip installed)
cd D:\ats-resume-agent
Remove-Item -Recurse -Force .venv

# 2. Remove the editable-install metadata, if any
Remove-Item -Recurse -Force *.egg-info -ErrorAction SilentlyContinue

# 3. Your own data - review before deleting
Remove-Item -Recurse -Force output, backups -ErrorAction SilentlyContinue
# templates/original/ holds your untouched resume. Keep it, or move it first.

# 4. Optional: remove MiKTeX (only if you did not have it before)
winget uninstall --id MiKTeX.MiKTeX

# 5. Optional: remove Ollama and the model weights (~1.9 GB)
ollama rm qwen2.5:3b-instruct
winget uninstall --id Ollama.Ollama
Remove-Item -Recurse -Force "$env:USERPROFILE\.ollama\models"
```

Your original resume at
`C:\Users\balaj\Downloads\Balaji_M_Common_Referral_Resume_Revised.tex` was never
touched and needs no cleanup.

---

## 6. Backups

Before any command overwrites an existing master template, the previous file is
copied to `backups/` with a timestamp. Generated resumes are always written to a
new timestamped folder under `output/`; nothing overwrites your inputs.
