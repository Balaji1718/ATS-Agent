import React, { useState } from 'react';
import {
  FileText,
  Globe,
  Sliders,
  Sparkles,
  ArrowRight,
  Loader2,
  AlertCircle,
  CheckCircle2,
  FileCheck,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  UploadCloud,
  Plus,
} from 'lucide-react';
import {
  api,
  type AnalysisPayload,
  type AnalysisResponse,
  type ResumeProfile,
  type SystemStatus,
  type ResumeItem,
} from '../lib/api';

interface WorkspacePageProps {
  systemStatus: SystemStatus | null;
  resumeProfile: ResumeProfile | null;
  user?: any | null;
  onOpenAuth?: () => void;
  onAnalysisComplete: (result: AnalysisResponse) => void;
}

export const WorkspacePage: React.FC<WorkspacePageProps> = ({
  systemStatus,
  resumeProfile,
  user,
  onOpenAuth,
  onAnalysisComplete,
}) => {
  const [inputMode, setInputMode] = useState<'paste' | 'url'>('paste');
  const [jobUrl, setJobUrl] = useState('');
  const [jobText, setJobText] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlSuccessMessage, setUrlSuccessMessage] = useState<string | null>(null);

  // Resumes list & active resume selection
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string>('system-default-master');
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const fetchResumes = async () => {
    try {
      const data = await api.listResumes();
      setResumes(data.resumes || []);
      const master = (data.resumes || []).find((r) => r.is_master);
      if (master) {
        setSelectedResumeId(master.id);
      }
    } catch (err: any) {
      console.warn('Could not fetch resumes:', err.message);
    }
  };

  React.useEffect(() => {
    fetchResumes();
  }, [user]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!user) {
      if (onOpenAuth) onOpenAuth();
      return;
    }

    setUploadLoading(true);
    setUploadError(null);

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const resultStr = reader.result as string;
          const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
          const res = await api.uploadResume({
            filename: file.name,
            contentBase64: base64,
            isMaster: false,
          });
          await fetchResumes();
          setSelectedResumeId(res.resume.id);
        } catch (err: any) {
          setUploadError(err.message || 'Failed to upload resume.');
        } finally {
          setUploadLoading(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
      reader.onerror = () => {
        setUploadError('Failed reading resume file.');
        setUploadLoading(false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setUploadError(err.message || 'Failed to process file.');
      setUploadLoading(false);
    }
  };

  // Settings
  const [topN, setTopN] = useState(2);
  const [tailor, setTailor] = useState(true);
  const [compile, setCompile] = useState(true);
  const [objectiveOverride, setObjectiveOverride] = useState('');
  const [aiReview, setAiReview] = useState(false);
  const [aiProvider, setAiProvider] = useState<string>(systemStatus?.ai?.primary || 'groq');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Analysis execution state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState(0);

  const steps = [
    'Validating job description and requirements...',
    'Running deterministic ATS skill & keyword matching...',
    'Ranking evidence-backed projects and tailoring LaTeX...',
    'Compiling LaTeX to verified one-page A4 PDF...',
    'Generating optional advisory review...',
  ];

  const handleExtractUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobUrl.trim()) return;

    setUrlLoading(true);
    setUrlError(null);
    setUrlSuccessMessage(null);

    try {
      const res = await api.extractJob(jobUrl.trim());
      if (res.job && res.job.extractedText) {
        setJobText(res.job.extractedText);
        setInputMode('paste'); // Switch to editor so user can review and edit
        setUrlSuccessMessage(
          `Extracted ${res.job.characterCount} characters using ${
            res.job.method === 'jina' ? 'Jina Reader' : 'Readability engine'
          }. Please review and edit before analysis.`
        );
      } else {
        setUrlError('No readable job text could be extracted from this URL.');
      }
    } catch (err: any) {
      setUrlError(err.message || 'Failed to extract job description from URL.');
    } finally {
      setUrlLoading(false);
    }
  };

  const handleRunAnalysis = async () => {
    if (!jobText.trim() || jobText.trim().length < 10) {
      setAnalysisError('Please provide a job description of at least 10 characters.');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError(null);
    setCurrentStep(0);

    const stepInterval = setInterval(() => {
      setCurrentStep((prev) => (prev < steps.length - 1 ? prev + 1 : prev));
    }, 1800);

    const payload: AnalysisPayload = {
      jdText: jobText.trim(),
      resumeId: selectedResumeId !== 'system-default-master' ? selectedResumeId : undefined,
      jobUrl: inputMode === 'url' && jobUrl.trim() ? jobUrl.trim() : undefined,
      tailor,
      compile,
      topN,
      objectiveOverride: objectiveOverride.trim() || undefined,
      aiReview,
      aiProvider: aiReview ? aiProvider : undefined,
    };

    try {
      const result = await api.runAnalysis(payload);
      clearInterval(stepInterval);
      onAnalysisComplete(result);
    } catch (err: any) {
      clearInterval(stepInterval);
      setAnalysisError(err.message || 'ATS Analysis failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const configuredProviders = systemStatus?.ai?.providers?.filter((p) => p.configured) || [];
  const currentResume = resumes.find((r) => r.id === selectedResumeId);

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      {/* Header Banner with Resume Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            ATS Resume Agent Workspace
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Rule-based match estimation, verified LaTeX tailoring, and one-page enforcement.
          </p>
        </div>

        {/* Resume Selection & Upload Controls */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="flex items-center space-x-3 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="p-2 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Target Resume:
                </span>
                <select
                  value={selectedResumeId}
                  onChange={(e) => setSelectedResumeId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-emerald-700 dark:text-emerald-400 focus:outline-none cursor-pointer"
                >
                  <option value="system-default-master">
                    Master Resume Template ({resumeProfile?.masterResume ? resumeProfile.masterResume.split('\\').pop() : 'master_resume.tex'})
                  </option>
                  {resumes
                    .filter((r) => !r.is_system && r.id !== 'system-default-master')
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.source_format?.toUpperCase()}) {r.is_master ? '★' : ''}
                      </option>
                    ))}
                </select>
              </div>
              <p className="text-[11px] text-slate-500 font-mono truncate max-w-[240px]">
                {currentResume ? `${currentResume.original_filename} (${currentResume.source_format?.toUpperCase()})` : 'master_resume.tex'}
              </p>
            </div>
          </div>

          <div>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".tex,.pdf,.docx,.txt"
              className="hidden"
            />
            <button
              onClick={() => {
                if (!user && onOpenAuth) {
                  onOpenAuth();
                } else {
                  fileInputRef.current?.click();
                }
              }}
              disabled={uploadLoading}
              className="flex items-center space-x-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors shadow-sm"
              title="Upload custom resume (.tex, .pdf, .docx, .txt)"
            >
              {uploadLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              ) : (
                <UploadCloud className="w-4 h-4 text-emerald-500" />
              )}
              <span>{uploadLoading ? 'Uploading...' : '+ Upload Resume'}</span>
            </button>
          </div>
        </div>
      </div>

      {uploadError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {/* Main Input Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* Method Selection Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
          <button
            onClick={() => setInputMode('paste')}
            className={`flex-1 flex items-center justify-center space-x-2 py-3.5 px-4 text-sm font-medium border-b-2 transition-all ${
              inputMode === 'paste'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Paste Job Description</span>
          </button>
          <button
            onClick={() => setInputMode('url')}
            className={`flex-1 flex items-center justify-center space-x-2 py-3.5 px-4 text-sm font-medium border-b-2 transition-all ${
              inputMode === 'url'
                ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>Import from Job URL</span>
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* URL Import Mode */}
          {inputMode === 'url' && (
            <div className="space-y-4">
              <form onSubmit={handleExtractUrl} className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <input
                    type="url"
                    value={jobUrl}
                    onChange={(e) => setJobUrl(e.target.value)}
                    placeholder="https://jobs.example.com/posting/senior-software-engineer"
                    required
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={urlLoading || !jobUrl.trim()}
                  className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-medium text-sm flex items-center justify-center space-x-2 transition-colors shadow-sm shadow-emerald-600/20"
                >
                  {urlLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                  <span>{urlLoading ? 'Importing...' : 'Import Content'}</span>
                </button>
              </form>

              {urlError && (
                <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm flex items-start space-x-3">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Extraction Failed</p>
                    <p className="text-xs mt-0.5">{urlError}</p>
                    <button
                      onClick={() => setInputMode('paste')}
                      className="mt-2 text-xs font-semibold underline hover:text-rose-900 dark:hover:text-rose-100"
                    >
                      Switch to manual paste instead
                    </button>
                  </div>
                </div>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports public job postings via SSRF-protected fetcher & Jina Reader. If the job page is behind a login or bot block, paste the description text directly.
              </p>
            </div>
          )}

          {/* Paste / Review Editor */}
          {urlSuccessMessage && inputMode === 'paste' && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs flex items-center justify-between">
              <span className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{urlSuccessMessage}</span>
              </span>
              <button onClick={() => setUrlSuccessMessage(null)} className="font-bold ml-2">
                &times;
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="job-description-editor" className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Job Description Text
              </label>
              <span className="text-xs font-mono text-slate-500">
                {jobText.length.toLocaleString()} characters
              </span>
            </div>
            <textarea
              id="job-description-editor"
              value={jobText}
              onChange={(e) => setJobText(e.target.value)}
              placeholder="Paste the full job description here (responsibilities, required skills, preferred qualifications, experience requirements)..."
              rows={12}
              className="w-full p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm leading-relaxed"
            />
          </div>

          {/* Quick options bar */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center space-x-6 text-sm text-slate-700 dark:text-slate-300">
              <label className="flex items-center space-x-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tailor}
                  onChange={(e) => setTailor(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                />
                <span className="font-medium">Tailor LaTeX Resume</span>
              </label>

              <label className="flex items-center space-x-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compile}
                  onChange={(e) => setCompile(e.target.checked)}
                  disabled={!tailor}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4 disabled:opacity-40"
                />
                <span className="font-medium">Compile to 1-Page PDF</span>
              </label>

              <label className="flex items-center space-x-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiReview}
                  onChange={(e) => setAiReview(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                />
                <span className="font-medium flex items-center space-x-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Optional AI Review</span>
                </span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="flex items-center space-x-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{showAdvanced ? 'Hide Advanced Options' : 'Advanced Options'}</span>
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Advanced Accordion */}
          {showAdvanced && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-4 mt-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Projects to Select (1 to 5)
                  </label>
                  <div className="flex items-center space-x-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTopN(n)}
                        className={`w-9 h-9 rounded-lg text-sm font-semibold transition-colors ${
                          topN === n
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                    <span className="text-xs text-slate-500 ml-2">
                      (Engine default is 2 best evidence-backed projects)
                    </span>
                  </div>
                </div>

                {aiReview && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Primary AI Provider
                    </label>
                    <select
                      value={aiProvider}
                      onChange={(e) => setAiProvider(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                    >
                      {configuredProviders.length > 0 ? (
                        configuredProviders.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} ({p.model})
                          </option>
                        ))
                      ) : (
                        <option value="none">No providers configured in .env</option>
                      )}
                    </select>
                    <p className="text-[11px] text-slate-500 mt-1">
                      AI is advisory only. Fallback chain will engage if primary fails.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Target Objective Override (Optional)
                </label>
                <input
                  type="text"
                  value={objectiveOverride}
                  onChange={(e) => setObjectiveOverride(e.target.value)}
                  placeholder="e.g. Senior Software Engineer specializing in distributed backend systems"
                  maxLength={600}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                />
              </div>
            </div>
          )}

          {/* Action error */}
          {analysisError && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm flex items-start space-x-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Analysis Failed</p>
                <p className="text-xs mt-0.5">{analysisError}</p>
              </div>
            </div>
          )}

          {/* Submit Action */}
          <div className="pt-4 flex items-center justify-end">
            <button
              onClick={handleRunAnalysis}
              disabled={isAnalyzing || !jobText.trim()}
              className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white font-bold text-base flex items-center justify-center space-x-3 transition-all shadow-md shadow-emerald-600/20 active:scale-[0.98]"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Processing ATS Analysis...</span>
                </>
              ) : (
                <>
                  <span>Analyze Job & Resume</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Step Progress Modal / Card */}
      {isAnalyzing && (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-500/30 shadow-lg space-y-4">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-600">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">Analysis in Progress</h3>
              <p className="text-xs text-slate-500">The authoritative Python engine is executing.</p>
            </div>
          </div>

          <div className="space-y-2">
            {steps.map((s, idx) => {
              const isPast = currentStep > idx;
              const isCurrent = currentStep === idx;
              return (
                <div key={idx} className="flex items-center space-x-3 text-xs">
                  {isPast ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : isCurrent ? (
                    <Loader2 className="w-4 h-4 text-emerald-600 animate-spin shrink-0" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-700 shrink-0" />
                  )}
                  <span
                    className={`${
                      isCurrent
                        ? 'font-bold text-emerald-600 dark:text-emerald-400'
                        : isPast
                        ? 'text-slate-600 dark:text-slate-400 line-through opacity-70'
                        : 'text-slate-400 dark:text-slate-600'
                    }`}
                  >
                    {s}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Informational Rules Box */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600 dark:text-slate-400">
        <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800">
          <span className="font-bold text-slate-900 dark:text-white block mb-1">
            Deterministic Engine
          </span>
          Scores, eligibility checks, and evidence requirements are calculated strictly by transparent rules in Python, not AI guesses.
        </div>
        <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800">
          <span className="font-bold text-slate-900 dark:text-white block mb-1">
            Evidence Validation
          </span>
          Skills claimed on the resume are verified against documented project history in FindBack, AirQuality, HealthGuardian, etc.
        </div>
        <div className="p-4 rounded-xl bg-white/60 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800">
          <span className="font-bold text-slate-900 dark:text-white block mb-1">
            One-Page LaTeX PDF
          </span>
          Tailored resumes are compiled with MiKTeX pdflatex and verified to fit strictly on one single page.
        </div>
      </div>
    </div>
  );
};
