"""Ad-hoc inspector used while tuning the engine."""

import json
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "output/test-zoho/analysis.json"
d = json.load(open(path, encoding="utf-8"))

print("role_family:", d["job"]["role_family"])
print("required  :", d["job"]["required_skills"])
print("preferred :", d["job"]["preferred_skills"])
print("optional  :", d["job"]["optional_skills"])
print()

print("PROJECT RANKING")
for p in d["projects"]:
    print("  {:5.1f} sel={:5} {:42} overlap={}".format(
        p["relevance"], str(p["selected"]), p["display_name"][:42], p["tech_overlap"]))
print()

ci = [c for c in d["categories"] if c["key"] == "claim_integrity"][0]
print("INTEGRITY score={} breakdown={}".format(ci["score"], ci["details"]["penalty_breakdown"]))
for f in ci["details"]["findings"][:12]:
    print("   - {} | {} | {}".format(f["type"], f["project"][:30], f["skill"]))
print()

print("RESPONSIBILITIES")
for r in d["responsibilities"]:
    print("  {:.2f} covered={:5} {}".format(r["similarity"], str(r["covered"]), r["text"][:78]))
print()

print("SKILLS")
for s in d["skills"]:
    print("  {:10} {:12} {:14} {}".format(s["status"], s["importance"], s["skill"][:24], s["surfaces"]))
