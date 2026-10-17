# Stage 1 — Repository research, verification and selection

**Date all figures were checked: 2026-10-15** (GitHub REST API, `User-Agent: dsh-research`).
Star/fork counts are a snapshot from that date and drift.

Nothing in this document is copied from a README without saying so. Every claim
is labelled:

- **[VERIFIED]** — read from actual source code or API metadata.
- **[CLAIMED]** — stated in a README/docs but not confirmed in source.
- **[NOT FOUND]** — searched for and absent.

---

## 1. The candidates you named

| Repository | Stars | Forks | License | Last push | Verdict |
|---|---|---|---|---|---|
| [srbhr/Resume-Matcher](https://github.com/srbhr/Resume-Matcher) | 28,669 | 5,073 | Apache-2.0 | 2026-10-13 | Maintained, but **no LaTeX support at all** |
| [thubpham/resume-matcher](https://github.com/thubpham/resume-matcher) | 0 | 0 | Apache-2.0 | 2025-11-04 | Copy of the above (identical `apps/`, `SETUP.md`, 11,357-byte LICENSE) |
| [hemgandhi13/ats_resume_analyzer](https://github.com/hemgandhi13/ats_resume_analyzer) | 1 | 1 | **NONE** | 2025-12-15 | **Rejected — no licence, no CLI** |
| [soumikamalisetti/resumatch-ai](https://github.com/soumikamalisetti/resumatch-ai) | 0 | 0 | **NONE** | 2026-07-01 | 4 files, Streamlit demo, unlicensed |
| [harisenthilkumar/resume-job-matching](https://github.com/harisenthilkumar/resume-job-matching) | 0 | 0 | **NONE** | 2026-08-04 | Unlicensed, Docker-heavy scaffold |

### srbhr/Resume-Matcher — the only serious one, and why it still does not fit

**[VERIFIED]** two-app repo: FastAPI backend + Next.js frontend. `apps/backend/pyproject.toml`
requires **Python ≥3.13**; frontend is **Next.js ^16.4.0 / React ^19.3.0**.
SQLite by default, PostgreSQL optional, Docker optional, ports 8000/3000.

**[VERIFIED] Zero telemetry.** 96 backend Python files and 198 frontend files were
grepped for `posthog|sentry|analytics|telemetry|mixpanel|segment|gtag|datadog|newrelic|umami|plausible|amplitude`.
No app-level analytics. The only external hosts are `api.openai.com` /
`auth.openai.com`, used by an optional, user-initiated "Sign in with ChatGPT".

**[VERIFIED] Ollama is first-class** — `LLM_PROVIDER=ollama`, `LLM_API_BASE=http://localhost:11434`.

**[VERIFIED] A real agent surface exists**: an MCP server (`resume-matcher-mcp`, 27 tools)
plus a full REST API under `/api/v1`.

**[VERIFIED] No LaTeX — and the README implies otherwise.** A tree-wide search for
`latex|\.tex$` returns exactly four files, none of which is LaTeX:
`resume-latex.tsx` is a **React component** whose own docstring says it is
*"reminiscent of the popular LaTeX résumé templates"*, plus its CSS module, a test,
and a preview PDF image. There is **no `.tex` generation, no LaTeX compilation, no
`pandoc`, no `tectonic`, no `pdflatex` dependency, and no LaTeX input parsing**.
Output is HTML/CSS rendered by headless Chromium via Playwright.

**[VERIFIED] Its scoring is simpler than it looks.** `WEIGHTS = {keyword_match: 0.40,
skills_coverage: 0.20, title_match: 0.15, section_completeness: 0.15, date_consistency: 0.10}`
and the metric is **whole-word keyword-set overlap** — explicitly no TF-IDF, no
embeddings, no LLM judge.

**[VERIFIED] Dependency footprint** is genuinely light: no torch, no
transformers, no scikit-learn, no GPU requirement. `onnxruntime`/`numpy` arrive
transitively via `markitdown`; Chromium only for PDF export.

**[VERIFIED] Windows is a solved problem** — 0 open issues about Windows install
failures; the historic docs gap ([#926](https://github.com/srbhr/Resume-Matcher/issues/926))
was closed by [PR #1021](https://github.com/srbhr/Resume-Matcher/pull/1021).

### Why Resume-Matcher is not the foundation

Your requirement #8 and #10 are non-negotiable: **preserve my LaTeX template** and
**produce a verified one-page A4 PDF from it**. Resume-Matcher has no LaTeX layer
whatsoever. Adopting it would mean:

1. Running a two-app web stack (uv + npm + Next.js 16 + React 19) to get scoring
   that is a strict subset of what you asked for, and
2. Writing the entire LaTeX tailoring, page-count enforcement and validation layer
   from scratch anyway, and
3. Requiring its frontend to be running for `verify_resume`, `tailor_and_verify`
   and `export_resume_pdf` to work — the MCP docs say so explicitly.

That is a large dependency for a small fraction of the deliverable. It is a good
product doing a different job.

### hemgandhi13/ats_resume_analyzer — rejected on two hard blockers

1. **No licence.** GitHub reports `"license": ""`; `LICENSE`, `LICENSE.md`,
   `LICENSE.txt` and `COPYING` all return 404. The README nevertheless states
   *"This project is licensed under the MIT License – see `LICENSE` for details"*
   and carries an MIT badge. That is a **false licence declaration**. The legal
   default is all rights reserved: no right to copy, modify or redistribute.
2. **No CLI.** No `cli.py`, no `__main__.py`, no `[project.scripts]`. `typer` is
   declared in both manifests and **never imported**. The only entrypoint is a
   Streamlit app. The brief's assumption that it has a CLI is simply wrong.

Also [VERIFIED]: `typer` and `instructor` are phantom dependencies, `config/domain_hints.yml`
is **0 bytes**, `tests/` contains **one test with one assertion** and CI never runs
pytest, the README's "lightweight mode" is contradicted by `USE_SEMANTIC=1` and
`LLM_ENABLE=1` defaults, and **Ollama is not supported** — there is no `base_url`
plumbing, `_have_any_llm_key()` gates the LLM path behind five *cloud* keys, and the
model selectbox silently rewrites any other choice to Anthropic Haiku.

---

## 2. Broader discovery

Beyond your list, 19 additional GitHub searches were run. Full detail is in the
companion file `offline-ats-resume-tools-research.md`. The strongest findings:

| Repository | Stars | License | Last push | Why it matters | Blocking weakness |
|---|---|---|---|---|---|
| [career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) | 74,681 | MIT | 2026-10-15 | Job fit scoring + LaTeX export, Ollama-native, Windows docs | A prompt/skill suite, not a library; ~97 MB; star count implausible for a 2026 repo |
| [MadsLorentzen/ai-job-search](https://github.com/MadsLorentzen/ai-job-search) | 46,845 | MIT | 2026-10-08 | Ranked shortlists, LaTeX CV, real ATS parseability check on the PDF text layer | README states *"Claude Code has no free tier"* — paid cloud agent |
| [Gsync/jobsync](https://github.com/Gsync/jobsync) | 1,406 | MIT | 2026-10-12 | Ollama by default, no API key, ships an MCP server | Full multi-user web app; no LaTeX |
| [sunnypatell/ats-screener](https://github.com/sunnypatell/ats-screener) | 175 | MIT | 2026-10-01 | Simulates **6 real ATS parsers** with distinct weights | Defaults to cloud Gemini; no LaTeX; no CLI |
| [Coflazo/calibrcv-cli](https://github.com/Coflazo/calibrcv-cli) | 2 | MIT | 2026-09-29 | Offline Ollama CLI, LaTeX output, algorithmic score with **no AI** | 2 stars — unproven |
| [dsk1ra/snipe-cli](https://github.com/dsk1ra/snipe-cli) | 4 | MIT | 2026-08-26 | Single Go binary, local Ollama, LaTeX render | Recommends a 30B model — not viable on 16 GB CPU |

**Excluded for mandatory cloud keys:** `jlifeng/JobPilot` (141★),
`espin086/GPT-Jobhunter` (95★, requires OpenAI embeddings),
`leooo-sketch/ai-job-copilot-edge` (122★), `JeevansS/resume-optimizer` (38★),
`liangdabiao/resume-matcher-agent-cn` (166★).

**Excluded on licence:** `sliday/resume-job-matcher` (**273★ but licence NULL**),
`vpk11/atscribe` (archived, no licence), `dannyyol/cvrise` (NOASSERTION).

### The gap this project fills

> The ecosystem splits into **unproven local-LLM LaTeX CLIs** (2–4 stars) and
> **popular LaTeX toolchains that require a paid cloud agent**. No repository was
> found that combines (a) genuine local-model/offline operation, (b) LaTeX-native
> output, and (c) real adoption. That intersection is the gap.

---

## 3. Comparison table

Scored against *your* requirements, not popularity.

| Criterion | srbhr/Resume-Matcher | hemgandhi13/ats_resume_analyzer | career-ops | This build |
|---|---|---|---|---|
| Maintenance | Active (2026-10-13) | Last push 2025-12-15 | Active | Yours |
| Licence | Apache-2.0 ✅ | **None** ❌ | MIT ✅ | MIT |
| Windows | ✅ documented | Untested | ✅ docs | ✅ built and tested here |
| Install complexity | High: uv + npm + Node 24 + Next.js 16 | Medium: Streamlit + torch | Medium: npx + Playwright | **Low: one `pip install -e .`** |
| CPU/RAM fit | Light backend, heavy frontend | torch stack ~2.5 GB | Node + Playwright | **~120 MB of wheels; no torch** |
| PDF / DOCX input | ✅ | ✅ | ✅ | ✅ |
| **LaTeX input** | ❌ | ❌ | Partial | ✅ |
| **LaTeX output preserving your template** | ❌ | ❌ | ❌ | ✅ byte-identical preamble |
| Keyword matching | Whole-word overlap | TF-IDF + optional embeddings | Agent-driven | ✅ taxonomy + TF-IDF, no AI needed |
| Semantic matching | ❌ (no embeddings) | Optional (torch) | LLM | ✅ TF-IDF + char n-gram, CPU only |
| Score explainability | 5 weighted sub-scores | 3 weights, hardcoded, undocumented in README | Prose only | ✅ **9 dimensions, configurable, per-skill JD citations** |
| Required vs preferred separation | ✗ (keyword lists) | Partial | ✗ | ✅ **explicit, with the justifying JD line** |
| Local Ollama | ✅ first-class | ❌ cloud-key gated | ✅ | ✅ **optional, loopback-only** |
| Fully offline runtime | ✅ | ⚠️ defaults to on | ⚠️ | ✅ **zero network calls** |
| Resume tailoring | HTML templates | Prompt generation | ✅ | ✅ **your LaTeX, reordered** |
| **One-page enforcement + verified page count** | ❌ | ❌ | Claimed | ✅ **compiled, measured, ladder-fitted** |
| Project selection (best 2 of N) | ❌ | ❌ | ❌ | ✅ coverage-aware ranking |
| Unsupported-claim detection | ❌ | ❌ | ❌ | ✅ against your project docs |
| Agent-drivable | ✅ MCP + REST | ❌ Streamlit only | ✅ skills | ✅ **CLI with `--json` on every command** |
| Tests | Has tests | 1 test, CI never runs it | — | **43 tests, all passing** |
| Privacy risk | Clean (verified) | Clean | Cloud agent | **Clean; loopback enforced in code** |

---

## 4. Decision

**No inspected repository meets the requirements, so the primary foundation is a
purpose-built engine in `D:\ats-resume-agent`, and no third-party code was copied.**

The reasoning, stated plainly:

- The one maintained, permissively licensed candidate (Resume-Matcher) has **zero
  LaTeX capability**, which is the core of your request. Building on it would add a
  two-app web stack and still leave the hard parts unwritten.
- The most topically relevant candidate (ats_resume_analyzer) is **legally
  unusable** and has **no CLI**.
- The remaining leads are 0-star, unlicensed, or archived.
- The broader search confirmed the specific gap: local + LaTeX-native + explainable
  is unoccupied.

**What was reused.** Ideas and interfaces only — Apache-2.0's parse-check severity
model informed the ATS checks, and Resume-Matcher's MCP-tool design informed the
`--json` CLI contract. No code was copied, so no attribution notices are required.
Resume-Matcher remains a legitimate optional companion: its MCP server could serve
as a second opinion on parseability, and its parser could be added as an alternative
PDF extractor later.

### Claims that could not be verified

| Claim | Status |
|---|---|
| Resume-Matcher "100+ LLMs" | **[CLAIMED]** Its own `Literal` enum accepts exactly **11** providers; the rest rides on LiteLLM inside `openai_compatible` |
| Resume-Matcher "Node 24+" | **[CLAIMED]** No `engines` field anywhere |
| career-ops 74,681★ / ai-job-search 46,845★ | API returned these numbers, but they are implausible for repos created in 2026. **Treat as unvalidated** |
| ats_resume_analyzer "MIT licence" | **[VERIFIED FALSE]** — the referenced file does not exist |
| ats_resume_analyzer "lightweight mode, no LLM" | **[VERIFIED FALSE]** — `USE_SEMANTIC` and `LLM_ENABLE` both default to on |
| "Section-aware weighting" (ats_resume_analyzer) | **[NOT FOUND]** — `context="resume"` is a hardcoded literal |
| Runtime performance of any candidate | **Not measured** — no candidate was executed |

### What could not be checked

- No authenticated GitHub code search, so "no telemetry" claims rest on fetching
  and grepping complete file sets rather than a true repo-wide search.
- No third-party repository was installed or run. Every functional claim about them
  comes from their source code, not from execution.
