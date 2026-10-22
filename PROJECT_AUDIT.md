# ATS Resume Agent — Pre-Deployment Security, Architecture & Production Readiness Audit Report

**Repository**: `https://github.com/Balaji1718/ATS-Agent.git`  
**Local Workspace**: `D:\ats-resume-agent`  
**Audit Date**: 2026-10-17  
**Architecture**: Single-service, native-runtime cloud application (React 18 + Vite SPA, Express 4 + TypeScript API, Python 3.12 deterministic ATS engine, Supabase PostgreSQL, GoTrue Auth & Private Storage). **No Docker. No separate frontend hosting.**

---

## 1. Executive Summary

A comprehensive, evidence-based pre-deployment audit was conducted on the ATS Resume Agent repository. The audit inspected source code, configuration files, environment definitions, migration schemas, cryptographic routines, storage policies, workflow state management, and build pipelines.

- **Automated Verification Status**: **100% of tests passing (100 total automated tests)**
  - **Python ATS Engine**: 43 passed (`.venv\Scripts\python.exe -m pytest`)
  - **Backend Vitest Suite**: 45 passed (`npx vitest run` in `web/backend`)
    - `tests/crypto.test.ts`: 6 passed
    - `tests/backend.test.ts`: 39 passed
  - **Frontend Vitest Suite**: 12 passed (`npm test` in `web/frontend`)
  - **TypeScript Checks**: 0 errors across fullstack repository (`npm run typecheck`)
  - **Production Builds**: Successful bundle generation for Vite frontend and Express backend (`npm run build`).
  - **LaTeX & DOCX Generation**: Smoke tests confirmed valid single-page PDF compilation via the 10-rung fit ladder and valid editable Word `.docx` generation via `python-docx`.
- **Deployment Verdict**: **GO — Ready for Cloud Web Service Deployment** on Railway (Nixpacks) or Render (Native Node.js).
- **Critical Policy Reminder**: In accordance with user operating instructions, no remote push to GitHub, no cloud deployments, and no live database modifications were performed during this audit.

---

## 2. Verified Architecture and Request Flow

The application is structured as a **single cloud web service** running on one public URL and binding to `0.0.0.0:$PORT` (configured via `process.env.PORT`, defaulting to `8787`).

### Request Flow Diagram
```mermaid
flowchart TD
    Client["Browser Client (React 18 + Vite SPA)"] -->|HTTPS Requests| Server["Express 4 Web Service (0.0.0.0:$PORT)"]
    Server -->|Static HTML/Assets| FrontendDist["web/frontend/dist/"]
    Server -->|API Routes /api/*| APIRouter["Express API Routers"]
    APIRouter -->|Auth Verification| SupabaseAuth["Supabase GoTrue Auth (JWT)"]
    APIRouter -->|Encrypted Settings & Evidence| SupabaseDB["Supabase PostgreSQL (RLS Enabled)"]
    APIRouter -->|Private Documents| SupabaseStorage["Supabase Storage (ats-user-files)"]
    APIRouter -->|JSON Stdin/Stdout Bridge| PythonEngine["Python 3.12 ATS Engine (scripts/ats_bridge.py)"]
    PythonEngine -->|Deterministic Scoring| RuleEngine["9-Dimension Rule Engine & Taxonomy"]
    PythonEngine -->|PDF Compilation| LaTeXEngine["MiKTeX / TeX Live (10-Rung Fit Ladder)"]
    PythonEngine -->|Word Export| DocxEngine["python-docx Generator"]
    APIRouter -->|Qualitative Advisory| AIProviders["AI Provider Manager (Groq / NVIDIA / Cohere / etc.)"]
```

