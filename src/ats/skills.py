"""Skill taxonomy handling: normalisation, detection and fuzzy relatedness.

Detection uses a single longest-alias-first regex alternation with strict word
boundaries, so ``JavaScript`` never triggers ``Java`` and ``React Native`` wins
over ``React``.
"""

from __future__ import annotations

import re
from functools import lru_cache
from typing import Dict, Iterable, List, Sequence, Set, Tuple

from rapidfuzz import fuzz

from .config import SkillTaxonomy

_WORD_CHARS = r"A-Za-z0-9+#._"

# Technologies that are frequently confused with one another. Used only to
# award *partial* credit and never to claim a skill is present.
RELATED_GROUPS: List[Set[str]] = [
    {"java", "javascript", "typescript", "kotlin", "c#", "c++"},
    {"react", "react native", "next.js", "vue", "angular", "svelte"},
    {"node.js", "express.js", "nestjs", "deno", "bun"},
    {"postgresql", "mysql", "sqlite", "microsoft sql server", "oracle db"},
    {"mongodb", "dynamodb", "cassandra", "couchdb"},
    {"firebase", "supabase", "aws amplify", "appwrite"},
    {"docker", "kubernetes", "podman", "containerd"},
    {"aws", "azure", "gcp", "oracle cloud", "ibm cloud"},
    {"tensorflow", "pytorch", "keras", "scikit-learn", "jax"},
    {"pandas", "numpy", "polars", "dask"},
    {"git", "github", "gitlab", "bitbucket"},
    {"html", "css", "sass", "less", "tailwind css", "bootstrap"},
    {"rest", "graphql", "grpc", "soap", "rest apis", "rest api design", "api integration"},
    {"authentication", "firebase authentication", "oauth", "jwt", "rbac", "auth0", "clerk"},
    {"spring boot", "spring", "jakarta ee", "quarkus", "micronaut"},
    {"android", "ios", "flutter", "react native"},
    {"ollama", "llama.cpp", "vllm", "lm studio", "transformers"},
    {"postman", "insomnia", "swagger", "openapi"},
    {"jest", "vitest", "pytest", "junit", "mocha"},
    {"redis", "memcached", "elasticache"},
    {"linux", "ubuntu", "debian", "centos", "windows server"},
]


# A more specific technology truthfully entails a broader one: if the resume
# evidences "Firebase Authentication", then "Authentication" is genuinely
# present. Applied when building the surface index so the broader skill is not
# reported as missing.
ENTAILS: Dict[str, List[str]] = {
    "firebase authentication": ["authentication", "firebase"],
    "cloud firestore": ["firebase"],
    "google cloud firestore": ["cloud firestore", "firebase"],
    "firebase cloud functions": ["serverless", "firebase"],
    "firebase cloud messaging": ["push notifications", "firebase"],
    "firebase hosting": ["firebase"],
    "firebase admin sdk": ["firebase"],
    "next.js": ["react"],
    "spring boot": ["spring"],
    "react router": ["react"],
    "tanstack query": ["react"],
    "tanstack router": ["react"],
    "rest apis": ["api integration"],
    "rest api design": ["rest apis", "api integration"],
    "google cloud platform": ["cloud computing"],
    "unit testing": ["testing"],
    "integration testing": ["testing"],
    "test automation": ["testing"],
}


class SkillMatcher:
    """Detects canonical skills inside free text."""

    def __init__(self, taxonomy: SkillTaxonomy) -> None:
        self.taxonomy = taxonomy
        self._alias_to_canonical: Dict[str, str] = {}
        for canonical, aliases in taxonomy.canonical.items():
            names = [canonical] + list(aliases or [])
            for name in names:
                key = _norm_space(name)
                if key:
                    # First writer wins so a canonical name is never stolen by
                    # another skill's alias list.
                    self._alias_to_canonical.setdefault(key, canonical)
        self._pattern = self._build_pattern(list(self._alias_to_canonical))
        self._related_index = _build_related_index()

    # -- construction ------------------------------------------------------
    @staticmethod
    def _build_pattern(aliases: Sequence[str]) -> re.Pattern[str]:
        if not aliases:
            return re.compile(r"(?!x)x")
        ordered = sorted(aliases, key=len, reverse=True)
        escaped = "|".join(re.escape(a) for a in ordered)
        return re.compile(
            rf"(?<![{_WORD_CHARS}])(?:{escaped})(?![{_WORD_CHARS}])",
            re.IGNORECASE,
        )

    # -- queries -----------------------------------------------------------
    def canonical_of(self, name: str) -> str:
        """Map any alias to its canonical name (or return the input)."""
        key = _norm_space(name)
        return self._alias_to_canonical.get(key, name.strip())

    def find(self, text: str) -> List[Tuple[str, str]]:
        """Return ``(canonical, matched_alias)`` pairs, longest match first."""
        if not text:
            return []
        seen: Set[str] = set()
        out: List[Tuple[str, str]] = []
        for m in self._pattern.finditer(text):
            alias = _norm_space(m.group(0))
            canonical = self._alias_to_canonical.get(alias)
            if not canonical:
                continue
            if canonical in seen:
                continue
            # Guard: a bare "Java" match must not steal from "JavaScript".
            if alias in ("java",) and _touching_letters(text, m):
                continue
            seen.add(canonical)
            out.append((canonical, m.group(0)))
        return out

    def find_canonical(self, text: str) -> List[str]:
        return [c for c, _ in self.find(text)]

    def related(self, canonical: str) -> List[str]:
        """Technologies adjacent to ``canonical`` (for partial credit only)."""
        key = canonical.strip().lower()
        return sorted(self._related_index.get(key, set()))

    def is_related(self, a: str, b: str) -> bool:
        return b.strip().lower() in self._related_index.get(a.strip().lower(), set())

    def fuzzy_alias(self, token: str, threshold: int = 88) -> str:
        """Best-effort typo recovery: token -> canonical name."""
        token = _norm_space(token)
        if token in self._alias_to_canonical:
            return self._alias_to_canonical[token]
        best, best_score = "", 0
        for alias, canonical in self._alias_to_canonical.items():
            if abs(len(alias) - len(token)) > 3:
                continue
            score = fuzz.ratio(token, alias)
            if score > best_score:
                best, best_score = canonical, score
        return best if best_score >= threshold else ""

    def known(self, canonical: str) -> bool:
        return canonical in self.taxonomy.canonical


def _build_related_index() -> Dict[str, Set[str]]:
    index: Dict[str, Set[str]] = {}
    for group in RELATED_GROUPS:
        for member in group:
            index.setdefault(member, set()).update(group - {member})
    return index


def entailed_skills(canonical: str) -> List[str]:
    """Broader skills that ``canonical`` truthfully implies (case-insensitive)."""
    return ENTAILS.get(canonical.strip().lower(), [])


def _norm_space(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip()).lower()


def _touching_letters(text: str, match: "re.Match[str]") -> bool:
    """True when the match is glued to further letters (e.g. Java->JavaScript)."""
    end = match.end()
    return end < len(text) and (text[end].isalpha())


@lru_cache(maxsize=8)
def _cached_pattern(signature: Tuple[str, ...]) -> re.Pattern[str]:
    return SkillMatcher._build_pattern(list(signature))


def collect_known_skills(taxonomy: SkillTaxonomy) -> List[str]:
    return sorted(taxonomy.canonical.keys())


def dedupe_preserve_order(items: Iterable[str]) -> List[str]:
    seen: Set[str] = set()
    out: List[str] = []
    for item in items:
        key = item.strip().lower()
        if key and key not in seen:
            seen.add(key)
            out.append(item.strip())
    return out
