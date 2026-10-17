"""Measure page counts and show what lands on page 2."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ats.latex import compile_tex, find_pdflatex
from ats.pdfcompat import pymupdf

fitz = pymupdf()

targets = sys.argv[1:] or ["templates/master_resume.tex"]
binary = find_pdflatex("pdflatex")
print("pdflatex:", binary)

for target in targets:
    path = Path(target)
    print("\n" + "=" * 78)
    print(f"{path}  ({path.stat().st_size} bytes)")
    result = compile_tex(path, pdflatex=binary, runs=1)
    print(f"  success={result.success} pages={result.page_count} size={result.page_size_mm}")
    if result.errors:
        for err in result.errors[:6]:
            print("   ERROR:", err)
    if result.pdf_path and result.pdf_path.exists():
        with fitz.open(result.pdf_path) as pdf:
            print(f"  pages={pdf.page_count}")
            for i, page in enumerate(pdf):
                text = page.get_text("text")
                chars = len(text.replace("\n", "").replace(" ", ""))
                print(f"  --- page {i+1}: {chars} non-space chars ---")
                if i > 0:
                    print("      " + text.strip()[:500].replace("\n", "\n      "))
