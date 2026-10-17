# Stage 4 — Test results

All commands below were actually run on this machine on 2026-10-15. Nothing here
is projected or assumed.

## Automated suite

```
> .\.venv\Scripts\python.exe -m pytest -q
...........................................                              [100%]

43 tests: 21 in tests/test_scoring.py, 22 in tests/test_parsing_and_tailoring.py
```

Run only the fast tests (skips the LaTeX compile test):

```powershell
.\.venv\Scripts\python.exe -m pytest -m "not slow" -q
```

## Required scenarios

Run with `.\.venv\Scripts\python.exe scripts\run_test_cases.py`

| # | Scenario | Overall | Raw | Gate | Confidence | Hand-reasoned expectation | Match? |
|---|---|---|---|---|---|---|---|
| 1 | Strong match (Node.js backend) | **71.7** | 71.7 | none | medium | high, 60–90 | ✅ |
| 2 | Moderate match (Java/Spring Boot) | **44.4** | 44.4 | required coverage 35% | medium | mid, 40–65 | ✅ |
| 3 | Poor match (ML engineer) | **25.2** | 25.2 | required coverage 0% | medium | low, <40 | ✅ |
| 4 | Missing mandatory technology | **31.6** | 31.6 | 5 of 7 mandatory absent | medium | well below a match | ✅ |
| 5 | Graduation batch excludes candidate | **40.0** | 70.6 | **capped at 40** | medium | hard eligibility failure | ✅ |
| 6 | Broken / scanned PDF text | **29.4** | 29.4 | extraction unreliable | **low** | untrustworthy, flagged | ✅ |
| 7 | Skills listed, no project evidence | **47.1** | 47.1 | required coverage 51% | medium | inflated without evidence | ✅ |
| 8 | Many optional technologies | **56.7** | 56.7 | **no cap** | medium | nice-to-haves must not gate | ✅ |

### Scenario 5 in detail (the clearest gate)

The posting requires the 2024–2025 batch; the candidate graduates in 2027.

```
overall = 40.0   raw = 70.6
GATE: Capped at 40: Graduation year 2027 is outside the required batch 2024-2025.
      This is an explicit eligibility criterion.
```

The candidate otherwise matches 80% of the required skills, so the uncapped score
was 70.6. The cap is what stops an ineligible candidate being told they are a
strong fit.

### Scenario 8 in detail (optional must not be mandatory)

A posting listing 17 "nice to have" technologies: **no gate is applied**, and the
engine classifies only the three genuinely-required items as required. Verified
by `test_many_optional_technologies_do_not_gate`.

## Repetition check

Does pasting a keyword many times raise the score?

| Variant | Overall | Keyword coverage | Required coverage |
|---|---|---|---|
| baseline | 71.7 | 66.7 | 81.5 |
| `Docker` ×120 appended | 71.7 (**+0.0**) | 66.7 | 81.5 |
| `Node.js` repeated in place | 71.7 (**+0.0**) | 66.7 | 81.5 |
| every required term ×20 | 71.7 (**+0.0**) | 66.7 | 81.5 |

**Zero change in every case.** Coverage is presence-based; repetition earns
nothing.

## One-page A4 verification

```
> .\.venv\Scripts\ats.exe tailor --jd data\jds\zoho_backend_strong.txt
Score: 71.7 -> 69.3
Compiled and verified: 1 page, 210x297 mm, fit level 5
```

Measured from the produced PDF, not inferred:

- pages: **1**
- page size: **210.0 × 297.0 mm** (A4)
- missing glyphs: none
- fit level 5 → margin 1.00 cm, line spacing 0.93, **font still 11pt**

The master template is 2 pages on its own (2971 + 1846 = 4817 non-space
characters); the tailored version fits one page at 3189 characters with the font
size untouched.

## End-to-end run

```
> .\.venv\Scripts\ats.exe tailor --jd data\jds\zoho_backend_strong.txt
Score: 71.7 -> 69.3
Compiled and verified: 1 page, 210x297 mm, fit level 5
```

Produced:

| File | Size |
|---|---|
| `Balaji_M_Zoho_Corporation.pdf` | 67.8 KB |
| `Balaji_M_Zoho_Corporation.tex` | 6.1 KB |
| `report.md` | 17.2 KB |
| `analysis.json` | 39.9 KB |
| `analysis_after.json` | 41.4 KB |
| `Balaji_M_Zoho_Corporation.log` | 15.7 KB |

Template preservation was verified programmatically: the preamble is
**byte-identical** to the input (`test_preamble_is_preserved_byte_for_byte`), and
all nine sections survive in the required order
(`test_tailoring_preserves_all_nine_sections`).

## Optional local model

```
> .\.venv\Scripts\ats.exe review --analysis output\...\analysis_after.json
Review from qwen2.5:3b-instruct (local)
... 44 seconds
```

It ran fully on the CPU at **44 s per call**. Honest assessment: its point (a)
was useful, but its suggested wording invented *"Jest and Mocha"*, which are not
in the evidence base. The CLI therefore prints an explicit warning that the
model can hallucinate and the deterministic analysis is authoritative.

