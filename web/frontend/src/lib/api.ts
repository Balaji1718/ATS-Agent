/**
 * Typed client for the local ATS Resume Agent backend API.
 */

export interface SystemStatus {
  server: {
    port: number;
    host: string;
    logLevel: string;
  };
  engine: {
    python?: string;
    projectRoot?: string;
    weightsSum?: number;
    dimensions?: number;
    skillTaxonomyEntries?: number;
    evidenceProjects?: string[];
    masterResume?: string | null;
    masterResumeExists?: boolean;
    pdflatex?: string | null;
    pdflatexFound?: boolean;
    outputDir?: string;
    gates?: Record<string, number>;
    error?: string;
  };
  ai: {
    enabledByDefault: boolean;
    primary: string;
    fallbackOrder: string[];
    providers: ProviderStatusItem[];
  };
  extraction: {
    enabled: boolean;
    jinaConfigured: boolean;
    jinaEndpoint: string;
  };
}

export interface ProviderStatusItem {
  id: string;
  label: string;
  configured: boolean;
  keyMasked: string;
  model: string;
  models: string[];
  docsUrl: string;
  lastTest?: {
    ok: boolean;
    timestamp: string;
    latencyMs?: number;
    error?: string;
  };
}

export interface ResumeProfile {
  masterResume: string | null;
  masterResumeExists: boolean;
  pdflatexFound: boolean;
  evidenceProjects: string[];
  skillsCount: number;
  resumeScore: number;
  sections: string[];
  skillsByCategory: Record<string, string[]>;
  issues: Array<{
    code: string;
    label: string;
    severity: string;
    message: string;
    location?: string;
  }>;
}

export interface ExtractedJob {
  sourceUrl: string;
  title: string;
  company: string;
  extractedText: string;
  method: 'jina' | 'readability' | 'fallback';
  characterCount: number;
  extractedAt: string;
}

export interface AnalysisPayload {
  jdText: string;
  resumePath?: string;
  resumeId?: string;
  jobUrl?: string;
  tailor?: boolean;
  compile?: boolean;
  topN?: number;
  objectiveOverride?: string;
  aiReview?: boolean;
  aiProvider?: string;
}

export interface AnalysisResponse {
  ok: boolean;
  runId: string;
  report: {
    engine_version: string;
    generated_at: string;
    overall_estimated_match: number;
    raw_unweighted_score: number;
    gates_applied: string[];
    confidence: string;
    confidence_notes: string[];
    disclaimer: string;
    job: {
      title: string;
      company: string;
      required_skills: string[];
      preferred_skills: string[];
      responsibilities: string[];
      min_experience_years?: number;
      required_degree?: string;
      warnings: string[];
      skill_context?: Record<string, string[]>;
    };
    resume: {
      source_path: string;
      sections: string[];
      all_skills: string[];
      projects: string[];
      bullets: number;
      cgpa?: number;
      grad_year?: number;
      degree?: string;
    };
    categories: Array<{
      key: string;
      label: string;
      score: number;
      weight: number;
      contribution: number;
      rationale: string;
    }>;
    skills: Array<{
      skill: string;
      canonical: string;
      importance: string;
      status: 'matched' | 'listed_only' | 'partial' | 'missing' | 'unsupported';
      credit: number;
      surfaces: string[];
      evidence: string[];
      related: string[];
      note: string;
      jd_context: string;
    }>;
    projects: Array<{
      key: string;
      display_name: string;
      one_liner: string;
      relevance: number;
      tech_overlap: string[];
      missing_tech: string[];
      matched_keywords: string[];
      reasons: string[];
      selected: boolean;
    }>;
    ats_issues: Array<{
      code: string;
      label: string;
      severity: string;
      message: string;
    }>;
    actions: Array<{
      priority: number;
      title: string;
      detail: string;
      category: string;
      impact: string;
    }>;
  };
  before?: any;
  ats: any;
  edits?: Array<{
    kind: string;
    summary: string;
    details?: string;
  }>;
  compile?: {
    success: boolean;
    pages: number;
    target_pages: number;
    log_tail?: string;
  } | null;
  artifacts: Record<string, string>;
  aiReview?: {
    provider: string;
    model: string;
    latencyMs: number;
    executiveSummary: string;
    keywordOptimization: string[];
    bulletPointEnhancements: Array<{
      before: string;
      suggestion: string;
      reason: string;
    }>;
    tailoringAdvice: string[];
    disclaimer: string;
  } | null;
  scoreDelta?: number;
}

export interface HistoryRecord {
  id: string;
  timestamp: string;
  jobTitle: string;
  company: string;
  overallScore: number;
  rawScore: number;
  eligibilityPassed: boolean;
  gatesApplied: string[];
  matchedSkillsCount: number;
  missingSkillsCount: number;
  selectedProjects: string[];
  artifacts: Record<string, string>;
  hasPdf: boolean;
  hasTailoredTex: boolean;
  hasAiReview: boolean;
  aiProvider?: string;
  aiModel?: string;
}

export interface ResumeItem {
  id: string;
  title: string;
  original_filename: string;
  source_format: string;
  is_master: boolean;
  is_system?: boolean;
  storage_key?: string | null;
  created_at: string;
  updated_at?: string;
}

import { getCurrentToken } from './supabase.js';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let token: string | null = null;
  try {
    token = await getCurrentToken();
  } catch {
    // Supabase client may not be initialized
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const targetUrl = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const response = await fetch(targetUrl, { ...options, headers });
  const data = await response.json();

  if (!response.ok) {
    const error = data.error || {};
    const message = error.message || `Request failed with status ${response.status}`;
    const err: any = new Error(message);
    err.code = error.code;
    err.details = error.details;
    err.hint = error.hint;
    throw err;
  }

  return data as T;
}

export const api = {
  getStatus: () => request<SystemStatus>('/api/config/status'),
  getResumeProfile: () => request<ResumeProfile>('/api/resume/profile'),
  listResumes: () => request<{ resumes: ResumeItem[] }>('/api/resume'),
  uploadResume: (payload: {
    filename: string;
    contentBase64: string;
    title?: string;
    isMaster?: boolean;
  }) =>
    request<{ ok: boolean; resume: ResumeItem; atsCheck: any }>('/api/resume/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setMasterResume: (id: string) =>
    request<{ ok: boolean; resume: ResumeItem }>(`/api/resume/${id}/master`, {
      method: 'POST',
    }),
  deleteResume: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/resume/${id}`, {
      method: 'DELETE',
    }),
  getResumeDownload: (id: string) =>
    request<{ ok: boolean; downloadUrl: string; filename: string }>(`/api/resume/${id}/download`),
  extractJob: (url: string) =>
    request<{ ok: boolean; job: ExtractedJob }>('/api/jobs/extract', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  runAnalysis: (payload: AnalysisPayload) =>
    request<AnalysisResponse>('/api/analysis', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getHistory: () => request<{ history: HistoryRecord[] }>('/api/analysis'),
  deleteHistoryRecord: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/analysis/${id}`, { method: 'DELETE' }),
  testProvider: (providerId: string) =>
    request<{ ok: boolean; latencyMs: number; model: string; error?: string }>(
      `/api/providers/${providerId}/test`,
      { method: 'POST' }
    ),
};

