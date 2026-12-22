import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  MessageSquare,
  Trash2,
  Calculator,
  Phone,
  Mail,
  Clock,
  X,
  Car,
  HeartPulse,
  Shield,
  FileText,
  FileSpreadsheet,
  BookOpen,
  MapPin,
} from 'lucide-react';
import config from '../../config';
import { getTranslations } from '../../i18n/translations';

const TOPIC_ICONS = {
  motor: Car,
  health: HeartPulse,
  life: Shield,
  claims: FileText,
};

function formatRelativeTime(iso, t) {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return t.sidebar.justNow;
  if (mins < 60) return `${mins} ${t.sidebar.minsAgo}`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} ${t.sidebar.hrsAgo}`;
  const days = Math.floor(hrs / 24);
  return `${days} ${t.sidebar.daysAgo}`;
}

const Sidebar = ({
  open,
  onClose,
  conversations,
  activeConvId,
  onNewConversation,
  onSelectConversation,
  onDeleteConversation,
  onNavigate,
  currentView,
  onSelectTopic,
  language,
  enabledPages,
  supportInfo,
}) => {
  const [query, setQuery] = useState('');
  const t = getTranslations(language);
  const supportPhone = supportInfo?.phone || config.support.phone;
  const supportEmail = supportInfo?.email || config.support.email;
  const supportHours = supportInfo?.hours || t.sidebar.hours;

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      if (c.title?.toLowerCase().includes(q)) return true;
      return c.messages?.some((m) => m.content?.toLowerCase().includes(q));
    });
  }, [conversations, query]);

  const handleTopicClick = (prompt) => {
    onNavigate?.('chat');
    onSelectTopic?.(prompt);
    onClose?.();
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] dark:bg-slate-950/70 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Workspace navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col border-r border-slate-200 bg-white transition-transform duration-200 ease-out dark:border-slate-800 dark:bg-slate-900 lg:static lg:z-auto ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        {/* Brand lockup */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-awash-900 shadow-soft dark:bg-awash-700">
              <img src="/favicon.png" alt="smart Insurance" className="h-7 w-7 object-contain" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                smart INSURANCE
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {t.brandSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Primary actions & workspace views */}
        <div className="space-y-2 border-b border-slate-200/80 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              onNavigate?.('chat');
              onNewConversation?.();
              onClose?.();
            }}
            className="flex w-full items-center justify-between rounded-lg bg-awash-800 px-3 py-2 text-xs font-medium text-white shadow-soft transition hover:bg-awash-900 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <span className="flex items-center gap-2 whitespace-nowrap">
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t.sidebar.newConversation}
            </span>
            <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-white/90">
              ⌘K
            </kbd>
          </button>

          <div className="grid grid-cols-1 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
            {(!enabledPages || enabledPages.chat !== false) && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('chat');
                  onClose?.();
                }}
                className={`flex items-center justify-start gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                  currentView === 'chat'
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                {t.sidebar.assistant}
              </button>
            )}
            {(!enabledPages || enabledPages.quote !== false) && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('quote');
                  onClose?.();
                }}
                className={`flex items-center justify-start gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                  currentView === 'quote'
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                {t.sidebar.quoteTool}
              </button>
            )}
            {(!enabledPages || enabledPages.documents !== false) && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('documents');
                  onClose?.();
                }}
                className={`flex items-center justify-start gap-2 rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition ${
                  currentView === 'documents'
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                {t.sidebar.analyzeDocs}
              </button>
            )}
            {(!enabledPages || enabledPages.guide !== false) && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('guide');
                  onClose?.();
                }}
                className={`flex items-center justify-start gap-2 rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition ${
                  currentView === 'guide'
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                {t.sidebar.termsGuide}
              </button>
            )}
            {(!enabledPages || enabledPages.branches !== false) && (
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('branches');
                  onClose?.();
                }}
                className={`flex items-center justify-start gap-2 rounded-md px-2.5 py-2 text-xs font-medium whitespace-nowrap transition ${
                  currentView === 'branches'
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {t.sidebar.branches}
              </button>
            )}
          </div>
        </div>

        {/* Conversation search + history */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="px-3 pt-3 pb-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.sidebar.searchPlaceholder}
                aria-label={t.sidebar.searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-awash-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-awash-500 dark:focus:bg-slate-800 dark:focus:ring-awash-900/50"
              />
            </div>
          </div>

          <div className="chat-scroll flex-1 overflow-y-auto px-3 pb-3">
            <p className="mb-1.5 px-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {t.sidebar.recentSessions}
            </p>
            {filteredConversations.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
                {conversations.length === 0
                  ? t.sidebar.emptySessions
                  : t.sidebar.noMatchingSessions}
              </p>
            ) : (
              <ul className="space-y-1">
                {filteredConversations.map((conv) => {
                  const isActive = conv.id === activeConvId && currentView === 'chat';
                  const msgCount = conv.messageCount ?? conv.messages?.length ?? 0;
                  return (
                    <li key={conv.id} className="group relative flex items-center">
                      <button
                        type="button"
                        onClick={() => {
                          onNavigate?.('chat');
                          onSelectConversation?.(conv.id);
                          onClose?.();
                        }}
                        className={`flex w-full flex-col rounded-lg px-2.5 py-2 pr-8 text-left transition ${
                          isActive
                            ? 'bg-awash-50 text-awash-900 dark:bg-awash-900/40 dark:text-awash-200'
                            : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate text-xs font-medium">
                          {conv.title}
                        </span>
                        <span className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                          {msgCount} {t.sidebar.msgs} · {formatRelativeTime(conv.updatedAt, t)}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteConversation?.(conv.id);
                        }}
                        aria-label={`${t.sidebar.deleteConversation}: ${conv.title}`}
                        className="absolute right-1.5 rounded p-1 text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Quick topic shortcuts */}
            <div className="mt-4 border-t border-slate-200/80 pt-3 dark:border-slate-800">
              <p className="mb-1.5 px-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {t.sidebar.directory}
              </p>
              <ul className="space-y-0.5">
                {t.sidebar.topics.map(({ id, label, prompt }) => {
                  const Icon = TOPIC_ICONS[id] || Shield;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => handleTopicClick(prompt)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-awash-800 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-awash-300"
                      >
                        <Icon
                          className="h-3.5 w-3.5 shrink-0 text-awash-600 dark:text-awash-400"
                          aria-hidden="true"
                        />
                        <span className="truncate">{label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>

        {/* Support details footer */}
        <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 px-4 py-3 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
          <p className="font-medium text-slate-700 dark:text-slate-200">{t.sidebar.supportTitle}</p>
          <div className="mt-1.5 space-y-1">
            <a
              href={`tel:${supportPhone.replace(/[^+\d]/g, '')}`}
              className="flex items-center gap-1.5 font-mono tabular-nums text-awash-800 hover:underline dark:text-awash-300"
            >
              <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
              {supportPhone}
            </a>
            <a
              href={`mailto:${supportEmail}`}
              className="flex items-center gap-1.5 truncate hover:text-awash-800 dark:hover:text-awash-300"
            >
              <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
              {supportEmail}
            </a>
            <p className="flex items-center gap-1.5 text-slate-400 dark:text-slate-500">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {supportHours}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