---

## Bugs found and fixed during testing

These are recorded because they were real defects, not hypotheticals. Each now
has a regression test.

| # | Symptom | Root cause | Fix |
|---|---|---|---|
| 1 | **Mandatory skills reported as preferred** — `Node.js`, `Express.js`, `PostgreSQL` all classified "nice to have" | A blank line after a heading reset the section context, so "Requirements:" was discarded | Blank lines no longer end a section |
| 2 | Mandatory skills *skipped entirely* | `_classify_heading` matched the bullet `- Must have strong experience with…` because it starts with "must have", so the parser `continue`d before extracting skills | Added the `_is_heading_shaped` guard that was written for exactly this |
| 3 | Required skills deleted from the required list | A skill named once as required *and* once incidentally was removed from `required` | Precedence inverted: **required wins** |
| 4 | Every project scored 0 relevance; 35 false "undocumented technology" claims | Documentation entries are verbose (`"Node.js >=18.0.0 (native Fetch and ESM)"`) and were looked up as whole-string aliases | Detect known skills *inside* each entry |
| 5 | `Express.js`, `Cloud Firestore`, `Groq API` falsely flagged as unsupported claims | Prose sentences in `tech_weak` were scanned for skill names, so *"Live Groq API calls — …were not made"* marked Groq API as disclaimed | A skill counts as disclaimed only if it is the leading subject and little else remains |
| 6 | Integrity score pinned at 0 | 35 low-severity notes × 6 points = 210 penalty | Low-severity penalty capped at 24; only contradicted claims carry real weight |
| 7 | Every "claims to avoid" warning fired on every resume | Matched the first three long words of the warning text (`claim`, `app`, `uses`) | Advisories shown verbatim, never auto-triggered |
| 8 | Compile: `Missing \begin{document}` | The preamble split excluded the `\begin{document}` line | Preamble now includes it |
| 9 | Compile: `Lonely \item` | The skills reorderer moved `\resumeItemListStart` after `\resumeItemListEnd` | Only item *content* is permuted; every other line stays put |
| 10 | "No bullet points detected" on the engine's own output | `\resumeItem` was unwrapped without becoming a bullet | Custom resume macros mapped to real `\item`/`itemize` before unwrapping |
| 11 | `Authentication` reported missing while the resume said "Firebase Authentication" | Case-sensitive related-technology lookup (lowercase table vs mixed-case canonical) | Case-insensitive lookup |
| 12 | Tailored resume scored 9.5 points *below* the master for no good reason | Selection ignored that a project's own bullets were the only evidence for a required skill | Selection is now coverage-aware; gap narrowed to 2.4 points and is explained |
| 13 | PDF stayed 2 pages through every spacing attempt | The fit ladder only adjusted line spacing | Ladder extended to margins, then font size once, 10pt floor. Now fits at level 5 |
| 14 | MiKTeX hung until timeout | It was waiting for a package-install permission prompt | Documented `AutoInstall=1`; timeout raised and reported honestly |
| 15 | Windows console mangled `—` to `?` | cp1252 default | CLI forces UTF-8 |

## Known limitations

Stated plainly, because they affect how much you should trust a number.

1. **Keyword matching is wording-sensitive.** A synonym absent from
   `config/skills.yaml` reads as "missing". This is the most likely cause of a
   score that feels wrong. It is fixable by editing one file.

2. **Project relevance uses TF-IDF, which rewards shared vocabulary.** Two
   projects with genuinely different difficulty can score within a point of each
   other. Read the per-project reasons rather than the number.

3. **Responsibility alignment under-reports.** Only 2 of 5 duties matched for the
   strong-match posting. Inspecting them by hand: the uncovered ones are genuine
   gaps (no unit-testing or production-troubleshooting evidence anywhere in the
   resume). The engine is right, but it means this dimension drags on scores.

4. **`partial` credit is a judgement call.** RBAC earns partial credit when any
   authentication technology is present. Defensible, but generous.

5. **The score is rules, not a real ATS.** No vendor's algorithm is reproduced.
   It is a structured checklist with arithmetic attached.

6. **The fit ladder changes the layout.** Reaching one page can reduce margins to
   1.00 cm and line spacing to 0.93. The font size was not reduced here, but for
   a longer resume it can drop to 10pt. The report always states which rung was
   used, and content is never deleted.

7. **Trimming to two projects genuinely costs evidence.** Measured at −2.4 points
   on the strong-match posting. The report now names every skill that lost its
   support and what to do about it.

8. **The local model can hallucinate.** Demonstrated above. Its output is
   advisory and labelled as such.

9. **Not yet validated on DOCX input.** TXT, LaTeX and PDF paths are exercised by
   tests; the DOCX path shares the same downstream code but has only a smoke test.

10. **The evidence base is only as good as its documentation.** It was compiled
    from `D:\Prioject Information\`. Ten cross-source conflicts were recorded
    rather than resolved, including SkillBridge's chat persistence and a genuine
    `/ratings` vs `/reviews` security-rules mismatch.
