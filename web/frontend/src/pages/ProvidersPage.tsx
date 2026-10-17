import React, { useState, useEffect } from 'react';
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
  Key,
  Save,
  Globe,
  Sliders,
  Check,
  ArrowUpDown,
  Lock,
  AlertCircle,
} from 'lucide-react';
import {
  api,
  type ProviderConfigData,
  type ProviderStatusItem,
  type SystemStatus,
} from '../lib/api';

interface ProvidersPageProps {
  systemStatus: SystemStatus | null;
  onRefreshStatus: () => void;
  user?: any | null;
  onOpenAuth?: () => void;
}

export const ProvidersPage: React.FC<ProvidersPageProps> = ({
  systemStatus,
  onRefreshStatus,
  user,
  onOpenAuth,
}) => {
  const [configData, setConfigData] = useState<ProviderConfigData | null>(null);
  const [loading, setLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Form states for provider overrides
  const [preferredProvider, setPreferredProvider] = useState<string>('groq');
  const [fallbackOrder, setFallbackOrder] = useState<string[]>(['groq', 'nvidia', 'openrouter', 'cohere', 'sambanova']);
  const [providerSettings, setProviderSettings] = useState<
    Record<string, { enabled: boolean; model: string; customKey: string }>
  >({});

  // Web Reader form state
  const [webReader, setWebReader] = useState<{
    enabled: boolean;
    provider: 'jina' | 'readability';
    customKey: string;
    endpoint: string;
  }>({
    enabled: true,
    provider: 'jina',
    customKey: '',
    endpoint: 'https://r.jina.ai/',
  });

  // Test states
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs?: number; model?: string; error?: string }>
  >({});
  const [testingWebReader, setTestingWebReader] = useState(false);
  const [webReaderTestResult, setWebReaderTestResult] = useState<{
    ok: boolean;
    latencyMs?: number;
    message?: string;
    error?: string;
  } | null>(null);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const data = await api.getProvidersConfig();
      setConfigData(data);
      setPreferredProvider(data.preferredProvider || 'groq');
      setFallbackOrder(data.fallbackOrder || ['groq', 'nvidia', 'openrouter', 'cohere', 'sambanova']);

      const initialSettings: Record<string, { enabled: boolean; model: string; customKey: string }> = {};
      data.providers.forEach((p) => {
        initialSettings[p.id] = {
          enabled: p.enabled ?? p.configured,
          model: p.model,
          customKey: '', // Keys are never fetched back to browser for security
        };
      });
      setProviderSettings(initialSettings);

      if (data.webReader) {
        setWebReader({
          enabled: data.webReader.enabled ?? true,
          provider: data.webReader.provider || 'jina',
          customKey: '',
          endpoint: data.webReader.endpoint || 'https://r.jina.ai/',
        });
      }
    } catch (err: any) {
      console.warn('Could not load provider config:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, [user]);

  const handleTest = async (providerId: string) => {
    setTestingId(providerId);
    const customKey = providerSettings[providerId]?.customKey || undefined;
    const model = providerSettings[providerId]?.model || undefined;

    try {
      const res = await api.testProvider(providerId, customKey, model);
      setTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: res.ok,
          latencyMs: res.latencyMs,
          model: res.model,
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

  const handleTestWebReader = async () => {
    setTestingWebReader(true);
    setWebReaderTestResult(null);
    try {
      const res = await api.testWebReader();
      setWebReaderTestResult(res);
    } catch (err: any) {
      setWebReaderTestResult({
        ok: false,
        error: err.message || 'Web reader test failed',
      });
    } finally {
      setTestingWebReader(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!user && onOpenAuth) {
      onOpenAuth();
      return;
    }

    setSaveLoading(true);
    setSaveError(null);
    setSaveSuccess(null);

    const payloadProviders: Record<string, any> = {};
    Object.entries(providerSettings).forEach(([id, cfg]) => {
      payloadProviders[id] = {
        enabled: cfg.enabled,
        model: cfg.model,
        apiKey: cfg.customKey.trim() || undefined,
      };
    });

    const payload = {
      preferredProvider,
      fallbackOrder,
      providers: payloadProviders,
      webReader: {
        enabled: webReader.enabled,
        provider: webReader.provider,
        endpoint: webReader.endpoint.trim() || undefined,
        apiKey: webReader.customKey.trim() || undefined,
      },
    };

    try {
      const res = await api.saveProviderSettings(payload);
      setSaveSuccess(res.message || 'Settings saved and encrypted server-side.');
      await loadConfig();
      onRefreshStatus();
    } catch (err: any) {
      setSaveError(err.message || 'Failed saving provider configuration.');
    } finally {
      setSaveLoading(false);
    }
  };

  const providers = configData?.providers || [];

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      {/* Title & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            AI Provider Configuration
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            User-managed LLM credentials, model selection, live connectivity tests, and web-reader settings.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => {
              loadConfig();
              onRefreshStatus();
            }}
            className="flex items-center space-x-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shadow-sm"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Status</span>
          </button>

          <button
            onClick={handleSaveSettings}
            disabled={saveLoading}
            className="flex items-center space-x-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all shadow-sm disabled:opacity-50"
          >
            {saveLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {saveSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Security Contract Banner */}
      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
        <div className="flex items-center space-x-2 font-bold text-sm text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="w-5 h-5" />
          <span>Security &amp; Encryption Guarantee</span>
        </div>
        <p className="leading-relaxed">
          Custom credentials supplied here are encrypted on the server with AES-256-GCM authenticated encryption. API keys are <strong>never</strong> included in client bundles, browser storage, or unmasked responses. If all providers fail or are disabled, the deterministic Python ATS engine remains 100% operational.
        </p>
      </div>

      {/* Preferred Provider & Fallback Order */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              Preferred Provider &amp; Fallback Sequence
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select your primary advisory engine. If it encounters rate limits, requests automatically cascade to the next enabled provider.
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Primary:
            </label>
            <select
              value={preferredProvider}
              onChange={(e) => setPreferredProvider(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white uppercase"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {fallbackOrder.map((id, idx) => (
            <React.Fragment key={id}>
              <span className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 uppercase flex items-center space-x-1">
                <span>{id}</span>
              </span>
              {idx < fallbackOrder.length - 1 && <span className="text-slate-400 font-bold">&rarr;</span>}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Separate Web-Reader Provider Card */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Web-Reader Provider (Job Import &amp; Research)
              </h2>
              <p className="text-xs text-slate-500">
                SSRF-protected engine used for importing online job postings and researching employer profiles.
              </p>
            </div>
          </div>

          <label className="flex items-center space-x-2 cursor-pointer self-start sm:self-auto">
            <input
              type="checkbox"
              checked={webReader.enabled}
              onChange={(e) => setWebReader({ ...webReader, enabled: e.target.checked })}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
            />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {webReader.enabled ? 'Enabled' : 'Disabled'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Engine Provider
            </label>
            <select
              value={webReader.provider}
              onChange={(e) => setWebReader({ ...webReader, provider: e.target.value as any })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
            >
              <option value="jina">Jina Reader (r.jina.ai)</option>
              <option value="readability">Mozilla Readability (DOM)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Custom Jina API Key (Optional)
            </label>
            <input
              type="password"
              value={webReader.customKey}
              onChange={(e) => setWebReader({ ...webReader, customKey: e.target.value })}
              placeholder={configData?.webReader.keyMasked || 'Enter key for higher rate limits'}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Jina Endpoint
            </label>
            <input
              type="text"
              value={webReader.endpoint}
              onChange={(e) => setWebReader({ ...webReader, endpoint: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-[11px]"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <div>
            {webReaderTestResult && (
              <span
                className={`text-xs flex items-center space-x-1 font-semibold ${
                  webReaderTestResult.ok
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {webReaderTestResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                <span>
                  {webReaderTestResult.ok
                    ? `Verified (${webReaderTestResult.latencyMs}ms)`
                    : webReaderTestResult.error}
                </span>
              </span>
            )}
          </div>

          <button
            onClick={handleTestWebReader}
            disabled={testingWebReader}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 transition-colors"
          >
            {testingWebReader && <Loader2 className="w-3 h-3 animate-spin text-emerald-500" />}
            <span>{testingWebReader ? 'Testing...' : 'Test Web Reader'}</span>
          </button>
        </div>
      </div>

      {/* 5 LLM Providers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {providers.map((p) => {
          const test = testResults[p.id];
          const isTesting = testingId === p.id;
          const currentSettings = providerSettings[p.id] || {
            enabled: p.enabled ?? p.configured,
            model: p.model,
            customKey: '',
          };

          return (
            <div
              key={p.id}
              className={`p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-4 shadow-sm ${
                currentSettings.enabled
                  ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                  : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200/60 dark:border-slate-800/60 opacity-75'
              }`}
            >
              <div>
                {/* Header */}
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center font-bold text-emerald-600 dark:text-emerald-400">
                      <Zap className="w-4 h-4" />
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

                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentSettings.enabled}
                      onChange={(e) =>
                        setProviderSettings({
                          ...providerSettings,
                          [p.id]: { ...currentSettings, enabled: e.target.checked },
                        })
                      }
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {currentSettings.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </label>
                </div>

                {/* Settings Fields */}
                <div className="space-y-3 pt-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Model Selection
                    </label>
                    <select
                      value={currentSettings.model}
                      onChange={(e) =>
                        setProviderSettings({
                          ...providerSettings,
                          [p.id]: { ...currentSettings, model: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-[11px]"
                    >
                      {p.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      API Key
                    </label>
                    <input
                      type="password"
                      value={currentSettings.customKey}
                      onChange={(e) =>
                        setProviderSettings({
                          ...providerSettings,
                          [p.id]: { ...currentSettings, customKey: e.target.value },
                        })
                      }
                      placeholder={p.keyMasked || 'Enter custom API key'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      {p.userConfigured
                        ? 'Using user-supplied key (encrypted server-side).'
                        : p.configured
                        ? 'Using system key from server environment.'
                        : 'No key configured. Supply your key to enable.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Live Test & Diagnostics */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  {test ? (
                    <div
                      className={`text-xs flex items-center space-x-1.5 font-semibold ${
                        test.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {test.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                      <span className="truncate max-w-[180px]">
                        {test.ok ? `Connected (${test.latencyMs}ms)` : test.error}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">Untested</span>
                  )}
                </div>

                <button
                  onClick={() => handleTest(p.id)}
                  disabled={isTesting}
                  className="flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 transition-colors shadow-sm disabled:opacity-50"
                >
                  {isTesting && <Loader2 className="w-3 h-3 animate-spin text-emerald-500" />}
                  <span>{isTesting ? 'Testing…' : 'Test Connection'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