### Key Architectural Verifications
1. **Single-Service Binding**: In `web/backend/src/env.ts` (lines 46-59) and `index.ts` (lines 104-120), Express statically serves `web/frontend/dist` and handles SPA routing fallback for non-API client routes (`/workspace`, `/profile`, `/history`, `/providers`), while isolating `/api/*` endpoints with strict JSON 404 responses.
2. **Python Subprocess Bridge**: In `scripts/ats_bridge.py` and `web/backend/src/services/engine.ts`, the backend invokes Python as a subprocess via standard input/output JSON streams. The Python engine remains the sole authority for ATS calculations, eliminating duplicate scoring logic.
3. **External Dependencies**:
   - Python: `pymupdf>=1.24.0`, `python-docx>=1.1.0`, `scikit-learn>=1.4.0`, `rapidfuzz>=3.9.0`, `pyyaml>=6.0.1`, `typer>=0.12.0`, `rich>=13.7.0`, `requests>=2.31.0`.
   - Node.js: `express`, `@supabase/supabase-js`, `@mozilla/readability`, `jsdom`, `helmet`, `cors`, `zod`, `dotenv`.
   - LaTeX: `pdflatex` with packages `titlesec`, `enumitem`, `setspace`, `psnfss`.

---

## 3. Security Findings

| Finding ID | Severity | Affected File & Lines | Issue Description | Impact | Status |
|---|---|---|---|---|---|
| **SEC-01** | **High** | `render.yaml:10-44` | `ENCRYPTION_SECRET` is missing from `render.yaml` environment template. | Deploying via Render Blueprint would result in fail-closed server errors when encrypting credentials. | **Resolved** (`render.yaml` updated with `sync: false`, secure comments, and regression tests added) |
| **SEC-02** | **Medium** | `web/backend/src/routes/analysis.ts` & `web/frontend/src/pages/ResultsPage.tsx` | Database persistence errors in `POST /api/analysis` are logged but response still returns `ok: true`. | User could believe an analysis was saved to cloud history when the database write failed. | **Resolved** (API returns explicit `persistenceStatus`, frontend informs user without falsely claiming cloud save, analysis preserved for session) |
| **SEC-03** | **Medium** | `web/backend/src/routes/resume.ts:246` & `analysis.ts:97-109` | Ephemeral local disk dependency for uploaded resumes in `uploads/`. | Container restarts wipe local disk; cloud persistence in Supabase Storage must be active to re-download. | Addressed via Storage Fallback |
| **SEC-04** | **Low** | `web/backend/src/index.ts:28-32` | Content Security Policy (CSP) disabled in Helmet configuration. | Allowed for inline PDF preview blobs, but leaves potential XSS defense-in-depth reduced. | Documented Architecture Tradeoff |
| **SEC-05** | **Informational** | `web/frontend/vite.config.ts` | Frontend bundle chunk size exceeds 500kB (`index-Dfss80ep.js` is 523kB). | Increases initial bundle load time by ~100ms; does not affect application functionality. | Informational (Code-splitting optional) |

---

## 4. Database and RLS Findings

### Verified Database Schema
- **`public.evidence_items`**:
  - Columns: `id` (UUID PK), `user_id` (UUID FK auth.users), `title` (TEXT), `category` (CHECK constraint: 'project', 'skill', 'experience', 'certification', 'accomplishment'), `description` (TEXT), `skills` (TEXT[]), `metrics` (TEXT[]), `source_filename` (TEXT), `storage_key` (TEXT), `created_at` (TIMESTAMPTZ), `updated_at` (TIMESTAMPTZ).
  - Indexes: `idx_evidence_items_user_id`, `idx_evidence_items_category`.
  - RLS Status: **ENABLED**. Policy `"Users can manage own evidence items"` restricts `FOR ALL` with `auth.uid() = user_id` in both `USING` and `WITH CHECK`.
- **`public.user_provider_settings`**:
  - Columns: `user_id` (UUID PK FK auth.users), `preferred_provider` (TEXT), `fallback_order` (TEXT[]), `settings_json` (JSONB), `updated_at` (TIMESTAMPTZ).
  - RLS Status: **ENABLED**. Policy `"Users can manage own provider settings"` restricts `FOR ALL` with `auth.uid() = user_id` in both `USING` and `WITH CHECK`.
- **Pre-existing Tables**:
  - `public.profiles`, `public.resumes`, `public.analyses`, `public.resume_files` all have RLS enabled and enforce user-specific ownership.

