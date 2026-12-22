import React, { useEffect, useRef, useState } from 'react';
import {
  PanelLeft,
  Calculator,
  MessageSquare,
  Globe,
  ChevronDown,
  Check,
} from 'lucide-react';
import { LANGUAGES, getTranslations } from '../../i18n/translations';

/**
 * Slim 3-zone enterprise top bar:
 * [Sidebar toggle + Brand breadcrumb] — [Concise view links] — [Language dropdown + Primary CTA]
 */
const Header = ({
  sidebarOpen,
  onToggleSidebar,
  onNavigate,
  currentView,
  language,
  onLanguageChange,
  enabledPages,
  enabledLanguages,
}) => {
  const t = getTranslations(language);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef(null);

  const visibleLanguages = LANGUAGES.filter((l) =>
    enabledLanguages ? enabledLanguages[l.code] !== false : true
  );
  const languageChoices = visibleLanguages.length > 0 ? visibleLanguages : LANGUAGES;
  const activeLang =
    languageChoices.find((l) => l.code === language) || languageChoices[0] || LANGUAGES[0];

  useEffect(() => {
    if (!langMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target)) {
        setLangMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [langMenuOpen]);

  const navLinks = [
    { id: 'chat', label: t.views.chat },
    { id: 'quote', label: t.views.quote },
    { id: 'documents', label: t.views.documents },
    { id: 'guide', label: t.views.guide },
    { id: 'branches', label: t.views.branches },
  ].filter((item) => (enabledPages ? enabledPages[item.id] !== false : true));

  const quoteAllowed = enabledPages ? enabledPages.quote !== false : true;
  const chatAllowed = enabledPages ? enabledPages.chat !== false : true;

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:gap-8 lg:px-6">
      {/* Zone 1: Sidebar toggle + single-line brand breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Collapse navigation sidebar' : 'Open navigation sidebar'}
          aria-expanded={sidebarOpen}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
        >
          <PanelLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.(chatAllowed ? 'chat' : navLinks[0]?.id || 'chat')}
          className="flex min-w-0 items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 rounded-md"
        >
          <span className="truncate text-sm font-semibold tracking-tight text-slate-900 whitespace-nowrap sm:text-base">
            smart Insurance
          </span>
        </button>
      </div>

      {/* Zone 2: Clean single-line workspace navigation links */}
      <nav
        aria-label="Primary sections"
        className="hidden items-center gap-6 md:flex"
      >
        {navLinks.map((item) => {
          const active = currentView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate?.(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 rounded-sm ${
                active
                  ? 'text-awash-800 after:absolute after:inset-x-0 after:-bottom-[13px] after:h-[2px] after:bg-awash-800'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Language dropdown + Primary CTA */}
      <div className="flex shrink-0 items-center gap-2.5">
        <div className="relative" ref={langMenuRef}>
          <button
            type="button"
            onClick={() => setLangMenuOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={langMenuOpen}
            aria-label={`${t.header.languageLabel}: ${activeLang.nativeName}`}
            className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <Globe className="h-3.5 w-3.5 shrink-0 text-awash-700" aria-hidden="true" />
            <span className="sm:hidden">{activeLang.shortLabel}</span>
            <span className="hidden sm:inline">{activeLang.label}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
                langMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {langMenuOpen && (
            <div
              role="listbox"
              aria-label={t.header.languageLabel}
              className="absolute right-0 z-50 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card"
            >
              {languageChoices.map((lang) => {
                const active = lang.code === language;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onLanguageChange?.(lang.code);
                      setLangMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-xs transition ${
                      active
                        ? 'bg-awash-50 font-semibold text-awash-900'
                        : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="truncate">{lang.nativeName}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-awash-700" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {currentView !== 'chat' && chatAllowed ? (
          <button
            type="button"
            onClick={() => onNavigate?.('chat')}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 text-xs font-medium text-white whitespace-nowrap shrink-0 shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.header.backToChat}</span>
          </button>
        ) : quoteAllowed ? (
          <button
            type="button"
            onClick={() => onNavigate?.('quote')}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 text-xs font-medium text-white whitespace-nowrap shrink-0 shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.header.getQuote}</span>
          </button>
        ) : null}
      </div>
    </header>
  );
};

export default Header;
