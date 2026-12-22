import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  ExternalLink,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  UserCheck,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { chatAPI } from '../../services/api';
import { getTranslations } from '../../i18n/translations';

const CATEGORY_TABS = [
  { id: 'all', key: 'filterAll' },
  { id: 'addisababa', key: 'filterAddis' },
  { id: 'regional', key: 'filterRegional' },
  { id: 'contact', key: 'filterContact' },
];

const BranchLocationsPage = ({ onBack, onAskBranch, language = 'en' }) => {
  const t = getTranslations(language);
  const bt = t.branchesPage;

  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await chatAPI.branches.list();
      setDirectory(data);
    } catch (err) {
      setError(err?.detail || bt.loadError);
    } finally {
      setLoading(false);
    }
  }, [bt.loadError]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const counts = directory?.counts || {
    all: 0,
    addisababa: 0,
    regional: 0,
    contact: 0,
  };

  const filteredBranches = useMemo(() => {
    const list = directory?.branches || [];
    const q = search.trim().toLowerCase();
    return list.filter((branch) => {
      if (category !== 'all' && branch.category !== category) return false;
      if (!q) return true;
      const haystack = [
        branch.name,
        branch.location,
        branch.manager,
        ...(branch.phones || []),
        ...(branch.emails || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [directory, category, search]);

  const headOffice = directory?.headOffice;
  const sourceUrl = directory?.sourceUrl || 'https://awashinsurance.com/contact-us/';

  const formatCategoryLabel = (cat) => {
    if (cat === 'addisababa') return bt.categoryAddis;
    if (cat === 'regional') return bt.categoryRegional;
    if (cat === 'contact') return bt.categoryContact;
    return cat;
  };

  const buildBranchPrompt = (branch) => {
    if (language === 'am') {
      return `ስለ ${branch.name} (${branch.location}) እና የቅርንጫፉ ሥራ አስኪያጅ (${branch.manager}) የስራ ሰዓትና አገልግሎት ዝርዝር ይንገሩኝ።`;
    }
    if (language === 'om') {
      return `Waaʼee ${branch.name} (${branch.location}) fi qunnamtii Hoogganticha Damee (${branch.manager}) balʼinaan naaf ibsi.`;
    }
    return `Tell me about services and directions for ${branch.name} (${branch.location}), managed by ${branch.manager}.`;
  };

  return (
    <div className="chat-scroll h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {/* Top Workspace Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-soft transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                aria-label={t.header.backToChat}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-xl">
                {bt.title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{bt.subtitle}</p>
            </div>
          </div>

          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 shadow-soft transition hover:border-awash-300 hover:text-awash-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:text-awash-300"
          >
            <span>{bt.officialSource}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>

        {/* Head Office Summary Strip */}
        {headOffice && (
          <section
            aria-label={bt.headOfficeLabel}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-awash-900 text-white dark:bg-awash-700">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {bt.headOfficeLabel} · {counts.all} {bt.locationsLabel}
                  </p>
                  <h2 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100 sm:text-base">
                    {headOffice.name}
                  </h2>
                  <p className="mt-0.5 flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                    <span>{headOffice.address}</span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3 text-xs lg:border-t-0 lg:pt-0 dark:border-slate-800">
                {(headOffice.phones || []).map((phone) => (
                  <a
                    key={phone}
                    href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                    className="inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums text-awash-800 hover:underline whitespace-nowrap dark:text-awash-300"
                  >
                    <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{phone}</span>
                  </a>
                ))}
                {(headOffice.emails || []).map((email) => (
                  <a
                    key={email}
                    href={`mailto:${email}`}
                    className="inline-flex items-center gap-1.5 font-mono text-slate-700 hover:text-awash-800 hover:underline whitespace-nowrap dark:text-slate-300 dark:hover:text-awash-300"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                    <span>{email}</span>
                  </a>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Search & Region Filter Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label={bt.filterRegionAria}
            className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-200/70 p-1 dark:bg-slate-900 dark:border dark:border-slate-800"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              const count = counts[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition ${
                    active
                      ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{bt[tab.key]}</span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={bt.searchPlaceholder}
              aria-label={bt.searchPlaceholder}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-awash-500 dark:focus:ring-awash-900/40"
            />
          </div>
        </div>

        {/* Loading / Error / Results States */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-52 animate-pulse rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-white px-6 py-10 text-center dark:border-red-900/60 dark:bg-slate-900">
            <AlertCircle className="h-7 w-7 text-red-600 dark:text-red-400" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{error}</p>
            <button
              type="button"
              onClick={loadDirectory}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bt.retry}</span>
            </button>
          </div>
        ) : filteredBranches.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900">
            <MapPin className="h-7 w-7 text-slate-300 dark:text-slate-600" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{bt.emptyTitle}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{bt.emptyHint}</p>
            <button
              type="button"
              onClick={() => {
                setCategory('all');
                setSearch('');
              }}
              className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {bt.resetFilters}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredBranches.map((branch) => (
              <article
                key={branch.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition hover:border-awash-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-awash-600"
              >
                <div className="space-y-3">
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                      {formatCategoryLabel(branch.category)}
                    </p>
                    <h2 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {branch.name}
                    </h2>
                  </div>

                  {/* Physical Location */}
                  <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <MapPin
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400"
                      aria-hidden="true"
                    />
                    <span className="leading-relaxed">
                      {branch.location || headOffice?.address}
                    </span>
                  </div>

                  {/* Branch Manager */}
                  <div className="flex items-start gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    <UserCheck
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">{bt.managerLabel}</span>
                      <p className="truncate font-semibold text-slate-800 dark:text-slate-200">
                        {branch.manager || bt.branchDeskFallback}
                      </p>
                    </div>
                  </div>

                  {/* Direct Phones & Email */}
                  {(branch.phones?.length > 0 || branch.emails?.length > 0) && (
                    <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                      {branch.phones?.length > 0 && (
                        <div className="flex items-start gap-2">
                          <Phone
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400"
                            aria-hidden="true"
                          />
                          <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono tabular-nums">
                            {branch.phones.map((phone) => (
                              <a
                                key={phone}
                                href={`tel:${phone.replace(/[^+\d]/g, '')}`}
                                className="font-medium text-awash-800 hover:underline whitespace-nowrap dark:text-awash-300"
                              >
                                {phone}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {branch.emails?.length > 0 && (
                        <div className="flex items-start gap-2">
                          <Mail
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-0.5">
                            {branch.emails.map((email) => (
                              <a
                                key={email}
                                href={`mailto:${email}`}
                                className="block truncate font-mono text-slate-600 hover:text-awash-800 hover:underline dark:text-slate-300 dark:hover:text-awash-300"
                              >
                                {email}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {onAskBranch && (
                  <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onAskBranch(buildBranchPrompt(branch))}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:border-awash-300 hover:bg-awash-50 hover:text-awash-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{bt.askAssistant}</span>
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default BranchLocationsPage;
