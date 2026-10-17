import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  FileDown,
  Sparkles,
  ChevronRight,
  RotateCcw,
  Copy,
  Check,
  Briefcase,
  Layers,
  ArrowUpRight,
  FolderGit2,
  ListChecks,
} from 'lucide-react';
import type { AnalysisResponse } from '../lib/api';
import { ResumeEditor } from '../components/ResumeEditor';

interface ResultsPageProps {
  result: AnalysisResponse;
  onReset: () => void;
  user?: any | null;
}

export const ResultsPage: React.FC<ResultsPageProps> = ({ result, onReset, user }) => {
  const [skillFilter, setSkillFilter] = useState<'all' | 'matched' | 'listed_only' | 'partial' | 'missing'>('all');
  const [copied, setCopied] = useState(false);

  const report = result.report;
  const overall = report.overall_estimated_match || 0;
  const rawOverall = report.raw_unweighted_score || 0;
  const gates = report.gates_applied || [];
  const passedGates = gates.length === 0;

  // Filter skills
  const skills = report.skills || [];
  const filteredSkills = skills.filter((s) => {
    if (skillFilter === 'all') return true;
    return s.status === skillFilter;
  });

  const matchedCount = skills.filter((s) => s.status === 'matched').length;
  const listedCount = skills.filter((s) => s.status === 'listed_only').length;
  const partialCount = skills.filter((s) => s.status === 'partial').length;
  const missingCount = skills.filter((s) => s.status === 'missing').length;

  const handleCopySummary = () => {
    const text = [
      `# ATS Analysis Summary - ${report.job?.title || 'Target Role'}`,
      `Overall Estimated Match: ${overall}/100`,
      `Raw Unweighted Score: ${rawOverall}/100`,
      `Eligibility Status: ${passedGates ? 'Eligible' : `Gated (${gates.join(', ')})`}`,
      `Skills: ${matchedCount} matched (with project evidence), ${listedCount} listed-only, ${missingCount} missing`,
      `Selected Projects: ${(report.projects || []).filter((p) => p.selected).map((p) => p.display_name).join(', ')}`,
      result.aiReview ? `\nAI Advisory Summary:\n${result.aiReview.executiveSummary}` : '',
    ].join('\n');

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getScoreColor = (score: number) => {
    if (score >= 75) return 'text-emerald-600 dark:text-emerald-400 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40';
    if (score >= 55) return 'text-amber-600 dark:text-amber-400 border-amber-500 bg-amber-50 dark:bg-amber-950/40';
    return 'text-rose-600 dark:text-rose-400 border-rose-500 bg-rose-50 dark:bg-rose-950/40';
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      {/* Top action bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Analysis Results
            </span>
            {result.persistence?.persisted && result.persistence.mode === 'cloud' && (
              <span className="inline-flex items-center space-x-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                <CheckCircle2 className="w-3 h-3" />
                <span>Saved to Cloud</span>
              </span>
            )}
            {result.persistence && !result.persistence.persisted && (
              <span className="inline-flex items-center space-x-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                <AlertTriangle className="w-3 h-3" />
                <span>Session Only</span>
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            {report.job?.title || 'Target Role Analysis'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {report.job?.company ? `Targeting ${report.job.company} &bull; ` : ''}
            Engine {report.engine_version || 'v1.0'} &bull; {new Date(report.generated_at).toLocaleString()}
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={handleCopySummary}
            className="flex items-center space-x-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Summary'}</span>
          </button>
          <button
            onClick={onReset}
            className="flex items-center space-x-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold transition-colors shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Analysis</span>
          </button>
        </div>
      </div>

      {/* Cloud Persistence Notification Banner */}
      {result.persistence && !result.persistence.persisted && result.persistence.mode === 'cloud' && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-start space-x-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-sm">Cloud Save Notice</p>
            <p>
              Your analysis was computed successfully, but it could not be saved to your cloud profile history
              {result.persistence.error ? ` (${result.persistence.error})` : ''}.
              You can still review, edit, compile, and download your tailored resume during this session, but this report will not be retained in your account history.
            </p>
          </div>
        </div>
      )}

      {result.persistence && result.persistence.persisted && result.persistence.warning && (
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-xs flex items-start space-x-2.5">
          <AlertTriangle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <span>{result.persistence.warning}</span>
        </div>
      )}

      {/* Main Score Banner & Eligibility */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Overall score card */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Estimated Match Score
              </span>
              {result.scoreDelta !== undefined && result.scoreDelta !== 0 && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  {result.scoreDelta > 0 ? `+${result.scoreDelta} pts tailored` : `${result.scoreDelta} pts`}
                </span>
              )}
            </div>

            <div className="flex items-baseline space-x-3 mt-4">
              <span className="text-5xl font-black tracking-tight text-slate-900 dark:text-white">
                {Math.round(overall)}
              </span>
              <span className="text-xl font-medium text-slate-400">/ 100</span>
            </div>

            <div className="mt-4">
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-1000"
                  style={{ width: `${Math.min(100, Math.max(0, overall))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Unweighted raw score:</span>{' '}
            {rawOverall}/100 &bull; Confidence:{' '}
            <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
              {report.confidence || 'medium'}
            </span>
          </div>
        </div>

        {/* Eligibility & Gates card */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Eligibility & Hard Gates
            </span>
            <div className="flex items-center space-x-2 mt-3">
              {passedGates ? (
                <>
                  <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    Hard Requirements Passed
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-6 h-6 text-amber-500" />
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    Eligibility Cap Applied
                  </span>
                </>
              )}
            </div>

            <div className="mt-4 space-y-2 text-xs">
              {passedGates ? (
                <p className="text-slate-600 dark:text-slate-400">
                  No hard eligibility gates were triggered. The candidate meets the configured degree, experience, and core skill requirements for this role.
                </p>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">Active Gates:</p>
                  <ul className="list-disc list-inside space-y-0.5">
                    {gates.map((g, idx) => (
                      <li key={idx} className="font-mono text-[11px]">
                        {g}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-400">
            Hard gates cap final scores when critical job prerequisites are absent.
          </div>
        </div>

        {/* Generated Artifacts card */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Verified Generated Artifacts
            </span>
            <p className="text-xs text-slate-500 mt-1">
              Authoritative files written to disk for this run:
            </p>

            <div className="mt-4 space-y-2">
              {result.artifacts.pdf ? (
                <a
                  href={result.artifacts.pdf}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                >
                  <span className="flex items-center space-x-2">
                    <FileDown className="w-4 h-4" />
                    <span>Download 1-Page PDF</span>
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-slate-400 text-xs flex items-center justify-between">
                  <span>PDF generation not executed</span>
                </div>
              )}

              {result.artifacts.report && (
                <a
                  href={result.artifacts.report}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 transition-colors"
                >
                  <span className="flex items-center space-x-2">
                    <FileDown className="w-4 h-4" />
                    <span>Markdown Report (report.md)</span>
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}

              {result.artifacts.tex && (
                <a
                  href={result.artifacts.tex}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium hover:bg-slate-100 transition-colors"
                >
                  <span className="flex items-center space-x-2">
                    <FileDown className="w-4 h-4" />
                    <span>Tailored LaTeX (.tex)</span>
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-400">
            Files served via allowlisted, traversal-protected endpoint.
          </div>
        </div>
      </div>

      {/* Transparent Disclaimer */}
      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
        <strong>Engine Transparency Note:</strong> {report.disclaimer || 'This is an independent, rule-based estimate, not an employer ATS score. It does not predict or guarantee shortlisting.'}
      </div>

      {/* Score Category Breakdown */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Layers className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Explainable Score Dimensions
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            9 Weighted Categories (Sum: 100%)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          {(report.categories || []).map((cat) => (
            <div
              key={cat.key}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-slate-200">
                    {cat.label}
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                    {cat.score}/100
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 mt-2 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${cat.score}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2.5 leading-snug">
                  {cat.rationale}
                </p>
              </div>

              <div className="mt-3 pt-2 border-t border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between text-[11px] text-slate-400">
                <span>Weight: {cat.weight}%</span>
                <span>Contributes: {cat.contribution} pts</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Skills Assessment Matrix */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <ListChecks className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Skills Coverage & Evidence
            </h2>
          </div>

          {/* Filter pills */}
          <div className="flex items-center space-x-1.5 overflow-x-auto text-xs">
            <button
              onClick={() => setSkillFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                skillFilter === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              All ({skills.length})
            </button>
            <button
              onClick={() => setSkillFilter('matched')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                skillFilter === 'matched'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              Matched ({matchedCount})
            </button>
            <button
              onClick={() => setSkillFilter('listed_only')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                skillFilter === 'listed_only'
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
              }`}
            >
              Listed Only ({listedCount})
            </button>
            <button
              onClick={() => setSkillFilter('missing')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                skillFilter === 'missing'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
              }`}
            >
              Missing ({missingCount})
            </button>
          </div>
        </div>

        {/* Skills grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {filteredSkills.map((s, idx) => {
            const isMatched = s.status === 'matched';
            const isListed = s.status === 'listed_only';
            const isMissing = s.status === 'missing';

            return (
              <div
                key={idx}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/20 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      {s.canonical}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        isMatched
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : isListed
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          : isMissing
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {s.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 mt-1 flex items-center space-x-2">
                    <span className="capitalize">{s.importance}</span>
                    <span>&bull;</span>
                    <span>Credit: {Math.round(s.credit * 100)}%</span>
                  </div>

                  {s.evidence && s.evidence.length > 0 && (
                    <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/30 p-2 rounded-lg">
                      <span className="font-semibold">Evidence:</span> {s.evidence.join(', ')}
                    </div>
                  )}

                  {s.jd_context && (
                    <div className="mt-2 text-[11px] text-slate-500 italic bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                      "{s.jd_context}"
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Projects */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center space-x-2">
          <FolderGit2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Projects Selected by Engine
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          The engine ranked your 5 evidence projects and tailored the resume with the highest-relevance matches:
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {(report.projects || [])
            .filter((p) => p.selected)
            .map((proj) => (
              <div
                key={proj.key}
                className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/20 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    {proj.display_name}
                  </h3>
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-900 px-2 py-0.5 rounded-full">
                    {proj.relevance}% relevance
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400">{proj.one_liner}</p>

                {proj.tech_overlap && proj.tech_overlap.length > 0 && (
                  <div className="pt-2 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Tech Overlap:
                    </span>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {proj.tech_overlap.map((t, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
        </div>
      </div>

      {/* AI Advisory Review Card (Optional) */}
      {result.aiReview && (
        <div className="bg-gradient-to-br from-slate-900 to-slate-950 text-white rounded-2xl p-6 shadow-md border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <h2 className="text-lg font-bold">AI Advisory Review</h2>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                Advisory Only
              </span>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Provider: {result.aiReview.provider} ({result.aiReview.model}) &bull; {result.aiReview.latencyMs}ms
            </span>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            {result.aiReview.executiveSummary}
          </p>

          {/* Bullet Enhancements */}
          {result.aiReview.bulletPointEnhancements && result.aiReview.bulletPointEnhancements.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Suggested Bullet Point Refinements
              </span>
              <div className="space-y-3">
                {result.aiReview.bulletPointEnhancements.map((b, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 text-xs space-y-1.5">
                    {b.before && (
                      <p className="text-slate-400 line-through">
                        &ldquo;{b.before}&rdquo;
                      </p>
                    )}
                    <p className="text-emerald-300 font-medium">
                      &ldquo;{b.suggestion}&rdquo;
                    </p>
                    <p className="text-[11px] text-slate-400 italic">
                      Reason: {b.reason}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tailoring Advice */}
          {result.aiReview.tailoringAdvice && result.aiReview.tailoringAdvice.length > 0 && (
            <div className="pt-3 border-t border-slate-800 text-xs space-y-2">
              <span className="font-bold text-slate-400 uppercase tracking-wider">
                Tailoring Recommendations
              </span>
              <ul className="list-disc list-inside space-y-1 text-slate-300">
                {result.aiReview.tailoringAdvice.map((a, idx) => (
                  <li key={idx}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-3 border-t border-slate-800 text-[11px] text-slate-400">
            {result.aiReview.disclaimer}
          </div>
        </div>
      )}
      <ResumeEditor result={result} user={user} />
    </div>
  );
};