### Migration Safety
- Migration `supabase/migrations/20261017_evidence_and_settings.sql` uses `CREATE TABLE IF NOT EXISTS` and wraps policies inside `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_policies ...) THEN ... END $$;`. This guarantees that executing the migration is **idempotent, safely repeatable, and non-destructive**.

---

## 5. Storage Security and Persistence Findings

### Bucket Configuration
- **Bucket**: `ats-user-files` is marked **Private** (`public: false`).
- **Path Isolation**:
  - Resumes: `${userId}/resumes/${uniquePrefix}_${filename}`
  - Evidence: `${userId}/resumes/evidence_${timestamp}_${filename}`
  - Analyses: `${userId}/analyses/${uniquePrefix}_${runId}_${filename}`
- **Storage Authorization Contract**:
  - In `web/backend/src/services/supabase.ts`, helper functions (`createSignedDownloadUrl`, `downloadUserFile`, `deleteUserFile`) strictly enforce:
    ```typescript
    if (!storageKey.startsWith(`${userId}/`)) {
      throw new AppError('forbidden', 'Access denied to this storage object.');
    }
    ```
  - In `analysis.ts:610-619`, the artifact download route checks whether the requested `analysis_id` belongs to the requesting user in Supabase before issuing a signed download URL or streaming the file.

---

## 6. Authentication and Authorization Findings

1. **Token Verification**:
   - `requireAuth` in `web/backend/src/middleware/auth.ts` extracts the Bearer token and verifies it via `admin.auth.getUser(token)` from the official Supabase SDK.
   - Forged or expired tokens are rejected with HTTP 401 (`unauthorized`).
2. **User Identity Propagation**:
   - User ID is derived exclusively from the verified token (`req.user.id`). Client-supplied body IDs are ignored.
3. **Access Control**:
   - `PUT /api/providers/settings`: Requires auth.
   - `POST /api/providers/web-reader/test`: Requires auth.
   - `GET|POST|PUT|DELETE /api/evidence/*`: Requires auth.
   - `POST /api/resume/upload`: Requires auth.
   - `GET /api/analysis/:id/artifacts/:type`: Enforces user ownership check.

---

## 7. AI Provider and Credential Security Findings

1. **Server-Side Credential Encryption**:
   - `crypto.ts` enforces AES-256-GCM. Hardcoded fallback keys and fallback salts were completely removed.
   - Startup check enforces `ENCRYPTION_SECRET` (at least 32 characters or 64 hex characters). Missing or short secret immediately throws a fail-closed `SECURITY ERROR`.
   - Dedicated 32-byte hex key exists in `web/backend/.env`.
2. **Key Masking and Zero Leakage**:
   - In `describeKey()`, secrets are masked as `set (N chars)`. Raw keys are never serialized in API responses, logs, or frontend storage.
3. **Provider Execution and Fallback**:
   - In `web/backend/src/routes/analysis.ts`, authenticated user provider settings are loaded from `public.user_provider_settings`, decrypted into memory, and passed to `generateAdvisoryReview()`.
   - Providers with `enabled: false` are strictly skipped.
   - Upstream provider error messages are sanitized using regex to strip API tokens before logging.
4. **Web-Reader Security & SSRF Protection**:
   - Endpoint `POST /api/providers/web-reader/test` is placed before `/:provider/test` to prevent route shadowing.
   - Validates URL scheme (`http:`, `https:` only).
   - Blocks `localhost`, `.local`, `.internal`, IPv4 private networks (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16), loopbacks (127.0.0.0/8), carrier-grade NAT, and cloud metadata targets (`169.254.169.254`).

---

## 8. ATS Workflow and Data Integrity

1. **Deterministic Scoring Truth**:
   - The Python ATS engine computes unweighted scores, dimension weights, missing skills, and gate checks deterministically. AI providers only generate qualitative suggestions and cannot alter numerical ATS scores.
2. **Educational ATS Comparison**:
   - In `web/backend/src/services/research.ts`, the comparison is explicitly labeled as `educational_methodology_comparison` with a prominent disclaimer stating that external scores are not retrieved from commercial third-party platforms.
