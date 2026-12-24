import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Shield,
  ArrowDown,
  Phone,
  AlertTriangle,
  Megaphone,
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

/** Clean, focused welcome canvas for starting a conversation quickly. */
const WelcomeState = ({ onSuggestion, language }) => {
  const t = getTranslations(language);

  return (
    <div className="flex flex-1 animate-fade-in flex-col items-center justify-center gap-6 px-1 py-8">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-awash-900 shadow-card dark:bg-awash-700">
          <Shield className="h-5 w-5 text-white" aria-hidden="true" />
        </div>
        <div className="max-w-md">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            {t.welcome.title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t.welcome.subtitle}
          </p>
        </div>
      </div>

      <QuickReplies onSelect={onSuggestion} language={language} />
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
  const [focusedBranch, setFocusedBranch] = useState(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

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

  const handleLocateBranch = useCallback(
    (branch) => {
      if (!branch) return;
      setFocusedBranch(branch);
      navigateView('branches');
    },
    [navigateView]
  );

  const handleConsumeInitialBranch = useCallback(() => {
    setFocusedBranch(null);
  }, []);

  if (view === 'admin') {
    return (
      <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950">
        {mapsQuotaExceeded && (
          <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-amber-950 underline hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <div className="min-h-0 flex-1">
          <AdminPortal onExitToChat={() => navigateView('chat')} />
        </div>
      </div>
    );
  }

  if (maintenanceMode) {
    const phone = supportInfo?.phone || '+251 115 570 001';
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
    <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950">
      {mapsQuotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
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
              initialBranch={focusedBranch}
              onConsumeInitialBranch={handleConsumeInitialBranch}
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
                    <WelcomeState onSuggestion={send} language={language} />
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
                            onLocateBranch={
                              enabledPages?.branches !== false ? handleLocateBranch : undefined
                            }
                            onOpenBranchMap={
                              enabledPages?.branches !== false
                                ? () => navigateView('branches')
                                : undefined
                            }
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
            <Composer
              onSend={send}
              onStop={stopStreaming}
              disabled={isStreaming}
              draftText={draftText}
              onDraftConsumed={() => setDraftText('')}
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
    </div>
  );
}

export default App;

