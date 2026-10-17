# ATS Resume Analysis Agent — Single-Service Cloud Deployment (No Docker)

This guide details the single-service, cloud-hosted deployment of the ATS Resume Analysis Agent. The application packages the React + TypeScript frontend, Express + TypeScript backend, and Python ATS engine into **one unified service running behind a single public URL and a single externally exposed port**.

Docker is **not required**. The application deploys to native-runtime cloud platforms using standard package managers and build tools.

---

## 1. Single-Service Architecture

```
                                  Single Public URL
                        https://<your-service>.up.railway.app
                                          │
                                          ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                       Express 4 Unified Server (Port: $PORT)                 │
│                                                                             │
│  Static & Client Assets:                                                    │
│    • GET /                         ──► Built React Vite SPA (index.html)     │
│    • GET /assets/*                 ──► Compiled JS/CSS bundle assets        │
│    • GET /workspace, /profile, etc ──► Client-side routing (index.html)      │
│                                                                             │
│  API Endpoints (/api/*):                                                    │
│    • GET /api/health, /ready       ──► Service and subsystem health checks  │
│    • POST /api/analysis            ──► ATS scoring & resume tailoring       │
│    • GET, POST /api/resume/*       ──► User resume storage & signed URLs     │
│    • POST /api/jobs/extract        ──► SSRF-guarded job description parser   │
│    • Unknown /api/* or /assets/*   ──► Strict JSON 404 response             │
│                                                                             │
│  Subsystem Invocation (Native Processes):                                   │
│    • Python 3.12 Engine            ──► scripts/ats_bridge.py (JSON stdio)   │
│    • LaTeX Toolchain (pdflatex)    ──► Verified PDF document compilation    │
└──────────────────────┬──────────────────────────────────┬───────────────────┘
                       │                                  │
         Direct Client │ Supabase Auth & JWT              │ Authenticated Server-Side
         Session State │ (GoTrue)                         │ Operations & Storage RLS
                       ▼                                  ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                           Supabase Cloud Infrastructure                     │
│                       https://rvjmmpsusipuzchauyop.supabase.co              │
│   • Auth: Email/password, session tokens, password recovery                 │
│   • PostgreSQL: profiles, resumes, analyses, resume_files                   │
│   • Private Storage: ats-user-files (${userId}/* path isolation)            │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Key Architectural Characteristics
- **Single Port & Host Binding**: Express binds to `0.0.0.0` on the port provided by the cloud platform via `process.env.PORT` (falling back to `8787` locally).
- **Same-Origin API Calls**: The frontend calls relative endpoints (e.g. `/api/analysis`) without requiring CORS preflights or a separate frontend domain.
- **Strict Route Separation**: Requests to `/api/*` that do not match existing endpoints return a JSON 404 response (`{"error": {"code": "not_found", ...}}`), preventing HTML fallback for API calls. Requests for missing static assets (`\.[a-zA-Z0-9]+$`) similarly return a JSON 404.
- **Deterministic Python Engine**: ATS scoring, keyword matching, and section analysis are calculated by the Python engine via `scripts/ats_bridge.py`.
- **LaTeX/PDF Generation**: Native `pdflatex` compilation generates verified ATS-compliant PDFs with strict truthfulness safeguards.

---

## 2. Native-Runtime Host Evaluation (No Docker)

### Primary Recommended Host: Railway (via Nixpacks)

[Railway](https://railway.com) natively builds and executes multi-runtime services using **Nixpacks** without requiring a Dockerfile.

#### Compatibility Verification
| Requirement | Railway (Nixpacks) Support | Evidence & Configuration |
|---|---|---|
| **Node.js Runtime** | Node.js 22.x | Specified via `nodejs_22` in `nixpacks.toml` |
| **Python Runtime** | Python 3.12.x + pip | Specified via `python312`, `python312Packages.pip` in `nixpacks.toml` |
| **LaTeX Toolchain** | `pdflatex` compiler | Provided natively via `texliveBasic` in `nixpacks.toml` |
| **Execution Time** | Long-running web processes | Native HTTP services support long timeouts (no 30s serverless limit) |
| **Filesystem & Temp Storage** | Read/write local disk and `/tmp` | Persistent or ephemeral instance filesystem for PDF and analysis output |
| **Single Port Binding** | Injected `$PORT` variable | Express binds to `0.0.0.0:$PORT` automatically |

### Alternative Host: Render Native Web Service (`env: node`)

[Render](https://render.com) provides a Native Linux Web Service running Node.js.
- **Node.js**: Configured via `NODE_VERSION=22.12.0`.
- **Python**: Ubuntu base environment includes Python 3.
- **LaTeX Compiler**: User-space TinyTeX is installed into `~/.TinyTeX/bin/x86_64-linux/pdflatex` via `render-build.sh`. The application's LaTeX locator automatically detects this path.
- **Configuration**: Managed via `render.yaml` with `buildCommand: bash render-build.sh` and `startCommand: npm start`.

---

## 3. Environment Variables Specification

Configure these environment variables in your hosting provider's dashboard. **Never commit actual secret values to source control or `.env` files.**

| Variable | Required | Description | Example / Recommended Value |
|---|---|---|---|
| `PORT` | Auto | Externally exposed port injected by the host | `8787` (provided automatically by host) |
| `HOST` | Yes | Network interface binding | `0.0.0.0` |
| `NODE_ENV` | Yes | Node.js runtime environment | `production` |
| `SERVE_FRONTEND` | Yes | Enables serving built React assets from Express | `true` |
| `VITE_SUPABASE_URL` | Yes (Build) | Supabase Project URL embedded in frontend Vite build | `https://rvjmmpsusipuzchauyop.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes (Build) | Supabase Client/Publishable Key embedded in frontend Vite build | `sb_publishable_...` |
| `SUPABASE_URL` | Yes (Runtime) | Supabase Project URL for Express backend (falls back to `VITE_SUPABASE_URL`) | `https://rvjmmpsusipuzchauyop.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Yes (Runtime) | Supabase Publishable Key for user-scoped RLS client (falls back to `VITE_SUPABASE_PUBLISHABLE_KEY`) | `sb_publishable_...` |
| `SUPABASE_SECRET_KEY` | Yes (Runtime) | Server-only secret key for GoTrue token verification and private storage signed URLs | `sb_secret_...` |
| `SUPABASE_BUCKET_NAME` | No | Private Storage bucket name (defaults to `ats-user-files`) | `ats-user-files` |
| `PYTHON_PATH` | No | Path to Python virtualenv binary | Linux default: `.venv/bin/python` |
| `BRIDGE_SCRIPT` | No | Path to Python bridge adapter script | Default: `scripts/ats_bridge.py` |
| `PDFLATEX_PATH` | No | Override path to LaTeX binary if in non-standard directory | System default or `~/.TinyTeX/bin/x86_64-linux/pdflatex` |
| `FRONTEND_ORIGIN` | No | Additional CORS origins for external dev tools (same-origin production requires none) | `http://localhost:5173` |
| `URL_IMPORT_ENABLED` | No | Enable SSRF-protected job description import from URLs | `true` |
| `JINA_API_KEY` | Optional | Jina Reader API key for enhanced web job scraping | `jina_...` |
| `GROQ_API_KEY` | Optional | Groq API key for advisory LLM feedback | `gsk_...` |
| `NVIDIA_API_KEY` | Optional | NVIDIA API key for advisory LLM feedback | `nvapi-...` |
| `OPENROUTER_API_KEY` | Optional | OpenRouter API key for advisory LLM feedback | `sk-or-...` |
| `COHERE_API_KEY` | Optional | Cohere API key for advisory LLM feedback | `...` |
| `SAMBANOVA_API_KEY` | Optional | SambaNova API key for advisory LLM feedback | `...` |

---

## 4. Deployment Steps: Railway (Nixpacks Native)

1. **Connect Repository**:
   - In the [Railway Dashboard](https://railway.com), click **New Project** > **Deploy from GitHub repo**.
   - Select `Balaji1718/ATS-Agent` (or your repository fork).

2. **Verify Nixpacks Build**:
   - Railway will automatically detect [nixpacks.toml](file:///d:/ats-resume-agent/nixpacks.toml) at the repository root.
   - It will install Node.js 22, Python 3.12, and TeX Live packages, create the `.venv`, install dependencies, and build the frontend and backend.

3. **Configure Environment Variables**:
   - Navigate to the **Variables** tab for the service.
   - Add the required environment variables:
     - `HOST`: `0.0.0.0`
     - `NODE_ENV`: `production`
     - `SERVE_FRONTEND`: `true`
     - `SUPABASE_URL`: `https://rvjmmpsusipuzchauyop.supabase.co`
     - `SUPABASE_PUBLISHABLE_KEY`: *(paste secret securely)*
     - `SUPABASE_SECRET_KEY`: *(paste secret securely)*
     - *(Add any optional AI provider keys)*

4. **Assign a Public Domain**:
   - In the **Settings** tab under **Networking**, click **Generate Domain**.
   - Note the assigned URL (e.g. `https://ats-agent-production.up.railway.app`).

5. **Update Supabase Authentication Redirects**:
   - In your [Supabase Dashboard](https://supabase.com/dashboard) under **Authentication > URL Configuration**:
     - **Site URL**: `https://<your-railway-domain>.up.railway.app`
     - **Redirect URLs**:
       - `https://<your-railway-domain>.up.railway.app/**`
       - `http://localhost:8787/**` (for local single-server testing)
       - `http://localhost:5173/**` (for local Vite development)

---

## 5. Deployment Steps: Render (Native Web Service)

1. **Connect Repository**:
   - In the [Render Dashboard](https://dashboard.render.com), click **New +** > **Web Service**.
   - Connect the repository `https://github.com/Balaji1718/ATS-Agent.git`.

2. **Configure Native Runtime Settings**:
   - **Environment**: `Node`
   - **Build Command**: `bash render-build.sh`
   - **Start Command**: `npm start`
   - **Plan**: `Starter` (recommended for LaTeX memory and execution needs)

3. **Configure Environment Variables**:
   - Add the required variables listed in Section 3.

4. **Health Check Path**:
   - Set the Health Check Path to `/api/health/ready`.

5. **Update Supabase Redirects**:
   - Configure the assigned `https://<service-name>.onrender.com` in Supabase Auth settings.

---

## 6. Build and Run Commands Reference

For testing or manual execution on a native host or Linux VPS:

```bash
# 1. Setup Python virtual environment
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt

# 2. Install Node.js dependencies
npm run install:all

# 3. Build frontend and backend
npm run build

# 4. Run automated test suite
npm run test:backend
npm run test:frontend
pytest

# 5. Start unified single-port production server
npm start
```

---

## 7. Verification and Testing Runbook

Once the application is running at its public URL (e.g. `https://<app-domain>`):

### Step 1: Health Check Endpoints
- **Liveness**: Send a `GET` request to `https://<app-domain>/api/health`.
  - Expect HTTP 200 with `{"status": "ok", "service": "ats-resume-agent-web", ...}`.
- **Readiness**: Send a `GET` request to `https://<app-domain>/api/health/ready`.
  - Expect HTTP 200 with `pythonEngine: true`, `bridgeScript: true`, and `supabaseConfigured: true`.

### Step 2: Single-Server Static Asset & Route Separation Verification
- Navigate to `https://<app-domain>/` in your browser. The React application should load.
- Directly open `https://<app-domain>/workspace` or `https://<app-domain>/profile`. The application should load without 404s via client-side routing.
- Request an invalid API route: `GET https://<app-domain>/api/invalid-route`. Verify it returns JSON 404 (`{"error": {"code": "not_found", ...}}`), NOT the HTML index file.

### Step 3: User Authentication
- Click **Sign In** in the top navigation bar.
- Switch to the **Register** tab: enter an email, display name, and password.
- Verify account creation and automatic login. The user's name/email will appear in the navigation bar pill.
- Test log out and log back in to ensure GoTrue session persistence.

### Step 4: Resume Upload & Management
- Go to the **Profile** page (`/profile`).
- Under **My Resumes & Documents**, click **Upload Resume**.
- Upload a `.tex` or `.pdf` file.
- Verify the file appears in the user's resume list.
- Click **Set as Master** to mark it as the primary resume for analysis.
- Click **Download** to verify that a secure, short-lived signed URL is generated from the private `ats-user-files` Supabase storage bucket.

### Step 5: ATS Analysis & Deterministic Scoring
- Navigate to the **Workspace** (`/workspace`).
- Paste a sample Job Description (minimum 10 characters).
- Select a target resume (either the system default or your uploaded resume).
- Click **Run ATS Analysis**.
- Verify:
  - The Python bridge executes successfully.
  - Overall ATS match score and dimension breakdown (Skills, Experience, Gate Checks) appear.
  - Missing keywords and tailoring recommendations are displayed.

### Step 6: History & Artifact Downloads
- Navigate to **History** (`/history`).
- Verify that your completed analysis appears in the cloud history list.
- Click on the analysis to view the breakdown and download generated artifacts (PDF report, tailored TeX, JSON data).