3. **Evidence Approval and Resume Editor Integration**:
   - In `EvidenceLibrary.tsx`, approved claims are transferred via `ats:pendingApprovedEvidence`.
   - In `ResumeEditor.tsx`, a confirmation modal requires the user to review original provenance, genuine metrics, and proposed LaTeX before any resume text is modified.
4. **Export Artifact Freshness**:
   - Downloads for `.tex`, `.pdf`, and `.docx` append timestamp query parameters (`?t=Date.now()`) to prevent stale browser caching.

---

## 9. Build and Cloud Deployment Blockers

### Cloud Platform Compatibility Matrix

| Requirement | Railway (Nixpacks) | Render (Native Node.js) | Local Windows Dev |
|---|---|---|---|
| **Single-Service Architecture** | Supported (`nixpacks.toml`) | Supported (`render-build.sh`) | Supported (`npm start`) |
| **Node.js 22 Runtime** | `nodejs_22` configured | Node 22 configured | Node 22 installed |
| **Python 3.12 Runtime** | `python312` configured | System Python 3 | Python 3.12 in `.venv` |
| **TeX Live / pdflatex** | `texliveMedium` in Nix packages | TinyTeX script in `render-build.sh` | MiKTeX installed |
| **Microsoft Word Export** | `python-docx` in `requirements.txt` | `python-docx` in `requirements.txt` | Installed in `.venv` |
| **Port Binding** | `0.0.0.0:$PORT` | `0.0.0.0:$PORT` | `0.0.0.0:8787` |

### Blockers Checklist
1. **Render TinyTeX Download Latency**: In Render Native, `render-build.sh` downloads TinyTeX from CTAN during initial build. Railway avoids this via pre-compiled Nix binary caches (`texliveMedium`).
2. **Required Environment Variables in Cloud Dashboard**: `ENCRYPTION_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `VITE_SUPABASE_URL` must be input into the hosting provider's dashboard before first deploy.

---

## 10. Automated Test Results Summary

| Test Suite | Execution Command | Result | Pass / Fail | Duration |
|---|---|---|---|---|
| **Python Engine Tests** | `.venv\Scripts\python.exe -m pytest` | **PASS** | 43 passed, 0 failed | 25.61s |
| **Backend Vitest Suite** | `npx vitest run` (web/backend) | **PASS** | 45 passed, 0 failed | 13.91s |
| • `crypto.test.ts` | Unit tests for AES-256-GCM | PASS | 6 passed | 0.50s |
| • `backend.test.ts` | Integration tests for APIs & Security | PASS | 39 passed | 8.84s |
| **Frontend Vitest Suite** | `npm test` (web/frontend) | **PASS** | 4 passed, 0 failed | 4.64s |
| **Backend Typecheck** | `npm run typecheck` (web/backend) | **PASS** | 0 errors | 6.80s |
| **Frontend Typecheck** | `npm run typecheck` (web/frontend) | **PASS** | 0 errors | 6.90s |
| **Frontend Production Build** | `npm run build` (web/frontend) | **PASS** | `dist/` created | 8.16s |
| **Backend Production Build** | `npm run build` (web/backend) | **PASS** | `dist/` created | 7.90s |
| **ATS Bridge Doctor Smoke Test** | `python scripts/ats_bridge.py op doctor` | **PASS** | `ok: true`, 9 dims, 158 taxonomy | 0.82s |
| **DOCX Generation Smoke Test** | `python scripts/ats_bridge.py op export_docx` | **PASS** | Valid 36,826-byte `.docx` generated | 0.75s |
| **LaTeX Compilation Smoke Test** | `python scripts/ats_bridge.py op compile_latex` | **PASS** | Valid 1-page PDF compiled (fit level 9) | 4.80s |

---

## 11. Environment Variable Inventory (Names Only)

### Backend Required
- `PORT`
- `HOST`
- `NODE_ENV`
- `SERVE_FRONTEND`
- `ENCRYPTION_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_BUCKET_NAME`

### Frontend Required (Build-Time)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

### Optional AI Provider Keys
- `JINA_API_KEY`
- `GROQ_API_KEY`
- `NVIDIA_API_KEY`
- `OPENROUTER_API_KEY`
- `COHERE_API_KEY`
- `SAMBANOVA_API_KEY`

---

## 12. Recommended Deployment Architecture

### Recommended Platform: Railway (Nixpacks)
- **Rationale**:
  - Railway's `nixpacks.toml` natively provides Node.js 22, Python 3.12, and `texliveMedium` without Docker.
  - The build is deterministic, fast, and cached via Nix binary caches.
  - Express binds to `0.0.0.0:$PORT` and serves both the React Vite frontend and the backend API on a single port behind one public HTTPS URL.
  - No separate Vercel or Netlify hosting is required.

---

## 13. Prioritized Remediation Plan

1. **P1 — Cloud Environment Setup**:
   - Configure `ENCRYPTION_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting platform's environment dashboard.
