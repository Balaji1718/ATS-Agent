import React, { useState, useEffect, useRef } from 'react';
import {
  UserCheck,
  FileCode,
  FolderGit2,
  ListFilter,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  Trash2,
  Download,
  Star,
  UploadCloud,
  Loader2,
  Lock,
} from 'lucide-react';
import { api, type ResumeProfile, type ResumeItem } from '../lib/api';
import { EvidenceLibrary } from '../components/EvidenceLibrary';

interface ProfilePageProps {
  profile: ResumeProfile | null;
  user?: any | null;
  onOpenAuth?: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ profile, user, onOpenAuth }) => {
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [loadingResumes, setLoadingResumes] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchResumes = async () => {
    if (!user) return;
    setLoadingResumes(true);
    try {
      const data = await api.listResumes();
      setResumes(data.resumes || []);
    } catch (err: any) {
      console.warn('Could not load resumes:', err.message);
    } finally {
      setLoadingResumes(false);
    }
  };

  useEffect(() => {
    fetchResumes();
  }, [user]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setActionError(null);

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const resultStr = reader.result as string;
          const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
          await api.uploadResume({
            filename: file.name,
            contentBase64: base64,
            isMaster: false,
          });
          await fetchResumes();
        } catch (err: any) {
          setActionError(err.message || 'Failed to upload resume.');
        } finally {
          setUploading(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
      reader.onerror = () => {
        setActionError('Failed reading resume file.');
        setUploading(false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setActionError(err.message || 'Failed to upload resume.');
      setUploading(false);
    }
  };

  const handleSetMaster = async (id: string) => {
    setActionError(null);
    try {
      await api.setMasterResume(id);
      await fetchResumes();
    } catch (err: any) {
      setActionError(err.message || 'Failed to set master resume.');
    }
  };

  const handleDownload = async (id: string) => {
    setActionError(null);
    try {
      const res = await api.getResumeDownload(id);
      if (res.downloadUrl) {
        window.open(res.downloadUrl, '_blank');
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to generate download URL.');
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!window.confirm(`Delete resume '${title}'? This cannot be undone.`)) return;
    setActionError(null);
    try {
      await api.deleteResume(id);
      setResumes((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      setActionError(err.message || 'Failed to delete resume.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
          Candidate Profile & Evidence Base
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Source of truth for all skills, project records, and deterministic scoring.
        </p>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400">
            <FileCode className="w-5 h-5" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Master Resume
            </span>
          </div>
          <p className="font-bold text-slate-900 dark:text-white text-sm truncate" title={profile?.masterResume || ''}>
            {profile?.masterResume ? profile.masterResume.split('\\').pop() : 'master_resume.tex'}
          </p>
          <div className="flex items-center space-x-1.5 text-xs text-emerald-600 dark:text-emerald-400 pt-1">
            <CheckCircle2 className="w-4 h-4" />
            <span>Template Verified & Ready</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400">
            <FolderGit2 className="w-5 h-5" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Evidence Projects
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {profile ? (
              profile.evidenceProjects?.length ?? 0
            ) : (
              <span className="text-sm font-normal text-slate-400 flex items-center gap-1.5 pt-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading…</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">Documented project histories in YAML</p>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center space-x-2 text-emerald-600 dark:text-emerald-400">
            <ListFilter className="w-5 h-5" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Skill Taxonomy
            </span>
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {profile ? (
              profile.skillsCount ?? 0
            ) : (
              <span className="text-sm font-normal text-slate-400 flex items-center gap-1.5 pt-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading…</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">Canonical tech & concept aliases</p>
        </div>
      </div>

      {/* Cloud Resumes Section */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-2">
            <FileCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              My Resumes & Documents
            </h2>
          </div>

          {user && (
            <div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept=".tex,.pdf,.docx,.txt"
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UploadCloud className="w-4 h-4" />
                )}
                <span>{uploading ? 'Uploading...' : 'Upload New Resume'}</span>
              </button>
            </div>
          )}
        </div>

        {actionError && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {!user ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
            <Lock className="w-8 h-8 mx-auto text-slate-400" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Sign in to manage custom resumes
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Your uploaded resumes and generated artifacts are stored securely in Supabase private storage with per-user isolation.
            </p>
            {onOpenAuth && (
              <button
                onClick={onOpenAuth}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors"
              >
                Sign In or Register
              </button>
            )}
          </div>
        ) : loadingResumes ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-500 mb-2" />
            Loading your resumes...
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {resumes.map((r) => (
              <div
                key={r.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center space-x-3 truncate">
                  <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[10px] font-bold uppercase shrink-0">
                    {r.source_format || 'tex'}
                  </div>
                  <div className="truncate">
                    <div className="flex items-center space-x-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {r.title}
                      </span>
                      {r.is_master && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                          MASTER
                        </span>
                      )}
                      {r.is_system && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          DEFAULT TEMPLATE
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {r.original_filename} &bull; {new Date(r.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  {!r.is_master && !r.is_system && (
                    <button
                      onClick={() => handleSetMaster(r.id)}
                      className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
                      title="Set as master resume"
                    >
                      <Star className="w-3.5 h-3.5 text-amber-500" />
                      <span>Set Master</span>
                    </button>
                  )}
                  {r.storage_key && (
                    <button
                      onClick={() => handleDownload(r.id)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      title="Download original file"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                  {!r.is_system && (
                    <button
                      onClick={() => handleDelete(r.id, r.title)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      title="Delete resume"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* User-Specific Evidence Library */}
      <EvidenceLibrary user={user} onOpenAuth={onOpenAuth} />

      {/* Documented Evidence Base Projects */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center space-x-2">
          <FolderGit2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Verified Evidence Projects
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          The engine validates resume skill claims against these real projects in <code className="font-mono text-xs">data/projects/evidence_base.yaml</code>.
        </p>

        <div className="pt-2">
          {!profile ? (
            <div className="flex items-center space-x-2 py-4 text-slate-400 text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              <span>Loading verified project evidence from database...</span>
            </div>
          ) : (profile.evidenceProjects || []).length === 0 ? (
            <p className="text-xs text-slate-400 italic py-2">
              No evidence base projects are currently indexed.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {profile.evidenceProjects.map((alias, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex items-center space-x-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs uppercase">
                    {alias.slice(0, 2)}
                  </div>
                  <div className="truncate">
                    <p className="font-bold text-sm text-slate-900 dark:text-white capitalize">
                      {alias.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 truncate">
                      alias: {alias}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Document Structure & Sections */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center space-x-2">
          <FileCode className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Resume Section Structure
          </h2>
        </div>
        <p className="text-xs text-slate-500">
          The 9 standard sections preserved through LaTeX tailoring without re-arranging.
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          {(profile?.sections || [
            'Education',
            'Technical Skills',
            'Experience',
            'Projects',
            'Certifications',
            'Leadership',
            'Honors',
          ]).map((sec, idx) => (
            <span
              key={idx}
              className="px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              {sec}
            </span>
          ))}
        </div>
      </div>

      {/* Skills by Category */}
      {profile?.skillsByCategory && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center space-x-2">
            <ListFilter className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Skills Catalog by Category
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {Object.entries(profile.skillsByCategory).map(([cat, list]) => (
              <div
                key={cat}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 space-y-2"
              >
                <h3 className="font-bold text-sm text-slate-900 dark:text-white capitalize">
                  {cat.replace('_', ' ')} ({list.length})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((skill, sIdx) => (
                    <span
                      key={sIdx}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
