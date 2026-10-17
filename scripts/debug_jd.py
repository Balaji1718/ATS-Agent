"""Debug the JD parser's section and importance decisions."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ats.config import AppConfig
from ats.jd_parse import (
    _classify_heading,
    _importance_for,
    _logical_lines,
    PREFERRED_INLINE,
    REQUIRED_INLINE,
)
from ats.skills import SkillMatcher

path = sys.argv[1] if len(sys.argv) > 1 else "data/jds/zoho_backend_strong.txt"
text = Path(path).read_text(encoding="utf-8")

config = AppConfig.load()
matcher = SkillMatcher(config.taxonomy)

lines = _logical_lines(text)
total = len(lines)
section = None
print("{:3} {:12} {:10} {}".format("idx", "heading", "section", "line"))
print("-" * 100)
for idx, line in enumerate(lines):
    if not line:
        print("{:3} {:12} {:10} {}".format(idx, "(blank)", str(section), ""))
        continue
    heading = _classify_heading(line)
    if heading == "responsibilities":
        section = "responsibilities"
    elif heading in ("required", "preferred", "optional"):
        section = heading
    found = matcher.find_canonical(line)
    imp = _importance_for(line, section, idx, total) if found else ""
    print("{:3} {:12} {:10} {}".format(idx, str(heading), str(section), line[:70]))
    if found:
        print("      -> skills={} importance={} pref_inline={} req_inline={}".format(
            found, imp,
            bool(PREFERRED_INLINE.search(line)), bool(REQUIRED_INLINE.search(line))))
