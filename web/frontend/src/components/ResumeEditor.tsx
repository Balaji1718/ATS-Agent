import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  X,
  Pencil,
  Loader2,
  FileDown,
  RotateCcw,
  Save,
  AlertCircle,
  Sparkles,
  GitCompare,
  Eye,
  FileText,
  CheckCircle2,
  DownloadCloud,
} from 'lucide-react';
import { api, type AnalysisResponse } from '../lib/api';
import { getCurrentToken } from '../lib/supabase';

type ProposalState = 'pending' | 'accepted' | 'rejected';

const LATEX_SPECIALS: Record<string, string> = { '&': '\\&', '%': '\\%', '#': '\\#', $: '\\$', _: '\\_' };
export function escapeLatex(text: string): string {
  return text.replace(/(?<!\\)[&%#$_]/g, (c) => LATEX_SPECIALS[c]);
}

function lineDiff(a: string, b: string) {
  const aLines = a.split('\n');
  const bLines = b.split('\n');
  const aSet = new Set(aLines);
  const bSet = new Set(bLines);
  return {
    removed: aLines.filter((l) => !bSet.has(l)),
    added: bLines.filter((l) => !aSet.has(l)),
  };
}

interface Props {
  result: AnalysisResponse;
  user?: any | null;
}

export const ResumeEditor: React.FC<Props> = ({ result, user }) => {
  const texUrl = result.artifacts?.tex;
  const initialPdfUrl = result.artifacts?.pdf;

  const [original, setOriginal] = useState<string | null>(null);
  const [source, setSource] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);

  // Evidence Library approval integration
  const [pendingApprovedItems, setPendingApprovedItems] = useState<any[]>([]);
  const [showEvidenceModal, setShowEvidenceModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview' | 'split'>('editor');

  // PDF Preview & Compile State
  const [currentPdfUrl, setCurrentPdfUrl] = useState<string | null>(initialPdfUrl || null);
  const [compiling, setCompiling] = useState(false);
  const [compileMessage, setCompileMessage] = useState<string | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);

  // DOCX Export State
  const [exportingDocx, setExportingDocx] = useState(false);
  const [docxError, setDocxError] = useState<string | null>(null);

  // AI Proposals
  const proposals = result.aiReview?.bulletPointEnhancements || [];
  const [states, setStates] = useState<ProposalState[]>(() => proposals.map(() => 'pending'));
  const [edited, setEdited] = useState<string[]>(() => proposals.map((p) => p.suggestion));
  const [editingIdx, setEditingIdx] = useState<number | null>(null);

  // Re-scoring State
  const [rescoring, setRescoring] = useState(false);
  const [rescoreError, setRescoreError] = useState<string | null>(null);
  const [rescore, setRescore] = useState<{ score: number; resumeTitle: string } | null>(null);

  // Load raw LaTeX source
  useEffect(() => {
    if (!texUrl) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const token = await getCurrentToken().catch(() => null);
        const res = await fetch(texUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) throw new Error(`Could not load LaTeX source (HTTP ${res.status}).`);
        const text = await res.text();
        if (!cancelled) {
          setOriginal(text);
          setSource(text);
        }
      } catch (err: any) {
        if (!cancelled) setLoadError(err.message || 'Could not load LaTeX source.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [texUrl]);

  // Load pending approved evidence from Evidence Library
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('ats:pendingApprovedEvidence');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPendingApprovedItems(parsed);
        }
      }
    } catch {}
  }, []);

  const handleInsertApprovedEvidence = () => {
    if (!source || pendingApprovedItems.length === 0) return;

    // Generate cleanly formatted LaTeX items
    const snippets = pendingApprovedItems
      .map((item) => {
        const safeTitle = escapeLatex(item.title);
        const safeDesc = escapeLatex(item.description);
        return `    \\resumeItem{\\textbf{${safeTitle}}: ${safeDesc}}`;
      })
      .join('\n');

    let updated = source;
    // Find last \end{itemize} in the document
    const lastItemize = updated.lastIndexOf('\\end{itemize}');
    if (lastItemize !== -1) {
      updated = updated.slice(0, lastItemize) + snippets + '\n' + updated.slice(lastItemize);
    } else {
      const endDoc = updated.lastIndexOf('\\end{document}');
      if (endDoc !== -1) {
        updated =
          updated.slice(0, endDoc) +
          '\n% Verified Evidence Items Added from Evidence Library\n\\begin{itemize}\n' +
          snippets +
          '\n\\end{itemize}\n' +
          updated.slice(endDoc);
      } else {
        updated += '\n' + snippets;
      }
    }

    setSource(updated);
    try {
      sessionStorage.removeItem('ats:pendingApprovedEvidence');
    } catch {}
    setPendingApprovedItems([]);
    setShowEvidenceModal(false);
  };

  const diff = useMemo(() => (original !== null ? lineDiff(original, source) : { removed: [], added: [] }), [original, source]);
  const dirty = original !== null && source !== original;

  const countOccurrences = (str: string, substr: string) => {
    if (!substr) return 0;
    return str.split(substr).length - 1;
  };

  const findable = (before: string) => before.trim().length > 0 && source.includes(before.trim());

  const accept = (idx: number) => {
    const before = proposals[idx].before.trim();
    if (!source.includes(before)) return;

    const occurrences = countOccurrences(source, before);
    const replacement = escapeLatex(edited[idx].trim());

    if (occurrences > 1) {
      // Replace only the first occurrence cleanly
      setSource((s) => {
        const i = s.indexOf(before);
        return s.slice(0, i) + replacement + s.slice(i + before.length);
      });
    } else {
      setSource((s) => s.replace(before, replacement));
    }

    setStates((st) => st.map((v, i) => (i === idx ? 'accepted' : v)));
    setEditingIdx(null);
  };

  const reject = (idx: number) => setStates((st) => st.map((v, i) => (i === idx ? 'rejected' : v)));

  // 1. Download .tex
  const downloadTex = () => {
    const blob = new Blob([source], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `resume_revised_${result.runId}.tex`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // 2. Genuine PDF Compilation & Preview
  const handleCompilePdf = async (autoDownload = false) => {
    if (!source) return;
    setCompiling(true);
    setCompileError(null);
    setCompileMessage(null);

    try {
      const res = await api.compileEditedTex(result.runId, source);
      if (res.ok && res.success) {
        const freshUrl = `${res.pdfUrl}?t=${Date.now()}`;
        setCurrentPdfUrl(freshUrl);
        setCompileMessage(
          `Compiled verified ${res.pageCount}-page PDF successfully${res.fitLevel > 0 ? ` (Fit ladder level ${res.fitLevel})` : ''}.`
        );

        if (autoDownload) {
          const a = document.createElement('a');
          a.href = freshUrl;
          a.download = `resume_revised_${result.runId}.pdf`;
          a.click();
        }
      } else {
        const errList = (res.errors || []).join(', ');
        setCompileError(errList || 'pdflatex failed to produce a valid PDF.');
      }
    } catch (err: any) {
      setCompileError(err.message || 'LaTeX compilation failed.');
    } finally {
      setCompiling(false);
    }
  };

  // 3. Genuine Word .docx Export
  const handleExportDocx = async () => {
    if (!source) return;
    setExportingDocx(true);
    setDocxError(null);

    try {
      const res = await api.exportDocx(result.runId, source);
      if (res.ok && res.success) {
        const a = document.createElement('a');
        a.href = `${res.docxUrl}?t=${Date.now()}`;
        a.download = `resume_revised_${result.runId}.docx`;
        a.click();
      } else {
        setDocxError('Failed to generate Word document.');
      }
    } catch (err: any) {
      setDocxError(err.message || 'Word export failed.');
    } finally {
      setExportingDocx(false);
    }
  };

  // 4. Save as new version and re-score
  const saveAndRescore = async () => {
    const jdText = result.jobDescription || sessionStorage.getItem('ats:lastJd') || '';
    if (!jdText) {
      setRescoreError('The job description for this run is no longer available. Run a new analysis from the workspace.');
      return;
    }
    setRescoring(true);
    setRescoreError(null);
    try {
      const bytes = new TextEncoder().encode(source);
      let bin = '';
      bytes.forEach((b) => (bin += String.fromCharCode(b)));
      const jobTitle = result.report?.job?.title || 'resume';
      const title = `Revised – ${jobTitle} (${new Date().toLocaleDateString()})`;

      const up = await api.uploadResume({
        filename: `resume_revised_${result.runId}.tex`,
        contentBase64: btoa(bin),
        title,
        isMaster: false,
      });

      const res = await api.runAnalysis({
        jdText,
        resumeId: up.resume.id,
        tailor: false,
        compile: false,
      });

      setRescore({
        score: res.report.overall_estimated_match,
        resumeTitle: up.resume.title,
      });
    } catch (err: any) {
      setRescoreError(err.message || 'Re-scoring failed.');
    } finally {
      setRescoring(false);
    }
  };

  if (!texUrl) {
    return (
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Resume editor</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          This run produced no tailored LaTeX file. Enable "Tailor resume" in the workspace to edit the result here.
        </p>
      </section>
    );
  }

  const baseScore = result.report.overall_estimated_match;

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Resume Editor &amp; Export</h2>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              LaTeX Engine
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manual edits stay local until you save a new revision. Your original uploaded resume is completely preserved.
          </p>
        </div>

        {/* View mode toggle */}
        <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl self-start md:self-auto">
          <button
            onClick={() => setActiveTab('editor')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors ${
              activeTab === 'editor'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Editor</span>
          </button>
          <button
            onClick={() => setActiveTab('split')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors ${
              activeTab === 'split'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Split View</span>
          </button>
          <button
            onClick={() => setActiveTab('preview')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-colors ${
              activeTab === 'preview'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>PDF Preview</span>
          </button>
        </div>
      </div>

      {/* Pending Evidence Approval Banner */}
      {pendingApprovedItems.length > 0 && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-2 text-emerald-800 dark:text-emerald-300">
            <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>{pendingApprovedItems.length} approved evidence {pendingApprovedItems.length === 1 ? 'claim' : 'claims'}</strong> from your Evidence Library ready for review.
            </span>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => setShowEvidenceModal(true)}
              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm transition-colors"
            >
              Review &amp; Insert
            </button>
            <button
              onClick={() => {
                sessionStorage.removeItem('ats:pendingApprovedEvidence');
                setPendingApprovedItems([]);
              }}
              className="px-2 py-1 text-slate-400 hover:text-slate-600 text-xs"
              title="Dismiss"
            >
              &times;
            </button>
          </div>
        </div>
      )}

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowDiff((v) => !v)}
            disabled={!dirty}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>{showDiff ? 'Hide Changes' : 'Show Diff'}</span>
          </button>

          <button
            onClick={() => original !== null && setSource(original)}
            disabled={!dirty}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Revert to Original</span>
          </button>

          <button
            onClick={() => handleCompilePdf(false)}
            disabled={!source || compiling}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 transition-colors shadow-sm"
          >
            {compiling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{compiling ? 'Compiling PDF...' : 'Compile &amp; Preview PDF'}</span>
          </button>
        </div>

        {/* Downloads & Persistence */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={downloadTex}
            disabled={!source}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
            title="Download editable LaTeX source"
          >
            <FileDown className="w-3.5 h-3.5 text-blue-500" />
            <span>.TEX</span>
          </button>

          <button
            onClick={() => handleCompilePdf(true)}
            disabled={!source || compiling}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
            title="Compile and download PDF"
          >
            {compiling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DownloadCloud className="w-3.5 h-3.5 text-rose-500" />}
            <span>.PDF</span>
          </button>

          <button
            onClick={handleExportDocx}
            disabled={!source || exportingDocx}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 transition-colors shadow-sm"
            title="Export genuine editable Microsoft Word document"
          >
            {exportingDocx ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DownloadCloud className="w-3.5 h-3.5 text-blue-600" />}
            <span>{exportingDocx ? 'Generating Word...' : '.DOCX (Word)'}</span>
          </button>

          {user ? (
            <button
              onClick={saveAndRescore}
              disabled={!dirty || rescoring}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 shadow-sm transition-colors"
            >
              {rescoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Version &amp; Re-score</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500 self-center">Sign in to save revisions.</span>
          )}
        </div>
      </div>

      {/* Status Messages */}
      {compileMessage && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{compileMessage}</span>
        </div>
      )}

      {compileError && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{compileError}</span>
        </div>
      )}

      {docxError && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{docxError}</span>
        </div>
      )}

      {rescoreError && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{rescoreError}</span>
        </div>
      )}

      {rescore && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <div>
            Saved revision <strong>"{rescore.resumeTitle}"</strong>.
            New ATS Match Score: <strong className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{rescore.score}%</strong>{' '}
            (was {baseScore}%, {rescore.score - baseScore >= 0 ? '+' : ''}
            {(rescore.score - baseScore).toFixed(1)} pts).
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Editor / Preview Area */}
        <div className={`${proposals.length > 0 ? 'lg:col-span-3' : 'lg:col-span-5'} space-y-3`}>
          {loading && (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-6">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading verified LaTeX source…</span>
            </div>
          )}

          {loadError && (
            <div className="flex items-start gap-2 text-sm text-red-600 dark:text-red-400 py-4">
              <AlertCircle className="w-4 h-4 mt-0.5" />
              <span>{loadError}</span>
            </div>
          )}

          {original !== null && (
            <div className="space-y-3">
              {activeTab === 'editor' && (
                <textarea
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  spellCheck={false}
                  className="w-full h-[32rem] font-mono text-xs leading-relaxed p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              )}

              {activeTab === 'preview' && (
                <div>
                  {currentPdfUrl ? (
                    <iframe
                      src={currentPdfUrl}
                      className="w-full h-[32rem] rounded-xl border border-slate-300 dark:border-slate-700 bg-white"
                      title="PDF Preview"
                    />
                  ) : (
                    <div className="w-full h-[32rem] flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 text-xs space-y-2">
                      <p>No compiled PDF available for preview.</p>
                      <button
                        onClick={() => handleCompilePdf(false)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Compile Now
                      </button>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'split' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <textarea
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    spellCheck={false}
                    className="w-full h-[32rem] font-mono text-[11px] leading-relaxed p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  {currentPdfUrl ? (
                    <iframe
                      src={currentPdfUrl}
                      className="w-full h-[32rem] rounded-xl border border-slate-300 dark:border-slate-700 bg-white"
                      title="PDF Preview"
                    />
                  ) : (
                    <div className="w-full h-[32rem] flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 text-xs">
                      <p>Click "Compile &amp; Preview PDF" to see preview.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {showDiff && dirty && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 font-mono text-[11px] max-h-64 overflow-auto space-y-0.5 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="font-sans font-bold text-xs text-slate-500 mb-2">Line-by-line Diff:</div>
              {diff.removed.map((l, i) => (
                <div key={`r${i}`} className="text-red-600 dark:text-red-400 whitespace-pre-wrap">
                  - {l}
                </div>
              ))}
              {diff.added.map((l, i) => (
                <div key={`a${i}`} className="text-emerald-600 dark:text-emerald-400 whitespace-pre-wrap">
                  + {l}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AI Suggestions Column */}
        {proposals.length > 0 && (
          <aside className="lg:col-span-2 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                <span>AI Advisory Suggestions</span>
              </h3>
              <span className="text-[11px] text-slate-500">
                {proposals.filter((_, i) => states[i] === 'accepted').length}/{proposals.length} applied
              </span>
            </div>

            <div className="space-y-3 max-h-[32rem] overflow-y-auto pr-1">
              {proposals.map((p, idx) => {
                const st = states[idx];
                const canApply = findable(p.before);
                const isAccepted = st === 'accepted';
                const isRejected = st === 'rejected';

                return (
                  <div
                    key={idx}
                    className={`rounded-xl border p-3 text-xs space-y-2 transition-all ${
                      st === 'pending'
                        ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm'
                        : isAccepted
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 opacity-60'
                    }`}
                  >
                    <div className="text-slate-500 line-through whitespace-pre-wrap text-[11px]">
                      {p.before}
                    </div>

                    {editingIdx === idx ? (
                      <textarea
                        value={edited[idx]}
                        onChange={(e) =>
                          setEdited((ed) => ed.map((v, i) => (i === idx ? e.target.value : v)))
                        }
                        className="w-full h-20 p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 text-xs focus:outline-none"
                      />
                    ) : (
                      <div className="text-slate-900 dark:text-slate-100 whitespace-pre-wrap font-medium">
                        {edited[idx]}
                      </div>
                    )}

                    <div className="text-[11px] text-slate-500 italic">Why: {p.reason}</div>

                    {st === 'pending' ? (
                      <>
                        {!canApply && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400">
                            Original snippet not found in source — edit manually in the editor.
                          </div>
                        )}
                        <div className="flex gap-2 pt-1">
                          <button
                            onClick={() => accept(idx)}
                            disabled={!canApply}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-40 shadow-sm transition-colors text-xs"
                          >
                            <Check className="w-3 h-3" />
                            <span>Accept</span>
                          </button>
                          <button
                            onClick={() => setEditingIdx(editingIdx === idx ? null : idx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-xs hover:bg-slate-50"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => reject(idx)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium text-xs hover:bg-slate-50"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-1.5 font-semibold text-xs pt-1">
                        {isAccepted ? (
                          <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Applied to source
                          </span>
                        ) : (
                          <span className="text-slate-500 flex items-center gap-1">
                            <X className="w-3.5 h-3.5" /> Rejected
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500 leading-tight">
              Review every suggestion carefully. Only accept claims that accurately reflect your verified background.
            </p>
          </aside>
        )}
      </div>

      {/* User Confirmation Modal for Approved Evidence Claims */}
      {showEvidenceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-5 h-5 text-emerald-500" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Confirm Evidence Claims Insertion
                </h3>
              </div>
              <button
                onClick={() => setShowEvidenceModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                &times;
              </button>
            </div>

            <p className="text-xs text-slate-500">
              The following verified claims from your Evidence Library will be appended to your resume. Review the source and proposed LaTeX before confirming:
            </p>

            <div className="space-y-3">
              {pendingApprovedItems.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">{item.title}</span>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold uppercase">{item.category}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 text-[11px]">{item.description}</p>
                  <p className="text-[10px] text-slate-400 italic">Source: {item.source}</p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => setShowEvidenceModal(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={handleInsertApprovedEvidence}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-colors flex items-center space-x-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm &amp; Insert into Resume</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
