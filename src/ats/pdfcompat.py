"""PyMuPDF import compatibility.

Recent PyMuPDF releases renamed the import from ``fitz`` to ``pymupdf`` and emit
a deprecation warning for the old name. Supporting both keeps the engine working
across versions without noisy warnings.
"""

from __future__ import annotations

from typing import Any


def pymupdf() -> Any:
    """Return the PyMuPDF module, preferring the modern name."""
    try:
        import pymupdf  # type: ignore

        return pymupdf
    except ImportError:  # pragma: no cover - older PyMuPDF
        import fitz  # type: ignore

        return fitz
