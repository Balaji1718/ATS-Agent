import React, { useEffect, useState } from 'react';
import {
  History,
  FileDown,
  Trash2,
  Calendar,
  Building,
  CheckCircle2,
  AlertTriangle,
  Search,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { api, type HistoryRecord } from '../lib/api';

interface HistoryPageProps {
  user?: any | null;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({ user }) => {
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const data = await api.getHistory();
      setHistory(data.history || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load analysis history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [user]);

  const handleDelete = async (id: string) => {
    if (!window.confirm(`Delete analysis record '${id}'?`)) return;
    try {
      await api.deleteHistoryRecord(id);
      setHistory((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      alert(`Could not delete record: ${err.message}`);
    }
  };

  const filteredHistory = history.filter((r) => {
    const q = search.toLowerCase();
    return (
      r.jobTitle?.toLowerCase().includes(q) ||
      r.company?.toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center space-x-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
              Analysis History
            </h1>
            {user ? (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                SUPABASE CLOUD SYNCED
              </span>
            ) : (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                LOCAL PERSISTENCE
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {user
              ? 'Stored securely in Supabase PostgreSQL and private cloud storage.'
              : 'Persisted locally in output/web/history.json. Sign in to sync across devices.'}
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search role or company..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-emerald-500" />
          <p className="text-sm text-slate-500">Loading history records...</p>
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      ) : filteredHistory.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <History className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
          <h3 className="font-bold text-slate-700 dark:text-slate-300">No History Records Found</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {search
              ? 'No analysis runs match your search query.'
              : 'Run your first job & resume analysis from the Workspace tab.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredHistory.map((item) => (
            <div
              key={item.id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center space-x-3">
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    {item.jobTitle || 'Target Role'}
                  </h3>
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      item.overallScore >= 70
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                        : item.overallScore >= 50
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                        : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {Math.round(item.overallScore)}/100
                  </span>
                  {item.eligibilityPassed ? (
                    <span className="flex items-center space-x-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Eligible</span>
                    </span>
                  ) : (
                    <span className="flex items-center space-x-1 text-[11px] text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Gated</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {item.company && (
                    <span className="flex items-center space-x-1">
                      <Building className="w-3.5 h-3.5" />
                      <span>{item.company}</span>
                    </span>
                  )}
                  <span className="flex items-center space-x-1">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{new Date(item.timestamp).toLocaleString()}</span>
                  </span>
                  <span>ID: <code className="font-mono text-[11px]">{item.id}</code></span>
                  {item.hasAiReview && (
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      AI Review ({item.aiProvider})
                    </span>
                  )}
                </div>

                {item.selectedProjects && item.selectedProjects.length > 0 && (
                  <div className="text-[11px] text-slate-500 pt-1">
                    Selected projects: <span className="font-medium text-slate-700 dark:text-slate-300">{item.selectedProjects.join(', ')}</span>
                  </div>
                )}
              </div>

              {/* Artifact links and actions */}
              <div className="flex items-center space-x-2 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-slate-800">
                {item.artifacts?.pdf && (
                  <a
                    href={item.artifacts.pdf}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-semibold flex items-center space-x-1"
                    title="Download 1-Page PDF"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>PDF</span>
                  </a>
                )}
                {item.artifacts?.report && (
                  <a
                    href={item.artifacts.report}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 text-xs font-medium flex items-center space-x-1"
                    title="View Markdown Report"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>Report</span>
                  </a>
                )}
                <button
                  onClick={() => handleDelete(item.id)}
                  className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 transition-colors"
                  title="Delete record"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
