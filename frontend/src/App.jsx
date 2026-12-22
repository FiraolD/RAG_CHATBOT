import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Shield,
  ArrowDown,
  Calculator,
  FileSpreadsheet,
  BookOpen,
  Phone,
  AlertTriangle,
  Megaphone,
  MapPin,
} from 'lucide-react';
import { useChat } from './hooks/useChat';
import { useTheme } from './hooks/useTheme';
import { chatAPI } from './services/api';
import { getTranslations } from './i18n/translations';
import Header from './components/ui/Header';
import Sidebar from './components/ui/Sidebar';
import Footer from './components/ui/Footer';
import ChatMessage from './components/chat/ChatMessage';
import Composer from './components/chat/Composer';
import QuickReplies from './components/chat/QuickReplies';
import QuickActionPills from './components/chat/QuickActionPills';
import TypingIndicator from './components/chat/TypingIndicator';
import ErrorBanner from './components/chat/ErrorBanner';
import QuotePage from './components/quote/QuotePage';
import DocumentAnalyzerPage from './components/documents/DocumentAnalyzerPage';
import InsuranceGuidePage from './components/guide/InsuranceGuidePage';
import BranchLocationsPage from './components/branches/BranchLocationsPage';
import AdminPortal from './components/admin/AdminPortal';

const LANGUAGE_KEY = 'awash_ui_language';

function isAdminPath() {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  return p === '/admin' || p.startsWith('/admin/');
}

function getInitialLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'am' || saved === 'om' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

