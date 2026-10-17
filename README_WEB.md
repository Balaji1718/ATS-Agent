# ATS Resume Agent — Web Workspace

A local-first, privacy-focused web dashboard and workspace for the ATS Resume Agent. It combines deterministic Python ATS scoring, verified LaTeX tailoring, and optional advisory AI review.

---

## Architecture Overview

```
┌────────────────────────────────────────────────────────┐
│               React + Vite Frontend (UI)               │
│               http://127.0.0.1:5173                    │
└───────────────────────────┬────────────────────────────┘
                            │ (Local API Calls)
                            ▼
┌────────────────────────────────────────────────────────┐
│             Express + TypeScript Backend               │
│               http://127.0.0.1:8787                    │
│   • SSRF Protection for URL Import                     │
│   • Multi-Provider AI Fallback Engine                  │
│   • Local Secret Management & Path Traversal Guards   │
└──────────────┬──────────────────────────┬──────────────┘
               │                          │
 (stdin / stdout JSON Bridge)   (Optional Advisory Review)
               ▼                          ▼
┌───────────────────────────┐  ┌─────────────────────────┐
│     Python ATS Engine     │  │   Configured Providers  │
│      (Single Source       │  │ • Groq (Active)         │
│        of Truth)          │  │ • OpenRouter (Active)   │
│   • 9 Scoring Dimensions  │  │ • Cohere (Active)       │
│   • Evidence Base Checks  │  │ • Jina Reader (Active)  │
│   • Master LaTeX Resume   │  │ • Nvidia NIM (Advisory) │
│   • MiKTeX pdflatex       │  │ • SambaNova (Advisory)  │
└───────────────────────────┘  └─────────────────────────┘
```

---

## Security & Privacy Contract

1. **Local-First & Loopback Bound**: The Express server binds strictly to `127.0.0.1:8787` by default. It does not accept remote network connections unless explicitly configured.
2. **Zero Secret Leaks**: Provider API keys are read exclusively from `web/backend/.env`. Keys are never sent to the browser, never injected into frontend Vite bundles, never stored in localStorage, and never printed in logs or error messages.
3. **SSRF Protection**: URL Import resolves hostnames via DNS lookup and enforces strict IP filtering, blocking `127.0.0.1`, loopback, internal private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local metadata endpoints (`169.254.169.254`), and non-HTTP protocols.
4. **Deterministic Authority**: The Python ATS engine is the sole authority on all scores, eligibility requirements, and evidence validation. AI providers are strictly optional assistants and cannot invent credentials, projects, or alter ATS scores.

---

## Prerequisites

- **Python**: 3.11+ or 3.12+ (existing virtual environment under `.venv`).
- **Node.js**: v20+ or v22+ (tested on Node.js v22.21.0).
- **LaTeX Compiler (Optional for PDF output)**: MiKTeX or TeX Live providing `pdflatex`.

---

## Installation

### 1. Backend Setup

```powershell
cd D:\ats-resume-agent\web\backend
npm install
```

### 2. Frontend Setup

```powershell
cd D:\ats-resume-agent\web\frontend
npm install
```

---

## Configuration

Copy the example environment template in `web/backend`:

```powershell
cp web/backend/.env.example web/backend/.env
```

Edit `web/backend/.env` with your desired configuration:

```env
# Server
PORT=8787
HOST=127.0.0.1
FRONTEND_ORIGIN=http://127.0.0.1:5173,http://localhost:5173

# Python Engine
PYTHON_PATH=.venv/Scripts/python.exe
BRIDGE_SCRIPT=scripts/ats_bridge.py

# URL Extraction
URL_IMPORT_ENABLED=true
JINA_ENABLED=true
JINA_API_KEY=your_jina_key_here

# AI Providers (Optional Advisory Review)
GROQ_API_KEY=your_groq_key_here
GROQ_MODEL=openai/gpt-oss-20b

NVIDIA_API_KEY=your_nvidia_key_here
NVIDIA_MODEL=deepseek-ai/deepseek-v4.1-flash

OPENROUTER_API_KEY=your_openrouter_key_here
OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct

COHERE_API_KEY=your_cohere_key_here
COHERE_MODEL=command-r7b-12-2024

SAMBANOVA_API_KEY=your_sambanova_key_here
SAMBANOVA_MODEL=Meta-Llama-3.3-70B-Instruct

# Fallback Order
AI_PROVIDER_PRIMARY=groq
AI_PROVIDER_FALLBACK=groq,openrouter,cohere,nvidia,sambanova
```

---

## Launching the Application

### Development Mode (Recommended)

In two separate PowerShell terminals:

**Terminal 1 (Backend API):**
```powershell
cd D:\ats-resume-agent\web\backend
npm run dev
```
*Backend runs on `http://127.0.0.1:8787`.*

**Terminal 2 (Frontend UI):**
```powershell
cd D:\ats-resume-agent\web\frontend
npm run dev
```
*Frontend runs on `http://127.0.0.1:5173` with automatic API proxying.*

### Production Mode (Single Process)

You can build the production frontend and serve everything directly from the backend on port 8787:

```powershell
# 1. Build frontend
cd D:\ats-resume-agent\web\frontend
npm run build

# 2. Start backend
cd D:\ats-resume-agent\web\backend
npm start
```
*Open `http://127.0.0.1:8787` in your browser.*

---

## Running the Test Suites

### 1. Python Baseline Test Suite (Engine Authority)
```powershell
cd D:\ats-resume-agent
.venv\Scripts\pytest
```
*Expected: 43 passed tests.*

### 2. Backend Security & API Test Suite
```powershell
cd D:\ats-resume-agent\web\backend
npm test
```
*Expected: 11 passed tests (SSRF, input validation, artifact allowlisting, masked secrets).*

### 3. Frontend Component Test Suite
```powershell
cd D:\ats-resume-agent\web\frontend
npm test
```
*Expected: 3 passed tests (Navbar, Workspace, Diagnostics).*

---

## Troubleshooting

| Issue | Cause | Solution |
|---|---|---|
| `engine_unavailable: Python interpreter not found` | Virtual environment is missing or path mismatch | Ensure `.venv` exists at `D:\ats-resume-agent\.venv` or update `PYTHON_PATH` in `web/backend/.env`. |
| `pdflatex not found` | MiKTeX / TeX Live is not in system PATH | Verify `pdflatex.exe` location in `Diagnostics` tab. PDF compilation will be skipped while text/Markdown/JSON artifacts remain fully functional. |
| URL Import: `Access Denied (403)` | Target job page blocks automated crawlers | Use the manual paste fallback. URL import cannot and should not bypass anti-bot protections or login screens. |
| AI Review: `HTTP 429 / Rate Limited` | Free-tier provider quota exceeded | The provider manager automatically cascades to the next enabled provider in the fallback chain, or continues in deterministic-only mode. |
