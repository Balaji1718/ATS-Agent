"""Local, explainable ATS resume analysis and LaTeX tailoring.

Everything runs on this machine. No resume content or job description leaves the
computer: scoring is pure Python, and the only optional network call is to a
loopback Ollama endpoint that you must enable yourself.
"""

__version__ = "1.0.0"
