import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

function formatUptime(seconds) {
  const s = Number(seconds) || 0;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${s % 60}s`;
}

const AdminOverviewSection = ({ data, loading, onRefresh, onSelectSection, permissions = [] }) => {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  const metrics = data?.metrics || {};
  const rag = data?.rag || {};
  const llm = data?.llm || {};
  const pageAccess = data?.pageAccess || {};
  const secretPresence = data?.secretPresence || {};
  const daily = Array.isArray(metrics.dailyMessages) ? metrics.dailyMessages : [];
  const maxDaily = Math.max(1, ...daily.map((d) => Number(d.count) || 0));

  const kpis = [
    {
      label: 'Conversations',
      value: metrics.totalConversations ?? 0,
      sub: 'Persisted sessions',
      target: 'conversations',
      perm: 'conversations',
    },
    {
      label: 'Messages',
      value: metrics.totalMessages ?? 0,
      sub: 'User & AI turns',
      target: 'conversations',
      perm: 'conversations',
    },
    {
      label: 'Published FAQs',
      value: metrics.kbPublished ?? rag.doc_count ?? 0,
      sub: `${metrics.kbDraft ?? 0} draft · ${metrics.kbArchived ?? 0} archived`,
      target: 'knowledge',
      perm: 'content_kb',
    },
    {
      label: 'Document Scans',
      value: metrics.totalDocuments ?? 0,
      sub: 'Policy schedules parsed',
      target: 'documents',
      perm: 'documents',
    },
    {
      label: 'CSAT Average',
      value: metrics.feedbackTotal ? `${metrics.feedbackAvgRating}/5` : '—',
      sub: `${metrics.feedbackPositive ?? 0} positive · ${metrics.feedbackNegative ?? 0} low`,
      target: 'conversations',
      perm: 'conversations',
    },
    {
      label: 'Admin Accounts',
      value: metrics.activeAdmins ?? 1,
      sub: `${metrics.suspendedAdmins ?? 0} suspended`,
      target: 'pages_access',
      perm: 'team_access',
    },
  ];

  const pageShortcuts = [
    {
      id: 'pages_access',
      perm: 'pages_access',
      title: 'Pages & Access Control',
      desc: 'Toggle portal views, languages, maintenance mode, and staff roles.',
    },
    {
      id: 'branches',
      perm: 'branches_config',
      title: 'Branches & Map Pins',
      desc: 'Update relocated offices, branch managers, and exact Google Map pins.',
    },
    {
      id: 'knowledge',
      perm: 'content_kb',
      title: 'Knowledge Base (RAG)',
      desc: 'Edit EN/AM/OM insurance Q&As, test retrieval scores, and re-index.',
    },
    {
      id: 'content',
      perm: 'quotes_config',
      title: 'Products & Terms Guide',
      desc: 'Manage quote calculators, ETB rate multipliers, and glossary entries.',
    },
    {
      id: 'conversations',
      perm: 'conversations',
      title: 'Chat & Feedback Review',
      desc: 'Inspect full chat transcripts, retrieved citations, and user ratings.',
    },
    {
      id: 'documents',
      perm: 'documents',
      title: 'Policy Scan Records',
      desc: 'Review uploaded customer policy schedules and structured extractions.',
    },
    {
      id: 'system',
      perm: 'system_settings',
      title: 'System & AI Configuration',
      desc: 'Tune model provider, TOP_K, rate limits, guardrails, and contact channels.',
    },
  ];

  const healthRows = [
    {
      name: 'RAG Knowledge Index',
      ok: Boolean(rag.bm25_ready),
      detail: `${rag.doc_count ?? 0} docs · ${rag.embedded_count ?? 0} vector embeddings`,
    },
    {
      name: 'AI Generation Provider',
      ok: Boolean(llm.configured),
      detail: llm.configured ? `${llm.primary} (${llm.model})` : 'No API key configured',
    },
    {
      name: 'Cloud SQL PostgreSQL',
      ok: Boolean(data?.system?.databaseConnected),
      detail: data?.system?.databaseConnected ? 'Connected' : 'In-memory fallback active',
    },
    {
      name: 'Customer Portal Availability',
      ok: !pageAccess.maintenanceMode,
      detail: pageAccess.maintenanceMode
        ? 'Maintenance Mode Enabled'
        : `${Object.values(pageAccess.pages || {}).filter(Boolean).length}/4 pages public`,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            System Overview & Operations
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live operational metrics across chatbot sessions, RAG indexing, document scans, and portal access.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => {
          const allowed = permissions.includes(kpi.perm);
          return (
            <button
              key={kpi.label}
              type="button"
              disabled={!allowed}
              onClick={() => allowed && onSelectSection?.(kpi.target)}
              className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-awash-300 disabled:cursor-default disabled:hover:border-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-awash-600 dark:disabled:hover:border-slate-800"
            >
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {kpi.value}
              </p>
              <p className="mt-1 truncate font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                {kpi.sub}
              </p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Infrastructure & Secret Readiness Table */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Core Subsystem Health</h3>
            <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
              Uptime {formatUptime(data?.system?.uptimeSeconds)} · {data?.system?.nodeVersion || 'Node'}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {healthRows.map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{row.name}</p>
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">{row.detail}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                  {row.ok ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-700 dark:text-emerald-400">Nominal</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span className="text-amber-700 dark:text-amber-400">Attention</span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Environment Secret Presence</p>
            <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-slate-600 dark:text-slate-300">
              {Object.entries(secretPresence).map(([key, present]) => (
                <span key={key} className="inline-flex items-center gap-1">
                  <span className={present ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400 dark:text-slate-500'}>
                    {present ? 'SET' : 'UNSET'}
                  </span>
                  <span className="text-slate-400 dark:text-slate-600">·</span>
                  <span>{key}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* 7-Day Message Volume */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">7-Day Message Traffic</h3>
            <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
              {daily.length} active days
            </span>
          </div>
          <div className="flex flex-1 flex-col justify-center p-5">
            {daily.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                No conversation messages logged in the past 7 days yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {daily.map((d) => {
                  const pct = Math.max(6, Math.round(((Number(d.count) || 0) / maxDaily) * 100));
                  return (
                    <div key={d.day} className="flex items-center gap-3 text-xs">
                      <span className="w-24 shrink-0 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {d.day}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-sm bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-sm bg-awash-700 dark:bg-awash-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-10 shrink-0 text-right font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {d.count}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* High-Access Administration Directory */}
      <section className="border-t border-slate-200 pt-5 dark:border-slate-800">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Administration Modules</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Direct access across content, pages, and system controls</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pageShortcuts.map((item) => {
            const allowed = permissions.includes(item.perm);
            return (
              <button
                key={item.id}
                type="button"
                disabled={!allowed}
                onClick={() => allowed && onSelectSection?.(item.id)}
                className="group flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-awash-300 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-awash-600"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 group-hover:text-awash-800 dark:text-slate-100 dark:group-hover:text-awash-300">
                    {item.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <ArrowRight
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-awash-700 dark:text-slate-500 dark:group-hover:text-awash-300"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default AdminOverviewSection;
