import React from 'react';
import {
  FileText,
  BarChart3,
  History,
  UserCheck,
  Cpu,
  Activity,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  LogIn,
  LogOut,
  User,
} from 'lucide-react';
import type { SystemStatus } from '../lib/api';

export type TabId = 'workspace' | 'results' | 'history' | 'profile' | 'providers' | 'diagnostics';

interface NavbarProps {
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  systemStatus: SystemStatus | null;
  hasResults: boolean;
  isDarkMode: boolean;
  setIsDarkMode: (val: boolean) => void;
  user?: any | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  systemStatus,
  hasResults,
  isDarkMode,
  setIsDarkMode,
  user,
  onOpenAuth,
  onSignOut,
}) => {
  const engineOk = systemStatus?.engine && !systemStatus.engine.error;
  const pdfOk = systemStatus?.engine?.pdflatexFound;
  const activeAiCount = systemStatus?.ai?.providers?.filter((p) => p.configured).length ?? 0;

  const navItems = [
    { id: 'workspace' as TabId, label: 'Workspace', icon: FileText },
    { id: 'results' as TabId, label: 'Results', icon: BarChart3, disabled: !hasResults },
    { id: 'history' as TabId, label: 'History', icon: History },
    { id: 'profile' as TabId, label: 'Evidence & Profile', icon: UserCheck },
    { id: 'providers' as TabId, label: 'AI Providers', icon: Cpu },
    { id: 'diagnostics' as TabId, label: 'Diagnostics', icon: Activity },
  ];

  return (
    <header className="sticky top-0 z-50 glass-panel border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & title */}
          <div className="flex items-center space-x-3 cursor-pointer" onClick={() => setActiveTab('workspace')}>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-md shadow-emerald-500/20">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-lg tracking-tight text-slate-900 dark:text-white">
                  ATS Resume Agent
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  Local-First
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block">
                Deterministic Scoring &bull; One-Page LaTeX &bull; Optional AI Review
              </p>
            </div>
          </div>

          {/* Navigation links */}
          <nav className="hidden md:flex items-center space-x-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => !item.disabled && setActiveTab(item.id)}
                  disabled={item.disabled}
                  className={`flex items-center space-x-2 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                      : item.disabled
                      ? 'opacity-40 cursor-not-allowed text-slate-400 dark:text-slate-600'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* System status pill & Theme toggle */}
          <div className="flex items-center space-x-3">
            <div className="hidden lg:flex items-center space-x-2 text-xs px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <span className="flex items-center space-x-1" title={engineOk ? 'Python Engine Ready' : 'Engine Unavailable'}>
                {engineOk ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                )}
                <span className="text-slate-600 dark:text-slate-300 font-medium">Python 3.12</span>
              </span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="flex items-center space-x-1" title={pdfOk ? 'MiKTeX pdflatex Ready' : 'pdflatex not found'}>
                <span className={`w-2 h-2 rounded-full ${pdfOk ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span className="text-slate-600 dark:text-slate-300 font-medium">LaTeX</span>
              </span>
              <span className="text-slate-300 dark:text-slate-600">&bull;</span>
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                {activeAiCount} AI {activeAiCount === 1 ? 'Key' : 'Keys'}
              </span>
            </div>

            {/* Dark mode toggle */}
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {isDarkMode ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Auth Controls */}
            {user ? (
              <div className="flex items-center space-x-2 pl-2 border-l border-slate-200 dark:border-slate-800">
                <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs">
                  <User className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300 max-w-[120px] truncate" title={user.email}>
                    {user.user_metadata?.display_name || user.email?.split('@')[0]}
                  </span>
                </div>
                <button
                  onClick={onSignOut}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  title="Sign Out"
                  aria-label="Sign Out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={onOpenAuth}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile nav */}
        <div className="md:hidden flex overflow-x-auto py-2 space-x-1 border-t border-slate-200 dark:border-slate-800">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => !item.disabled && setActiveTab(item.id)}
                disabled={item.disabled}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-emerald-600 text-white'
                    : item.disabled
                    ? 'opacity-40 cursor-not-allowed text-slate-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
