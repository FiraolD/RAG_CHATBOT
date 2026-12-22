import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertCircle, History } from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const ACTION_OPTIONS = [
  { value: 'all', label: 'All Actions' },
  { value: 'LOGIN', label: 'LOGIN' },
  { value: 'LOGOUT', label: 'LOGOUT' },
  { value: 'SETUP_ADMIN', label: 'SETUP_ADMIN' },
  { value: 'UPDATE_PAGE_ACCESS', label: 'UPDATE_PAGE_ACCESS' },
  { value: 'CREATE_ADMIN_USER', label: 'CREATE_ADMIN_USER' },
  { value: 'UPDATE_ADMIN_USER', label: 'UPDATE_ADMIN_USER' },
  { value: 'DELETE_ADMIN_USER', label: 'DELETE_ADMIN_USER' },
  { value: 'CREATE_KB_ENTRY', label: 'CREATE_KB_ENTRY' },
  { value: 'UPDATE_KB_ENTRY', label: 'UPDATE_KB_ENTRY' },
  { value: 'DELETE_KB_ENTRY', label: 'DELETE_KB_ENTRY' },
  { value: 'REINDEX_KB', label: 'REINDEX_KB' },
  { value: 'UPDATE_QUOTE_CONFIG', label: 'UPDATE_QUOTE_CONFIG' },
  { value: 'UPDATE_GUIDE_CONTENT', label: 'UPDATE_GUIDE_CONTENT' },
  { value: 'UPDATE_SYSTEM_CONFIG', label: 'UPDATE_SYSTEM_CONFIG' },
  { value: 'DELETE_CONVERSATION', label: 'DELETE_CONVERSATION' },
  { value: 'DELETE_FEEDBACK', label: 'DELETE_FEEDBACK' },
  { value: 'DELETE_DOCUMENT', label: 'DELETE_DOCUMENT' },
];

const AdminAuditSection = () => {
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminAPI.listAuditLogs({
        action: actionFilter !== 'all' ? actionFilter : undefined,
        limit: 120,
      });
      setLogs(res.logs || []);
    } catch (err) {
      setError(err?.detail || 'Failed to load administrative audit logs.');
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Administrative Audit Trail
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Immutable record of sign-ins, access changes, content updates, and system modifications.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by audit action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading && logs.length === 0 ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <History className="h-7 w-7 text-slate-300 dark:text-slate-600" aria-hidden="true" />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              No administrative audit entries found for this filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 whitespace-nowrap">Timestamp</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Administrator</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">Action</th>
                  <th className="px-4 py-2.5">Summary</th>
                  <th className="px-4 py-2.5 whitespace-nowrap">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap dark:text-slate-400">
                      {log.createdAt?.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <p className="font-mono font-medium text-slate-800 dark:text-slate-200">{log.actorEmail}</p>
                      <p className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{log.actorRole}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-awash-800 whitespace-nowrap dark:text-awash-300">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">{log.summary}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap dark:text-slate-500">
                      {log.ipAddress || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminAuditSection;
