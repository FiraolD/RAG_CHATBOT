import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  RefreshCw,
  Edit3,
  Trash2,
  X,
  Save,
  Play,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const EMPTY_FORM = {
  id: null,
  department: 'Motor Underwriting',
  category: 'Coverage & Policy',
  keywords: '',
  owner: 'Knowledge Desk',
  status: 'published',
  questionEn: '',
  answerEn: '',
  questionAm: '',
  answerAm: '',
  questionOm: '',
  answerOm: '',
};

const AdminKnowledgeSection = () => {
  const [entries, setEntries] = useState([]);
  const [ragStats, setRagStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [reindexing, setReindexing] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Live RAG Retrieval Tester
  const [testQuery, setTestQuery] = useState('');
  const [testLang, setTestLang] = useState('en');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const loadKnowledge = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminAPI.listKnowledge({
        search: search.trim() || undefined,
        department: deptFilter,
        status: statusFilter,
      });
      setEntries(res.entries || []);
      setRagStats(res.rag || null);
    } catch (err) {
      setFeedback({ type: 'error', text: err?.detail || 'Failed to load knowledge base.' });
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter, statusFilter]);

  useEffect(() => {
    void loadKnowledge();
  }, [loadKnowledge]);

  const departments = useMemo(() => {
    const set = new Set(entries.map((e) => e.department).filter(Boolean));
    return Array.from(set).sort();
  }, [entries]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEdit = (entry) => {
    setForm({
      id: entry.id,
      department: entry.department || '',
      category: entry.category || '',
      keywords: entry.keywords || '',
      owner: entry.owner || 'Knowledge Desk',
      status: entry.status || 'published',
      questionEn: entry.questionEn || '',
      answerEn: entry.answerEn || '',
      questionAm: entry.questionAm || '',
      answerAm: entry.answerAm || '',
      questionOm: entry.questionOm || '',
      answerOm: entry.answerOm || '',
    });
    setEditorOpen(true);
  };

  const handleSaveEntry = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      if (form.id) {
        const res = await adminAPI.updateKnowledge(form.id, form);
        setRagStats(res.rag || ragStats);
        setFeedback({ type: 'success', text: 'Knowledge entry updated and RAG index refreshed.' });
      } else {
        const res = await adminAPI.createKnowledge(form);
        setRagStats(res.rag || ragStats);
        setFeedback({ type: 'success', text: 'New knowledge entry published to RAG index.' });
      }
      setEditorOpen(false);
      await loadKnowledge();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.detail || 'Failed to save knowledge entry.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (id) => {
    setFeedback({ type: '', text: '' });
    try {
      const res = await adminAPI.deleteKnowledge(id);
      setRagStats(res.rag || ragStats);
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: 'Entry deleted and RAG index refreshed.' });
      await loadKnowledge();
    } catch (err) {
      setFeedback({ type: 'error', text: err?.detail || 'Could not delete knowledge entry.' });
    }
  };

  const handleReindex = async () => {
    setReindexing(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await adminAPI.reindexKnowledge();
      setRagStats(res.rag);
      setFeedback({
        type: 'success',
        text: `RAG index rebuilt (${res.rag?.doc_count ?? 0} published docs, ${res.rag?.embedded_count ?? 0} embeddings).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err?.detail || 'Re-indexing failed.' });
    } finally {
      setReindexing(false);
    }
  };

  const handleRunTestQuery = async (e) => {
    e.preventDefault();
    if (!testQuery.trim()) return;
    setTesting(true);
    try {
      const res = await adminAPI.testKnowledgeQuery({
        query: testQuery.trim(),
        language: testLang,
      });
      setTestResult(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err?.detail || 'Retrieval test failed.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Knowledge Base & RAG Administration
          </h2>
          <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {ragStats
              ? `${ragStats.doc_count} active in index · ${ragStats.embedded_count} vector embeddings · BM25+ ${
                  ragStats.bm25_ready ? 'Ready' : 'Pending'
                }`
              : 'Manage multilingual insurance knowledge entries across English, Amharic, and Afaan Oromoo.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReindex}
            disabled={reindexing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reindexing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{reindexing ? 'Re-indexing...' : 'Re-index RAG'}</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add FAQ Entry</span>
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Live RAG Retrieval Tester */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">Live RAG Retrieval Tester</h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Verify which policy sources and match percentages are retrieved before editing answers.
          </span>
        </div>
        <form onSubmit={handleRunTestQuery} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={testQuery}
            onChange={(e) => setTestQuery(e.target.value)}
            placeholder="Test a customer question in EN, አማርኛ, or Afaan Oromoo..."
            className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <select
            value={testLang}
            onChange={(e) => setTestLang(e.target.value)}
            aria-label="Test retrieval language"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="en">English</option>
            <option value="am">አማርኛ</option>
            <option value="om">Afaan Oromoo</option>
          </select>
          <button
            type="submit"
            disabled={testing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-awash-200 bg-awash-50 px-3.5 py-2 text-xs font-semibold text-awash-800 whitespace-nowrap hover:bg-awash-100 disabled:opacity-50 dark:border-awash-700 dark:bg-awash-900/50 dark:text-awash-200 dark:hover:bg-awash-900/80"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{testing ? 'Testing...' : 'Test Query'}</span>
          </button>
        </form>

        {testResult && (
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <div className="mb-2 flex items-center gap-3 font-mono text-xs text-slate-500 dark:text-slate-400">
              <span>Confidence: <strong className="text-slate-800 dark:text-slate-200">{testResult.confidence}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Mode: <strong className="text-slate-800 dark:text-slate-200">{testResult.mode}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Matches: <strong className="text-slate-800 dark:text-slate-200">{testResult.sources?.length || 0}</strong></span>
            </div>
            {testResult.sources?.length ? (
              <div className="space-y-2">
                {testResult.sources.map((src, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-sans font-semibold text-slate-700 dark:text-slate-200">{src.source}</span>
                      <span className="tabular-nums font-semibold text-awash-700 dark:text-awash-300">
                        {Math.round((src.score || 0) * 100)}% match
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-slate-600 dark:text-slate-300">{src.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">No entries met the retrieval threshold.</p>
            )}
          </div>
        )}
      </section>

      {/* Filter Bar + Knowledge Table */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search questions, answers, keywords, Amharic or Oromo text..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No knowledge entries match your filter</p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3 py-2 text-xs font-semibold text-white dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add First FAQ</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5">Question & Translations</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Department / Category</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Updated</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.map((entry) => {
                  const hasAm = Boolean(entry.questionAm && entry.answerAm);
                  const hasOm = Boolean(entry.questionOm && entry.answerOm);
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="max-w-md px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{entry.questionEn}</p>
                        <p className="mt-0.5 line-clamp-2 text-slate-500 dark:text-slate-400">{entry.answerEn}</p>
                        <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          EN {hasAm ? '· AM' : ''} {hasOm ? '· OM' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{entry.department}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{entry.category}</p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-xs whitespace-nowrap">
                        <span
                          className={
                            entry.status === 'published'
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : entry.status === 'draft'
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }
                        >
                          {entry.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap dark:text-slate-400">
                        {entry.updatedAt?.slice(0, 10)}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        {confirmDeleteId === entry.id ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteEntry(entry.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(entry)}
                              aria-label={`Edit ${entry.questionEn}`}
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-awash-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-awash-300"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(entry.id)}
                              aria-label={`Delete ${entry.questionEn}`}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create / Edit Knowledge Entry Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit Knowledge Entry' : 'Add Knowledge Entry'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px] dark:bg-black/70"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-card dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {form.id ? 'Edit Knowledge Entry' : 'New Multilingual Knowledge Entry'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close editor"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="chat-scroll flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Department</label>
                  <input
                    type="text"
                    required
                    value={form.department}
                    onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Category</label>
                  <input
                    type="text"
                    required
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="published">Published (Live in RAG)</option>
                    <option value="draft">Draft (Hidden)</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Owner</label>
                  <input
                    type="text"
                    value={form.owner}
                    onChange={(e) => setForm((p) => ({ ...p, owner: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Search Keywords (semicolon-separated)</label>
                <input
                  type="text"
                  value={form.keywords}
                  onChange={(e) => setForm((p) => ({ ...p, keywords: e.target.value }))}
                  placeholder="motor; comprehensive; accident; police report"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="font-semibold text-slate-800 dark:text-slate-200">English (Primary)</p>
                <input
                  type="text"
                  required
                  value={form.questionEn}
                  onChange={(e) => setForm((p) => ({ ...p, questionEn: e.target.value }))}
                  placeholder="Question in English"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <textarea
                  rows={3}
                  required
                  value={form.answerEn}
                  onChange={(e) => setForm((p) => ({ ...p, answerEn: e.target.value }))}
                  placeholder="Verified policy answer in English"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="font-semibold text-slate-800 dark:text-slate-200">አማርኛ (Amharic Translation)</p>
                <input
                  type="text"
                  value={form.questionAm}
                  onChange={(e) => setForm((p) => ({ ...p, questionAm: e.target.value }))}
                  placeholder="ጥያቄ በአማርኛ"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <textarea
                  rows={3}
                  value={form.answerAm}
                  onChange={(e) => setForm((p) => ({ ...p, answerAm: e.target.value }))}
                  placeholder="የተረጋገጠ መልስ በአማርኛ"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="font-semibold text-slate-800 dark:text-slate-200">Afaan Oromoo Translation</p>
                <input
                  type="text"
                  value={form.questionOm}
                  onChange={(e) => setForm((p) => ({ ...p, questionOm: e.target.value }))}
                  placeholder="Gaaffii Afaan Oromootiin"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <textarea
                  rows={3}
                  value={form.answerOm}
                  onChange={(e) => setForm((p) => ({ ...p, answerOm: e.target.value }))}
                  placeholder="Deebii mirkanaaʼe Afaan Oromootiin"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-4 py-2 text-xs font-semibold text-white hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? 'Saving...' : 'Save & Publish to RAG'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminKnowledgeSection;
