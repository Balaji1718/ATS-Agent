"""Show how a fixture job description is classified and scored."""

import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

from ats.config import AppConfig
from ats.pipeline import analyse

config = AppConfig.load()
name = sys.argv[1] if len(sys.argv) > 1 else "jd_missing_mandatory.txt"
jd_text = (REPO / "tests" / "fixtures" / name).read_text(encoding="utf-8")
resume = Path(sys.argv[2]) if len(sys.argv) > 2 else (REPO / "templates" / "master_resume.tex")

result = analyse(resume, jd_text, config)
report = result.report
print("JD:", name)
print("required :", report.job.required_skills)
print("preferred:", report.job.preferred_skills)
print("optional :", report.job.optional_skills)
print("grad window:", report.job.grad_year_min, report.job.grad_year_max)
print("degree:", report.job.required_degree)
print("exp years:", report.job.min_experience_years)
print("gates:", report.gates_applied)
print("overall:", report.overall, "raw:", round(report.raw_overall, 1))
for c in report.categories:
    print(f"   {c.label:34} {c.score:6.1f}  w={c.weight:g}")
print("skills:")
for s in report.skills:
    print(f"   {s.status:12} {s.importance:10} {s.skill}")
