import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Shield, ArrowDown, Calculator, FileSpreadsheet } from 'lucide-react';
import { useChat } from './hooks/useChat';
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

const LANGUAGE_KEY = 'awash_ui_language';

function getInitialLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'am' || saved === 'om' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

/** Enterprise welcome canvas shown before the first message of a session. */
const WelcomeState = ({ onSuggestion, onOpenQuote, onOpenDocuments, language }) => {
  const t = getTranslations(language);

  return (
    <div className="flex flex-1 animate-fade-in flex-col items-center justify-center gap-6 px-2 py-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-awash-900 shadow-card">
          <Shield className="h-6 w-6 text-white" aria-hidden="true" />
        </div>
        <div className="max-w-lg">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {t.welcome.title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            {t.welcome.subtitle}
          </p>
        </div>
      </div>

      <QuickReplies onSelect={onSuggestion} language={language} />

      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={onOpenQuote}
          className="inline-flex items-center gap-2 rounded-lg border border-awash-200 bg-white px-3.5 py-2 text-xs font-semibold text-awash-800 shadow-soft transition hover:border-awash-300 hover:bg-awash-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
        >
          <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.welcome.calculateQuote}</span>
        </button>
        <button
          type="button"
          onClick={onOpenDocuments}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-awash-700" aria-hidden="true" />
          <span>{t.welcome.analyzeDocs}</span>
        </button>
      </div>
    </div>
  );
};

const STICKY_SCROLL_THRESHOLD = 80;

function App() {
  const [view, setView] = useState('chat'); // chat | quote | documents
  const [language, setLanguage] = useState(getInitialLanguage);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [draftText, setDraftText] = useState('');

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
    exportTranscript,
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

  // Global Cmd/Ctrl+K shortcut for starting a fresh conversation
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView('chat');
        newConversation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newConversation]);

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

  return (
    <div className="flex h-full bg-slate-50">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        activeConvId={activeConvId}
        onNewConversation={newConversation}
        onSelectConversation={loadConversation}
        onDeleteConversation={deleteConversation}
        onNavigate={setView}
        currentView={view}
        onSelectTopic={send}
        language={language}
      />

      <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
        <Header
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          hasMessages={messages.length > 0}
          onExportTranscript={exportTranscript}
          onNavigate={setView}
          currentView={view}
          language={language}
          onLanguageChange={handleLanguageChange}
        />

        {view === 'quote' ? (
          <div className="min-h-0 flex-1">
            <QuotePage onBack={() => setView('chat')} language={language} />
          </div>
        ) : view === 'documents' ? (
          <div className="min-h-0 flex-1">
            <DocumentAnalyzerPage
              onBack={() => setView('chat')}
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
                      onOpenQuote={() => setView('quote')}
                      onOpenDocuments={() => setView('documents')}
                      language={language}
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
                  className="absolute bottom-4 left-1/2 z-30 flex h-9 w-9 -translate-x-1/2 animate-pop-in items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-card transition hover:text-awash-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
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
              disabled={isStreaming}
              language={language}
            />
            <Composer
              onSend={send}
              onStop={stopStreaming}
              disabled={isStreaming}
              draftText={draftText}
              onDraftConsumed={() => setDraftText('')}
              onOpenQuote={() => setView('quote')}
              onOpenDocuments={() => setView('documents')}
              language={language}
            />
          </>
        )}

        <Footer language={language} />
      </div>
    </div>
  );
}

export default App;
