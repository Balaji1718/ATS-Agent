import React from 'react';
import {
  Activity,
  CheckCircle2,
  AlertCircle,
  Terminal,
  FileCode,
  ShieldAlert,
  HardDrive,
  Scale,
} from 'lucide-react';
import type { SystemStatus } from '../lib/api';

interface DiagnosticsPageProps {
  systemStatus: SystemStatus | null;
}

export const DiagnosticsPage: React.FC<DiagnosticsPageProps> = ({ systemStatus }) => {
  const engine = systemStatus?.engine;
  const isHealthy = engine && !engine.error && engine.masterResumeExists && engine.pdflatexFound;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
          System Health & Engine Diagnostics
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Direct verification of local toolchain, LaTeX engine, and deterministic rules.
        </p>
      </div>

      {/* Health Status Banner */}
      <div
        className={`p-5 rounded-2xl border flex items-center space-x-4 shadow-sm ${
          isHealthy
            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
        }`}
      >
        <div
          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
            isHealthy ? 'bg-emerald-100 text-emerald-600' : 'bg-amber-100 text-amber-600'
          }`}
        >
          {isHealthy ? <CheckCircle2 className="w-7 h-7" /> : <AlertCircle className="w-7 h-7" />}
        </div>
        <div>
          <h2 className="text-base font-bold">
            {isHealthy ? 'All Systems Operational' : 'Toolchain Diagnostics Warning'}
          </h2>
          <p className="text-xs mt-0.5 opacity-90">
            {isHealthy
              ? 'Python ATS Engine, Master Resume Template, and MiKTeX pdflatex are verified and operational on Windows.'
              : 'One or more required toolchain components need attention.'}
          </p>
        </div>
      </div>

      {/* Diagnostics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Python Environment */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold text-sm">
            <Terminal className="w-4 h-4 text-emerald-500" />
            <span>Python ATS Engine</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Python Version:</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">{engine?.python || '3.12'}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Bridge Interface:</span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400">scripts/ats_bridge.py</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Workspace Root:</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[220px]" title={engine?.projectRoot || ''}>
                {engine?.projectRoot || 'D:\\ats-resume-agent'}
              </span>
            </div>
          </div>
        </div>

        {/* MiKTeX pdflatex */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold text-sm">
            <FileCode className="w-4 h-4 text-emerald-500" />
            <span>LaTeX PDF Compiler</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">MiKTeX pdflatex:</span>
              <span className={`font-semibold ${engine?.pdflatexFound ? 'text-emerald-600' : 'text-amber-600'}`}>
                {engine?.pdflatexFound ? 'Installed & Found' : 'Not Found'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Compiler Executable:</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 truncate max-w-[220px]" title={engine?.pdflatex || ''}>
                {engine?.pdflatex ? engine.pdflatex.split('\\').pop() : 'pdflatex.EXE'}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">One-Page Target:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">Strict Single Page (A4)</span>
            </div>
          </div>
        </div>

        {/* Scoring Weights */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold text-sm">
            <Scale className="w-4 h-4 text-emerald-500" />
            <span>Scoring Configuration</span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Total Weight Sum:</span>
              <span className="font-mono text-emerald-600 font-bold">{engine?.weightsSum || 100.0}%</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Scoring Dimensions:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{engine?.dimensions || 9} dimensions</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-slate-500">Taxonomy Aliases:</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">{engine?.skillTaxonomyEntries || 158} entries</span>
            </div>
          </div>
        </div>

        {/* Hard Gates Thresholds */}
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-bold text-sm">
            <ShieldAlert className="w-4 h-4 text-emerald-500" />
            <span>Configured Hard Eligibility Gates</span>
          </div>
          <div className="space-y-2 text-xs">
            {Object.entries(engine?.gates || {
              required_skills_floor: 55,
              missing_required_cap: 58,
              ineligible_cap: 40,
              parse_failure_cap: 50,
            }).map(([k, v]) => (
              <div key={k} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-mono text-slate-500">{k}:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