/** Enterprise welcome canvas tailored for Ethiopian first-time and returning insurance customers. */
const WelcomeState = ({
  onSuggestion,
  onOpenQuote,
  onOpenDocuments,
  onOpenGuide,
  onOpenBranches,
  language,
  enabledPages,
  supportPhone,
}) => {
  const t = getTranslations(language);
  const emergencyPhone = supportPhone || '+251-11-6185000';

  return (
    <div className="flex flex-1 animate-fade-in flex-col items-center justify-center gap-6 px-1 py-6">
      {/* Direct 24/7 Accident & Claims Hotline Strip */}
      <div className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200/80 bg-red-50/70 px-3.5 py-2 text-left text-xs dark:border-red-900/60 dark:bg-red-950/40">
        <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
          <Phone className="h-3.5 w-3.5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-red-900 dark:text-red-300">{t.welcome.emergencyTitle}</strong>{' '}
            <span className="text-slate-700 dark:text-slate-300">{t.welcome.emergencyDesc}</span>
          </span>
        </div>
        <a
          href={`tel:${emergencyPhone.replace(/[^+\d]/g, '')}`}
          className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-red-800 underline decoration-red-300 underline-offset-2 transition hover:text-red-950 dark:text-red-300 dark:decoration-red-700 dark:hover:text-red-200"
        >
          {emergencyPhone}
        </a>
      </div>

      {/* Hero Greeting & Primary Tools */}
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-awash-900 shadow-card dark:bg-awash-700">
          <Shield className="h-6 w-6 text-white" aria-hidden="true" />
        </div>
        <div className="max-w-xl">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            {t.welcome.title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t.welcome.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {(!enabledPages || enabledPages.quote !== false) && (
            <button
              type="button"
              onClick={onOpenQuote}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-awash-200 bg-white px-3.5 py-2 text-xs font-semibold text-awash-800 shadow-soft transition hover:border-awash-300 hover:bg-awash-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-awash-800 dark:bg-slate-900 dark:text-awash-300 dark:hover:border-awash-700 dark:hover:bg-slate-800"
            >
              <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.welcome.calculateQuote}</span>
            </button>
          )}
          {(!enabledPages || enabledPages.documents !== false) && (
            <button
              type="button"
              onClick={onOpenDocuments}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-700 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <span>{t.welcome.analyzeDocs}</span>
            </button>
          )}
          {(!enabledPages || enabledPages.guide !== false) && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-700 dark:hover:bg-slate-800"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <span>{t.welcome.openGuide}</span>
            </button>
          )}
          {(!enabledPages || enabledPages.branches !== false) && (
            <button
              type="button"
              onClick={onOpenBranches}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-700 dark:hover:bg-slate-800"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <span>{t.welcome.openBranches}</span>
            </button>
          )}
        </div>
      </div>

      {/* Categorized Quick Topic Prompts */}
      <QuickReplies onSelect={onSuggestion} language={language} />

      {/* Simple 3-step orientation strip bridging first-time digital insurance navigation */}
      <section
        aria-label={t.welcome.howItWorksTitle}
        className="w-full max-w-2xl border-t border-slate-200/80 pt-5 text-left dark:border-slate-800"
      >
        <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          {t.welcome.howItWorksTitle}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {t.welcome.steps.map((step) => (
            <div key={step.num} className="flex items-start gap-2.5">
              <span className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-awash-700 dark:text-awash-400">
                {step.num}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{step.title}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {step.body}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

const STICKY_SCROLL_THRESHOLD = 80;

function App() {
  const [view, setView] = useState(() => (isAdminPath() ? 'admin' : 'chat')); // chat | quote | documents | guide | branches | admin
  const [language, setLanguage] = useState(getInitialLanguage);
  const { theme, setTheme, resolvedDark } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [draftText, setDraftText] = useState('');
  const [publicConfig, setPublicConfig] = useState(null);

  const loadPublicConfig = useCallback(async () => {
    try {
      const cfg = await chatAPI.publicConfig();
      setPublicConfig(cfg);
      const langs = cfg?.pageAccess?.languages;
      if (langs) {
        let saved = null;
        try {
          saved = localStorage.getItem(LANGUAGE_KEY);
        } catch {
          saved = null;
        }
        const preferred = saved && langs[saved] !== false ? saved : cfg.pageAccess.defaultLanguage;
        if (preferred && langs[preferred] !== false) {
          setLanguage(preferred);
        } else {
          const fallback = ['en', 'am', 'om'].find((code) => langs[code] !== false) || 'en';
          setLanguage(fallback);
        }
      }
    } catch {
      // Keep built-in defaults if public config cannot load
    }
  }, []);

  useEffect(() => {
    void loadPublicConfig();
  }, [loadPublicConfig]);

  const navigateView = useCallback(
    (nextView) => {
      setView((prev) => {
        if (prev === 'admin' && nextView !== 'admin') {
          void loadPublicConfig();
        }
        return nextView;
      });
      if (typeof window !== 'undefined') {
        const targetPath = nextView === 'admin' ? '/admin' : '/';
        if (window.location.pathname !== targetPath) {
          window.history.pushState({ view: nextView }, '', targetPath);
        }
      }
    },
    [loadPublicConfig]
  );

  useEffect(() => {
    const onPopState = () => {
      if (isAdminPath()) {
        setView('admin');
      } else {
        setView((prev) => (prev === 'admin' ? 'chat' : prev));
        void loadPublicConfig();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [loadPublicConfig]);

  const handleLanguageChange = useCallback((nextLang) => {
    setLanguage(nextLang);
    try {
      localStorage.setItem(LANGUAGE_KEY, nextLang);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const {
    messages,
    conversations,
    activeConvId,
    isStreaming,
    error,
    rateLimitUntil,
    send,
    regenerateLast,
    stopStreaming,
    newConversation,
    loadConversation,
    deleteConversation,
    dismissError,
    submitFeedback,
  } = useChat(language);

  const scrollRef = useRef(null);
  const bottomRef = useRef(null);
  const atBottomRef = useRef(true);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const lastMessage = messages[messages.length - 1];
  const waitingForFirstToken =
    isStreaming && lastMessage?.role === 'bot' && !lastMessage.content;

  let lastBotId = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'bot') {
      lastBotId = messages[i].id;
      break;
    }
  }

  useEffect(() => {
    if (atBottomRef.current || lastMessage?.role === 'user') {
      bottomRef.current?.scrollIntoView({
        behavior: isStreaming ? 'auto' : 'smooth',
        block: 'end',
      });
    }
  }, [messages, isStreaming, lastMessage?.role]);

  const enabledPages = publicConfig?.pageAccess?.pages;
  const enabledLanguages = publicConfig?.pageAccess?.languages;
  const supportInfo = publicConfig?.support;
  const maintenanceMode = Boolean(publicConfig?.pageAccess?.maintenanceMode);
  const maintenanceMessage = publicConfig?.pageAccess?.maintenanceMessage;
  const announcementBanner = publicConfig?.pageAccess?.announcementBanner?.trim();

  useEffect(() => {
    if (view === 'admin' || !enabledPages) return;
    if (enabledPages[view] === false) {
      const firstOpen = ['chat', 'quote', 'documents', 'guide', 'branches'].find(
        (id) => enabledPages[id] !== false
      );
      if (firstOpen && firstOpen !== view) {
        setView(firstOpen);
      }
    }
  }, [view, enabledPages]);

  // Global Cmd/Ctrl+K shortcut for starting a fresh conversation
  useEffect(() => {
    const onKeyDown = (e) => {
      if (view === 'admin') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        navigateView('chat');
        newConversation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newConversation, navigateView, view]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance < STICKY_SCROLL_THRESHOLD;
    atBottomRef.current = atBottom;
    setShowJumpButton(!atBottom);
  }, []);

  const jumpToLatest = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  const handleDiscussInChat = useCallback(
    (promptText) => {
      setDraftText(promptText);
      navigateView('chat');
    },
    [navigateView]
  );

  const handleAskTerm = useCallback(
    (prompt) => {
      navigateView('chat');
      send(prompt);
    },
    [navigateView, send]
  );

  if (view === 'admin') {
    return <AdminPortal onExitToChat={() => navigateView('chat')} />;
  }

  if (maintenanceMode) {
    const phone = supportInfo?.phone || '+251-11-6185000';
    return (
      <div className="flex min-h-full flex-col items-center justify-center bg-slate-50 px-4 py-12 text-center dark:bg-slate-950">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-card dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            Scheduled Maintenance
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {maintenanceMessage ||
              'The portal is undergoing scheduled maintenance. Please try again shortly.'}
          </p>
          <a
            href={`tel:${phone.replace(/[^+\d]/g, '')}`}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-awash-800 px-4 py-2.5 font-mono text-xs font-semibold text-white transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{phone}</span>
          </a>
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => navigateView('admin')}
              className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-awash-800 hover:underline dark:text-slate-400 dark:hover:text-awash-300"
            >
              Open Admin Console
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full bg-slate-50 dark:bg-slate-950">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        activeConvId={activeConvId}
        onNewConversation={newConversation}
        onSelectConversation={loadConversation}
        onDeleteConversation={deleteConversation}
        onNavigate={navigateView}
        currentView={view}
        onSelectTopic={send}
        language={language}
        enabledPages={enabledPages}
        supportInfo={supportInfo}
      />

      <div className="flex min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950">
        <Header
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onNavigate={navigateView}
          currentView={view}
          language={language}
          onLanguageChange={handleLanguageChange}
          theme={theme}
          resolvedDark={resolvedDark}
          onThemeChange={setTheme}
          enabledPages={enabledPages}
          enabledLanguages={enabledLanguages}
        />

        {announcementBanner && (
          <div className="flex items-center justify-center gap-2 border-b border-awash-200 bg-awash-50 px-4 py-2 text-center text-xs font-medium text-awash-900 dark:border-awash-800/70 dark:bg-awash-950/70 dark:text-awash-200">
            <Megaphone className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-300" aria-hidden="true" />
            <span>{announcementBanner}</span>
          </div>
        )}

        {view === 'quote' ? (
          <div className="min-h-0 flex-1">
            <QuotePage
              onBack={() => navigateView('chat')}
              language={language}
              enabledProducts={publicConfig?.quoteConfig?.enabledProducts}
            />
          </div>
        ) : view === 'documents' ? (
          <div className="min-h-0 flex-1">
            <DocumentAnalyzerPage
              onBack={() => navigateView('chat')}
              onDiscussInChat={handleDiscussInChat}
              language={language}
            />
          </div>
        ) : view === 'guide' ? (
          <div className="min-h-0 flex-1">
            <InsuranceGuidePage
              onBack={() => navigateView('chat')}
              onAskTerm={handleAskTerm}
              language={language}
              guideOverrides={publicConfig?.guideOverrides || []}
            />
          </div>
        ) : view === 'branches' ? (
          <div className="min-h-0 flex-1">
            <BranchLocationsPage
              onBack={() => navigateView('chat')}
              onAskBranch={handleAskTerm}
              language={language}
            />
          </div>
        ) : (
          <>
            <div className="relative min-h-0 flex-1">
              <main
                ref={scrollRef}
                onScroll={handleScroll}
                className="chat-scroll h-full overflow-y-auto"
                aria-live="polite"
              >
                <div className="mx-auto flex min-h-full max-w-3xl flex-col px-4 py-6">
                  {messages.length === 0 ? (
                    <WelcomeState
                      onSuggestion={send}
                      onOpenQuote={() => navigateView('quote')}
                      onOpenDocuments={() => navigateView('documents')}
                      onOpenGuide={() => navigateView('guide')}
                      onOpenBranches={() => navigateView('branches')}
                      language={language}
                      enabledPages={enabledPages}
                      supportPhone={supportInfo?.phone}
                    />
                  ) : (
                    <div className="space-y-5">
                      {messages.map((message) => {
                        if (
                          message.role === 'bot' &&
                          message.streaming &&
                          !message.content
                        ) {
                          return null;
                        }
                        return (
                          <ChatMessage
                            key={message.id}
                            message={message}
                            onFeedback={submitFeedback}
                            onReusePrompt={setDraftText}
                            onRegenerate={regenerateLast}
                            onFollowUp={send}
                            isLatestBot={message.id === lastBotId}
                            isStreaming={isStreaming}
                            language={language}
                          />
                        );
                      })}
                      {waitingForFirstToken && <TypingIndicator />}
                      <div ref={bottomRef} />
                    </div>
                  )}
                </div>
              </main>

              {showJumpButton && messages.length > 0 && (
                <button
                  type="button"
                  onClick={jumpToLatest}
                  aria-label="Jump to the latest message"
                  className="absolute bottom-4 left-1/2 z-30 flex h-9 w-9 -translate-x-1/2 animate-pop-in items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-card transition hover:text-awash-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-awash-300"
                >
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <ErrorBanner
              error={error}
              rateLimitUntil={rateLimitUntil}
              onDismiss={dismissError}
              language={language}
            />
            <QuickActionPills
              onSelect={send}
              onOpenBranches={
                enabledPages?.branches !== false ? () => navigateView('branches') : undefined
              }
              disabled={isStreaming}
              language={language}
            />
            <Composer
              onSend={send}
              onStop={stopStreaming}
              disabled={isStreaming}
              draftText={draftText}
              onDraftConsumed={() => setDraftText('')}
              onOpenQuote={() => navigateView('quote')}
              onOpenDocuments={() => navigateView('documents')}
              language={language}
            />
          </>
        )}

        <Footer
          language={language}
          supportInfo={supportInfo}
          onOpenAdmin={() => navigateView('admin')}
        />
      </div>
    </div>
  );
}

export default App;