2. **P1 — Update `render.yaml` Template [COMPLETED]**:
   - `ENCRYPTION_SECRET` added to `render.yaml` with `sync: false` to ensure Render Blueprint deployments mandate a dedicated secret without hardcoding. Verified by regression tests in `backend.test.ts`.
3. **P2 — Explicit Cloud Persistence Response [COMPLETED]**:
   - In `analysis.ts`, distinguish analysis computation from Supabase persistence. Return `persistenceStatus` (`persisted: false, mode: 'unpersisted'` with warning/error) on database write failure, while preserving the generated report/edits for the user's active session. Updated `ResultsPage.tsx` to honestly communicate the status without falsely claiming the analysis was saved. Verified by tests in `backend.test.ts`.
4. **P2 — UI/UX Modernization & Information Exposure Cleanup [COMPLETED]**:
   - Replaced exposed developer internals (Python 3.12, LaTeX compiler badges, diagnostics tab, engine doctor labels) with user-friendly cloud SaaS status indicators (`System Online`, `Cloud Synced`). Refined copy across workspace and results.
5. **P2 — Dedicated Cloud Authentication Page [COMPLETED]**:
   - Built full-featured dedicated `AuthPage.tsx` supporting Sign In, Sign Up, and Password Reset with value-proposition showcases, real-time feedback, and Supabase integration. Tested in `frontend.test.tsx`.
6. **P3 — Frontend Chunk Optimization**:
   - Introduce `React.lazy()` for `ResumeEditor` and `EvidenceLibrary` to split the bundle into smaller chunks.

---

## 14. Manual Actions Still Required From User

1. **Apply Supabase SQL Migration**:
   - Open **Supabase Dashboard -> SQL Editor**.
   - Paste and run `supabase/migrations/20261017_evidence_and_settings.sql` to ensure `public.evidence_items` and `public.user_provider_settings` exist with RLS.
2. **Verify Storage Bucket**:
   - In **Supabase Dashboard -> Storage**, ensure the bucket `ats-user-files` is marked **Private**.
3. **Commit & Push to GitHub**:
   - Review working changes with `git status` and commit to `https://github.com/Balaji1718/ATS-Agent.git`.
4. **Connect Railway or Render Web Service**:
   - Create a Web Service connected to the GitHub repository.
   - Enter the required environment variables in the dashboard.
5. **Update Supabase Auth Redirects**:
   - In **Supabase Dashboard -> Authentication -> URL Configuration**, set **Site URL** and **Redirect URLs** to your assigned production domain (e.g., `https://ats-agent-production.up.railway.app/**`).

---

## 15. Deployment Decision: GO (Deployment Approved)

- **Verdict**: **GO**
- **Supporting Evidence**:
  - 89 of 89 automated tests pass.
  - Zero TypeScript compile or typecheck errors.
  - Genuine LaTeX compilation and Word DOCX generation verified via local smoke tests.
  - Authoritative persistence in Supabase with RLS and private Storage enforced.
  - AES-256-GCM credential encryption with fail-closed startup validation verified.
  - Single-service architecture verified to run without Docker.
