import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Search,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

const AdminDocumentsSection = () => {
  const [documents, setDocuments] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminAPI.listDocuments({
        search: search.trim() || undefined,
      });
      const list = res.documents || [];
      setDocuments(list);
      setSelectedId((prev) => {
        if (prev && list.some((d) => d.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err?.detail || 'Failed to load scanned policy document records.',
      });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleDelete = async (id) => {
    setStatusMsg({ type: '', text: '' });
    try {
      await adminAPI.deleteDocument(id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
      setConfirmDeleteId(null);
      if (selectedId === id) {
        setSelectedId(null);
      }
      setStatusMsg({ type: 'success', text: 'Analyzed document record removed.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to delete document record.' });
    }
  };

  const selectedDoc = documents.find((d) => d.id === selectedId) || null;
  const overview = selectedDoc?.structuredData?.policyOverview || null;
  const schedule = Array.isArray(selectedDoc?.structuredData?.coverageSchedule)
    ? selectedDoc.structuredData.coverageSchedule
    : [];
  const exclusions = Array.isArray(selectedDoc?.structuredData?.exclusionsAndConditions)
    ? selectedDoc.structuredData.exclusionsAndConditions
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Scanned Policy Documents Oversight
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Audit uploaded policy schedules, inspect extracted coverage breakdowns, and remove stale records.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDocuments}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Scans</span>
        </button>
      </div>

      {statusMsg.text && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            statusMsg.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
          }`}
        >
          {statusMsg.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search scanned file names or policy summaries..."
          aria-label="Search scanned policy documents"
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Document Records List */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Analyzed Files ({documents.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">Most recent first</span>
          </div>

          {loading && documents.length === 0 ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : documents.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-slate-400 dark:text-slate-500">
              No scanned policy documents match the current filter.
            </div>
          ) : (
            <ul className="max-h-[600px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {documents.map((doc) => {
                const active = doc.id === selectedId;
                return (
                  <li
                    key={doc.id}
                    className={`transition ${
                      active
                        ? 'bg-awash-50/70 dark:bg-awash-900/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(doc.id)}
                      className="w-full px-4 py-3 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                          <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {doc.fileName}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatBytes(doc.fileSize)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        {doc.summary || 'Structured policy extraction stored.'}
                      </p>
                      <p className="mt-1.5 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                        #{doc.id} · {doc.createdAt?.slice(0, 16).replace('T', ' ')}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Policy Schedule Breakdown Inspector */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          {!selectedDoc ? (
            <div className="flex h-full min-h-[340px] flex-col items-center justify-center px-6 py-12 text-center">
              <FileSpreadsheet className="h-8 w-8 text-slate-300 dark:text-slate-600" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                Select a scanned policy document
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Choose a document on the left to inspect its extracted policy schedule, limits, and exclusions.
              </p>
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {selectedDoc.fileName}
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedDoc.mimeType} · {formatBytes(selectedDoc.fileSize)} ·{' '}
                    {selectedDoc.createdAt?.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>

                {confirmDeleteId === selectedDoc.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDelete(selectedDoc.id)}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(selectedDoc.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 whitespace-nowrap shrink-0 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete Record</span>
                  </button>
                )}
              </div>

              <div className="max-h-[560px] space-y-5 overflow-y-auto p-5 text-xs">
                <div>
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Executive Summary</p>
                  <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">{selectedDoc.summary}</p>
                </div>

                {overview && (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700 dark:text-slate-200">Policy Overview Fields</p>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-2 border-y border-slate-100 py-3 sm:grid-cols-2 dark:border-slate-800">
                      {Object.entries(overview).map(([k, val]) => (
                        <div key={k} className="flex items-baseline justify-between gap-3">
                          <span className="capitalize text-slate-500 dark:text-slate-400">
                            {k.replace(/([A-Z])/g, ' $1')}
                          </span>
                          <span className="text-right font-mono font-medium text-slate-900 dark:text-slate-100">
                            {val || '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {schedule.length > 0 && (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700 dark:text-slate-200">
                      Coverage Schedule ({schedule.length})
                    </p>
                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Item</th>
                            <th className="px-3 py-2">Sum Insured / Limit</th>
                            <th className="px-3 py-2">Excess</th>
                            <th className="px-3 py-2">Premium</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {schedule.map((row, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">{row.item}</td>
                              <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">
                                {row.limitOrSumInsured || '—'}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                                {row.excessOrSubLimit || '—'}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-300">
                                {row.premiumContribution || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {exclusions.length > 0 && (
                  <div>
                    <p className="mb-2 font-semibold text-slate-700 dark:text-slate-200">
                      Exclusions & Conditions ({exclusions.length})
                    </p>
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {exclusions.map((item, idx) => (
                        <div key={idx} className="px-3.5 py-2.5">
                          <div className="flex items-center gap-2">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{item.title}</span>
                            <span className="font-mono text-[10px] uppercase text-slate-400 dark:text-slate-500">
                              · {item.severity}
                            </span>
                          </div>
                          <p className="mt-1 pl-5 leading-relaxed text-slate-600 dark:text-slate-300">{item.detail}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default AdminDocumentsSection;
