import React, { useState, useEffect, useRef } from 'react';
import {
  FolderGit2,
  Plus,
  UploadCloud,
  Loader2,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  Tag,
  Sparkles,
  Check,
  X,
  FileText,
  Award,
  Briefcase,
  Layers,
  Search,
} from 'lucide-react';
import {
  api,
  type EvidenceItem,
  type RecommendedEvidence,
} from '../lib/api';

interface EvidenceLibraryProps {
  user?: any | null;
  onOpenAuth?: () => void;
  currentJdText?: string;
}

export const EvidenceLibrary: React.FC<EvidenceLibraryProps> = ({
  user,
  onOpenAuth,
  currentJdText,
}) => {
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    title: string;
    category: EvidenceItem['category'];
    description: string;
    skills: string;
    metrics: string;
    sourceFilename?: string;
  }>({
    title: '',
    category: 'project',
    description: '',
    skills: '',
    metrics: '',
  });

  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [saveLoading, setSaveLoading] = useState(false);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Recommendations state
  const [recommendations, setRecommendations] = useState<RecommendedEvidence[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [approvedIds, setApprovedIds] = useState<Set<string>>(new Set());

  const fetchItems = async () => {
    setLoading(true);
    try {
      const res = await api.listEvidence();
      setItems(res.items || []);
    } catch (err: any) {
      console.warn('Could not fetch evidence items:', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchItems();
  }, [user]);

  // Load recommendations if JD text is provided
  useEffect(() => {
    if (currentJdText && currentJdText.trim().length >= 10) {
      (async () => {
        setLoadingRecs(true);
        try {
          const res = await api.recommendEvidence(currentJdText);
          setRecommendations(res.recommendations || []);
        } catch (err) {
          console.warn('Could not fetch evidence recommendations:', err);
        } finally {
          setLoadingRecs(false);
        }
      })();
    }
  }, [currentJdText, items]);

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingDoc(true);
    setModalError(null);

    try {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const resultStr = reader.result as string;
          const base64 = resultStr.includes(',') ? resultStr.split(',')[1] : resultStr;
          const res = await api.extractEvidenceDoc({
            filename: file.name,
            contentBase64: base64,
          });

          if (res.ok && res.extracted) {
            setFormData((prev) => ({
              ...prev,
              title: res.extracted.title || prev.title,
              category: res.extracted.category || prev.category,
              description: res.extracted.text || prev.description,
              skills: (res.extracted.skills || []).join(', ') || prev.skills,
              metrics: (res.extracted.metrics || []).join(', ') || prev.metrics,
              sourceFilename: file.name,
            }));
          }
        } catch (err: any) {
          setModalError(err.message || 'Failed to extract text from document.');
        } finally {
          setUploadingDoc(false);
          if (docInputRef.current) docInputRef.current.value = '';
        }
      };
      reader.onerror = () => {
        setModalError('Failed reading local file.');
        setUploadingDoc(false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      setModalError(err.message || 'Error uploading document.');
      setUploadingDoc(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.description.trim()) {
      setModalError('Title and description are required.');
      return;
    }

    setSaveLoading(true);
    setModalError(null);

    const skillsArray = formData.skills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const metricsArray = formData.metrics
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);

    try {
      if (editingId) {
        await api.updateEvidence(editingId, {
          title: formData.title.trim(),
          category: formData.category,
          description: formData.description.trim(),
          skills: skillsArray,
          metrics: metricsArray,
          sourceFilename: formData.sourceFilename,
        });
      } else {
        await api.createEvidence({
          title: formData.title.trim(),
          category: formData.category,
          description: formData.description.trim(),
          skills: skillsArray,
          metrics: metricsArray,
          sourceFilename: formData.sourceFilename,
        });
      }
      await fetchItems();
      setIsModalOpen(false);
      setEditingId(null);
      setFormData({
        title: '',
        category: 'project',
        description: '',
        skills: '',
        metrics: '',
      });
    } catch (err: any) {
      setModalError(err.message || 'Failed to save evidence item.');
    } finally {
      setSaveLoading(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!window.confirm(`Delete evidence item "${title}"? This cannot be undone.`)) return;
    try {
      await api.deleteEvidence(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err: any) {
      alert(err.message || 'Failed to delete evidence item.');
    }
  };

  const openEdit = (item: EvidenceItem) => {
    setEditingId(item.id);
    setFormData({
      title: item.title,
      category: item.category,
      description: item.description,
      skills: (item.skills || []).join(', '),
      metrics: (item.metrics || []).join(', '),
      sourceFilename: item.sourceFilename,
    });
    setModalError(null);
    setIsModalOpen(true);
  };

  const toggleApproval = (evidenceId: string) => {
    setApprovedIds((prev) => {
      const next = new Set(prev);
      if (next.has(evidenceId)) {
        next.delete(evidenceId);
      } else {
        next.add(evidenceId);
      }
      return next;
    });
  };

  const filteredItems = items.filter((item) => {
    const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      !query ||
      item.title.toLowerCase().includes(query) ||
      item.description.toLowerCase().includes(query) ||
      (item.skills || []).some((s) => s.toLowerCase().includes(query));
    return matchesCategory && matchesSearch;
  });

  return (
    <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center space-x-2">
            <FolderGit2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Evidence Library
            </h2>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {items.length} {items.length === 1 ? 'Item' : 'Items'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Store verified project descriptions, technical skills, internships, certifications, and accomplishments.
          </p>
        </div>

        <button
          onClick={() => {
            if (!user && onOpenAuth) {
              onOpenAuth();
            } else {
              setEditingId(null);
              setFormData({
                title: '',
                category: 'project',
                description: '',
                skills: '',
                metrics: '',
              });
              setModalError(null);
              setIsModalOpen(true);
            }
          }}
          className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-colors self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add Evidence Item</span>
        </button>
      </div>

      {/* Recommended Evidence for Current Job (if available) */}
      {recommendations.length > 0 && (
        <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <span>Recommended Evidence for Current Target Job</span>
            </div>
            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
              User approval required before adding claims
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recommendations.slice(0, 4).map((rec) => {
              const isApproved = approvedIds.has(rec.evidence.id);
              return (
                <div
                  key={rec.evidence.id}
                  className={`p-3 rounded-lg border text-xs space-y-1.5 bg-white dark:bg-slate-900 transition-all ${
                    isApproved
                      ? 'border-emerald-500 ring-1 ring-emerald-500'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white truncate">
                      {rec.evidence.title}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400">
                      {rec.relevanceScore}% Match
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                    {rec.rationale}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] text-slate-400 italic truncate max-w-[180px]">
                      Source: {rec.source}
                    </span>
                    <button
                      onClick={() => toggleApproval(rec.evidence.id)}
                      className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                        isApproved
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                      }`}
                    >
                      {isApproved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      <span>{isApproved ? 'Approved' : 'Approve Claim'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {approvedIds.size > 0 && (
            <div className="mt-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center space-x-2 text-xs text-emerald-900 dark:text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>{approvedIds.size} approved {approvedIds.size === 1 ? 'claim' : 'claims'}</strong> ready to transfer into your resume editor.
                </span>
              </div>
              <button
                onClick={() => {
                  const approvedItems = recommendations
                    .filter((r) => approvedIds.has(r.evidence.id))
                    .map((r) => ({
                      id: r.evidence.id,
                      title: r.evidence.title,
                      category: r.evidence.category,
                      source: r.source,
                      description: r.evidence.description,
                      metrics: r.evidence.metrics || [],
                      skills: r.evidence.skills || [],
                      proposedLatex: `\\resumeItem{\\textbf{${r.evidence.title}}: ${r.evidence.description}}`,
                    }));
                  try {
                    sessionStorage.setItem(
                      'ats:pendingApprovedEvidence',
                      JSON.stringify(approvedItems)
                    );
                    alert(
                      `${approvedItems.length} approved evidence claims transferred! Open the Resume Editor on your Results page to review and insert them.`
                    );
                  } catch {
                    // ignore quota errors
                  }
                }}
                className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm transition-colors flex items-center justify-center space-x-1.5 shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Transfer to Resume Editor</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          {['all', 'project', 'skill', 'experience', 'certification', 'accomplishment'].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors ${
                selectedCategory === cat
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search verified claims..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Items List */}
      {loading ? (
        <div className="py-12 text-center text-slate-500 text-xs">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-500 mb-2" />
          <span>Loading evidence library...</span>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl space-y-2">
          <FolderGit2 className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
            No evidence items found
          </p>
          <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
            Upload project docs (.pdf, .docx, .md) or paste descriptions above to build your private verified proof library.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 space-y-2 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                    {item.title}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {item.category}
                  </span>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-3 mt-1.5 whitespace-pre-wrap">
                  {item.description}
                </p>

                {item.skills && item.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-2">
                    {item.skills.map((skill, sIdx) => (
                      <span
                        key={sIdx}
                        className="px-2 py-0.5 rounded text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-medium"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate max-w-[200px]">
                  {item.sourceFilename ? `Source: ${item.sourceFilename}` : 'Direct entry'}
                </span>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => openEdit(item)}
                    className="p-1 hover:text-emerald-600 transition-colors"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(item.id, item.title)}
                    className="p-1 hover:text-rose-600 transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                {editingId ? 'Edit Evidence Item' : 'Add Verified Evidence Item'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                &times;
              </button>
            </div>

            {/* Document Extraction Upload Strip */}
            {!editingId && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center text-center space-y-2">
                <input
                  type="file"
                  ref={docInputRef}
                  onChange={handleDocumentUpload}
                  accept=".pdf,.docx,.md,.txt,.tex"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  disabled={uploadingDoc}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50 transition-colors"
                >
                  {uploadingDoc ? (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                  ) : (
                    <UploadCloud className="w-4 h-4 text-emerald-500" />
                  )}
                  <span>{uploadingDoc ? 'Extracting text…' : 'Import from Document (.pdf, .docx, .md)'}</span>
                </button>
                <p className="text-[10px] text-slate-400">
                  Auto-fills the fields below from your project report or certification document.
                </p>
              </div>
            )}

            {modalError && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Title / Project Name *
                </label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="e.g. HealthGuardian AI or AWS Certified Developer"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Category *
                </label>
                <select
                  value={formData.category}
                  onChange={(e) =>
                    setFormData({ ...formData, category: e.target.value as EvidenceItem['category'] })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white capitalize"
                >
                  <option value="project">Project</option>
                  <option value="skill">Skill</option>
                  <option value="experience">Experience / Internship</option>
                  <option value="certification">Certification</option>
                  <option value="accomplishment">Accomplishment / Hackathon</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Verified Details &amp; Metrics *
                </label>
                <textarea
                  required
                  rows={6}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Detailed explanation with quantifiable outcomes, architecture, deliverables, and role played..."
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Associated Technical Skills (comma separated)
                </label>
                <input
                  type="text"
                  value={formData.skills}
                  onChange={(e) => setFormData({ ...formData, skills: e.target.value })}
                  placeholder="React, TypeScript, Express, PostgreSQL"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Key Metrics / Impact (comma separated)
                </label>
                <input
                  type="text"
                  value={formData.metrics}
                  onChange={(e) => setFormData({ ...formData, metrics: e.target.value })}
                  placeholder="35% faster, 1000+ users, 99.9% uptime"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="pt-3 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveLoading}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center space-x-1.5 shadow-sm disabled:opacity-50"
                >
                  {saveLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingId ? 'Update Item' : 'Save to Library'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
