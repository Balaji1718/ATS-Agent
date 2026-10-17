import React, { useState } from 'react';
import {
  Cpu,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  ExternalLink,
  Zap,
  RefreshCw,
} from 'lucide-react';
import { api, type ProviderStatusItem, type SystemStatus } from '../lib/api';

interface ProvidersPageProps {
  systemStatus: SystemStatus | null;
  onRefreshStatus: () => void;
}

export const ProvidersPage: React.FC<ProvidersPageProps> = ({
  systemStatus,
  onRefreshStatus,
}) => {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs?: number; error?: string }>
  >({});

  const providers = systemStatus?.ai?.providers || [];

  const handleTest = async (providerId: string) => {
    setTestingId(providerId);
    try {
      const res = await api.testProvider(providerId);
      setTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: res.ok,
          latencyMs: res.latencyMs,
          error: res.error,
        },
      }));
    } catch (err: any) {
      setTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          error: err.message || 'Connection test failed',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            AI Provider Manager
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Status, live connection diagnostics, and fallback configuration for advisory reviews.
          </p>
        </div>

        <button
          onClick={onRefreshStatus}
          className="flex items-center space-x-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Security Contract Banner */}
      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
        <div className="flex items-center space-x-2 font-bold text-sm text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="w-5 h-5" />
          <span>Security & Privacy Architecture</span>
        </div>
        <p className="leading-relaxed">
          Provider keys are stored exclusively in <code className="font-mono text-emerald-950 dark:text-emerald-100 bg-emerald-100/80 dark:bg-emerald-900/60 px-1.5 py-0.5 rounded">web/backend/.env</code> on your local machine. Keys are <strong>never</strong> transmitted to the frontend, browser storage, or client responses. AI calls are optional and strictly qualitative—the deterministic Python ATS engine remains the sole source of truth.
        </p>
      </div>

      {/* Fallback Chain Info */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Active Fallback Order
          </span>
          <div className="flex items-center space-x-2 mt-2">
            {(systemStatus?.ai?.fallbackOrder || ['groq', 'nvidia', 'openrouter', 'cohere', 'sambanova']).map((id, idx) => (
              <React.Fragment key={id}>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold capitalize text-slate-800 dark:text-slate-200">
                  {id}
                </span>
                {idx < 4 && <span className="text-slate-400">&rarr;</span>}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="text-xs text-slate-500 max-w-xs">
          If primary provider fails or encounters rate limits, requests automatically cascade to the next configured provider.
        </div>
      </div>

      {/* Providers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {providers.map((p) => {
          const test = testResults[p.id];
          const isTesting = testingId === p.id;

          return (
            <div
              key={p.id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-700 dark:text-slate-300">
                      <Zap className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div>
                      <h3 className="font-bold text-base text-slate-900 dark:text-white">
                        {p.label}
                      </h3>
                      <a
                        href={p.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center space-x-1"
                      >
                        <span>Official Docs</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      p.configured
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {p.configured ? 'Configured' : 'Missing Key'}
                  </span>
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">API Key Status:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">{p.keyMasked}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Active Model:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">{p.model}</span>
                  </div>
                  {p.models && p.models.length > 0 && (
                    <div className="pt-1">
                      <span className="text-slate-500 block mb-1">Supported Models:</span>
                      <div className="flex flex-wrap gap-1">
                        {p.models.map((m, mIdx) => (
                          <span
                            key={mIdx}
                            className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-600 dark:text-slate-400"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Test Connection Button & Result */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => handleTest(p.id)}
                    disabled={isTesting || !p.configured}
                    className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center space-x-1.5 transition-colors"
                  >
                    {isTesting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Testing Live API...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Test Connection</span>
                      </>
                    )}
                  </button>

                  {test && (
                    <span
                      className={`text-xs font-medium flex items-center space-x-1 ${
                        test.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {test.ok ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Connected ({test.latencyMs}ms)</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Failed</span>
                        </>
                      )}
                    </span>
                  )}
                </div>

                {test?.error && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 leading-snug">
                    {test.error}
                  </p>
                )}
              </div>
            </div>
          );
        })}

        {/* Jina Reader Card */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-700 dark:text-slate-300">
                  <Zap className="w-4 h-4 text-emerald-500" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Jina Reader
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    URL Extraction Service (Not an LLM)
                  </span>
                </div>
              </div>

              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  systemStatus?.extraction?.jinaConfigured
                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                }`}
              >
                {systemStatus?.extraction?.jinaConfigured ? 'Configured' : 'Disabled'}
              </span>
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Service Role:</span>
                <span className="text-slate-700 dark:text-slate-300 font-medium">Job URL Content Fetching</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Endpoint:</span>
                <span className="font-mono text-slate-700 dark:text-slate-300">{systemStatus?.extraction?.jinaEndpoint || 'https://r.jina.ai/'}</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
            Extracts clean markdown from public job postings for the import feature.
          </div>
        </div>
      </div>
    </div>
  );
};
