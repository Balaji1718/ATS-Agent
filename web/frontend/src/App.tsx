import React, { useEffect, useState } from 'react';
import { Navbar, type TabId } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { WorkspacePage } from './pages/WorkspacePage';
import { ResultsPage } from './pages/ResultsPage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProvidersPage } from './pages/ProvidersPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { api, type AnalysisResponse, type ResumeProfile, type SystemStatus } from './lib/api';
import { supabase, isSupabaseConfigured } from './lib/supabase';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('workspace');
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [resumeProfile, setResumeProfile] = useState<ResumeProfile | null>(null);
  const [currentResult, setCurrentResult] = useState<AnalysisResponse | null>(null);
  const [user, setUser] = useState<any | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const loadStatus = async () => {
    try {
      const [status, profile] = await Promise.all([
        api.getStatus(),
        api.getResumeProfile(),
      ]);
      setSystemStatus(status);
      setResumeProfile(profile);
    } catch (err: any) {
      console.error('Failed to load system status or profile', err);
    }
  };

  useEffect(() => {
    loadStatus();

    if (isSupabaseConfigured && supabase) {
      supabase.auth.getSession().then(({ data }) => {
        setUser(data.session?.user || null);
      });

      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user || null);
      });

      return () => {
        authListener.subscription.unsubscribe();
      };
    }
  }, []);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
      setUser(null);
    }
  };

  const handleAnalysisComplete = (res: AnalysisResponse) => {
    setCurrentResult(res);
    setActiveTab('results');
  };

  const handleReset = () => {
    setActiveTab('workspace');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        systemStatus={systemStatus}
        hasResults={Boolean(currentResult)}
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <main className="flex-1 pb-16">
        {activeTab === 'workspace' && (
          <WorkspacePage
            systemStatus={systemStatus}
            resumeProfile={resumeProfile}
            user={user}
            onOpenAuth={() => setAuthModalOpen(true)}
            onAnalysisComplete={handleAnalysisComplete}
          />
        )}

        {activeTab === 'results' && currentResult && (
          <ResultsPage result={currentResult} onReset={handleReset} user={user} />
        )}

        {activeTab === 'history' && <HistoryPage user={user} />}

        {activeTab === 'profile' && <ProfilePage profile={resumeProfile} user={user} onOpenAuth={() => setAuthModalOpen(true)} />}

        {activeTab === 'providers' && (
          <ProvidersPage systemStatus={systemStatus} onRefreshStatus={loadStatus} />
        )}

        {activeTab === 'diagnostics' && <DiagnosticsPage systemStatus={systemStatus} />}
      </main>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={() => {
          loadStatus();
        }}
      />

      <footer className="border-t border-slate-200 dark:border-slate-800 py-6 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
        <p>
          ATS Resume Agent &bull; Local-First Architecture &bull; Python Engine is the Source of Truth
        </p>
      </footer>
    </div>
  );
};
export default App;
