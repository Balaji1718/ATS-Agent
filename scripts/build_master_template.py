"""Build the canonical master template from the user's own LaTeX file.

This makes the template change auditable: it reads the user's original file,
applies exactly two documented edits, and writes both a pristine copy of the
original and the working template.

Edits applied
-------------
1. Education year  ``2023--2026``  ->  ``2027 (Expected)``
   The user's stated profile says graduation in 2027, and their most recent
   tailored file (Balaji_M_Bank_of_America_*.tex, dated after the master) already
   says "2027 (Expected)". The master file was stale.
2. Insert an empty ``\\section*{Volunteer Experience}`` immediately before
   ``\\section*{Languages}``, so the template contains all nine sections in the
   order the user specified, including the currently-empty one.

Everything else - document class, page size, margins, fonts, custom commands,
contact block, heading style and section order - is preserved verbatim.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

REPO = Path(r"D:\ats-resume-agent")
SOURCE = Path(r"C:\Users\balaj\Downloads\Balaji_M_Common_Referral_Resume_Revised.tex")
PRISTINE = REPO / "templates" / "original" / "master_resume.original.tex"
TEMPLATE = REPO / "templates" / "master_resume.tex"


def main() -> int:
    if not SOURCE.exists():
        print(f"ERROR: source resume not found: {SOURCE}")
        return 1

    original = SOURCE.read_text(encoding="utf-8", errors="replace")
    PRISTINE.parent.mkdir(parents=True, exist_ok=True)
    TEMPLATE.parent.mkdir(parents=True, exist_ok=True)
    PRISTINE.write_text(original, encoding="utf-8")

    text = original
    changes: list[str] = []

    # --- Edit 1: graduation year ------------------------------------------
    for old, new in (
        ("{2023--2026}", "{2027 (Expected)}"),
        ("{2023-2026}", "{2027 (Expected)}"),
    ):
        if old in text:
            text = text.replace(old, new, 1)
            changes.append(f"education year: {old} -> {new}")
            break
    else:
        print("WARNING: expected the education year '2023--2026'; not found. "
              "Check the template manually.")

    # --- Edit 2: add the missing Volunteer Experience section --------------
    if "Volunteer Experience" in text:
        changes.append("volunteer section: already present, left as-is")
    else:
        marker = "\\section*{Languages}"
        if marker in text:
            text = text.replace(
                marker,
                "\\section*{Volunteer Experience}\n\n" + marker,
                1,
            )
            changes.append("inserted empty \\section*{Volunteer Experience} before Languages")
        else:
            print("ERROR: could not find '\\section*{Languages}' to insert before.")
            return 1

    TEMPLATE.write_text(text, encoding="utf-8")

    print(f"Pristine original saved : {PRISTINE}")
    print(f"Working template written: {TEMPLATE}")
    print("\nChanges applied:")
    for change in changes:
        print(f"  - {change}")

    # Sanity check: section order.
    import re

    sections = re.findall(r"\\section\*\{([^}]*)\}", text)
    print("\nSection order in the generated template:")
    for i, name in enumerate(sections, 1):
        print(f"  {i}. {name}")
    expected = [
        "Career Objective", "Education", "Technical Skills", "Projects",
        "Internship Experience", "Certifications", "Technical Events",
        "Volunteer Experience", "Languages",
    ]
    if sections != expected:
        print(f"\nWARNING: order differs from the expected nine-section order:\n  {expected}")
        return 2
    print("\nOK: all nine sections present in the expected order.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
