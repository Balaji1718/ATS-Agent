"""Lightweight text-similarity helpers (pure scikit-learn, CPU only).

No embeddings and no model downloads are used: everything here is TF-IDF or
character-n-gram cosine plus regular-expression presence checks.  That keeps the
whole engine offline, fast on a 4-core CPU and free of multi-gigabyte
dependencies.
"""

from __future__ import annotations

import re
from typing import List, Sequence

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

_TOKEN_RE = re.compile(r"[A-Za-z0-9+#._]+")


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "")).strip()


def tfidf_cosine(query: str, docs: Sequence[str]) -> List[float]:
    """Cosine similarity between ``query`` and each document.

    Returns zeros when there is nothing to compare.  Falls back to character
    n-grams when word overlap is empty (useful for very short job posts).
    """
    query = _clean(query)
    cleaned = [_clean(d) for d in docs]
    if not query or not cleaned or all(not c for c in cleaned):
        return [0.0] * len(cleaned)

    corpus = [query] + cleaned
    for analyzer, ngram in (("word", (1, 2)), ("char_wb", (3, 5))):
        try:
            vectorizer = TfidfVectorizer(
                analyzer=analyzer,
                ngram_range=ngram,
                sublinear_tf=True,
                min_df=1,
                lowercase=True,
                token_pattern=r"(?u)\b\w[\w+#.\-]*\b" if analyzer == "word" else None,
            )
            matrix = vectorizer.fit_transform(corpus)
            sims = cosine_similarity(matrix[0:1], matrix[1:]).flatten()
            if sims.max() > 0:
                return [float(max(0.0, min(1.0, s))) for s in sims]
        except ValueError:
            continue
    return [0.0] * len(cleaned)


def tokenize(text: str) -> List[str]:
    return [t.lower() for t in _TOKEN_RE.findall(text or "")]


def presence(term: str, text: str) -> bool:
    """Whole-token presence test, safe for terms like 'C++' or 'Node.js'."""
    if not term or not text:
        return False
    pattern = rf"(?<![A-Za-z0-9+#._]){re.escape(term)}(?![A-Za-z0-9+#._])"
    return re.search(pattern, text, re.IGNORECASE) is not None


def coverage(terms: Sequence[str], text: str) -> List[str]:
    """Subset of ``terms`` that appear in ``text``."""
    return [t for t in terms if presence(t, text)]


def jaccard(a: Sequence[str], b: Sequence[str]) -> float:
    set_a = {x.lower() for x in a}
    set_b = {x.lower() for x in b}
    if not set_a or not set_b:
        return 0.0
    return len(set_a & set_b) / len(set_a | set_b)


def normalise_similarity(value: float) -> float:
    """Map a raw TF-IDF cosine to a friendlier 0..1 range.

    Raw cosines between a job advert and a resume are typically 0.05-0.45, so a
    linear reading would make every match look terrible.  We rescale with a
    saturating curve and document the constants.
    """
    value = max(0.0, min(1.0, value))
    return min(1.0, value / 0.45)
