import React, { useEffect, useRef, useState } from 'react';
import {
  PanelLeft,
  Calculator,
  MessageSquare,
  Globe,
  ChevronDown,
  Check,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import { LANGUAGES, getTranslations } from '../../i18n/translations';

/**
 * Slim 3-zone enterprise top bar:
 * [Sidebar toggle + Brand breadcrumb] — [Concise view links] — [Theme & Language selectors + Primary CTA]
 */
const Header = ({
  sidebarOpen,
  onToggleSidebar,
  onNavigate,
  currentView,
  language,
  onLanguageChange,
  theme = 'light',
  resolvedDark = false,
  onThemeChange,
  enabledPages,
  enabledLanguages,
}) => {
  const t = getTranslations(language);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const langMenuRef = useRef(null);
  const themeMenuRef = useRef(null);

  const visibleLanguages = LANGUAGES.filter((l) =>
    enabledLanguages ? enabledLanguages[l.code] !== false : true
  );
  const languageChoices = visibleLanguages.length > 0 ? visibleLanguages : LANGUAGES;
  const activeLang =
    languageChoices.find((l) => l.code === language) || languageChoices[0] || LANGUAGES[0];

  const themeChoices = [
    { id: 'light', label: t.header.themeLight, icon: Sun },
    { id: 'dark', label: t.header.themeDark, icon: Moon },
    { id: 'system', label: t.header.themeSystem, icon: Monitor },
  ];
  const activeTheme = themeChoices.find((item) => item.id === theme) || themeChoices[0];
  const ActiveThemeIcon =
    theme === 'system' ? (resolvedDark ? Moon : Sun) : activeTheme.icon;

  useEffect(() => {
    if (!langMenuOpen && !themeMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target)) {
        setLangMenuOpen(false);
      }
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target)) {
        setThemeMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [langMenuOpen, themeMenuOpen]);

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
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur transition-colors dark:border-slate-800 dark:bg-slate-900/95 lg:gap-8 lg:px-6">
      {/* Zone 1: Sidebar toggle + single-line brand breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Collapse navigation sidebar' : 'Open navigation sidebar'}
          aria-expanded={sidebarOpen}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
        >
          <PanelLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.(chatAllowed ? 'chat' : navLinks[0]?.id || 'chat')}
          className="flex min-w-0 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
        >
          <span className="truncate whitespace-nowrap text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-base">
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
              className={`relative shrink-0 whitespace-nowrap rounded-sm py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 ${
                active
                  ? 'text-awash-800 after:absolute after:inset-x-0 after:-bottom-[13px] after:h-[2px] after:bg-awash-800 dark:text-awash-300 dark:after:bg-awash-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Theme selector + Language dropdown + Primary CTA */}
      <div className="flex shrink-0 items-center gap-2">
        {/* Theme Selector (Light / Dark / System) placed beside Language selector */}
        <div className="relative" ref={themeMenuRef}>
          <button
            type="button"
            onClick={() => {
              setThemeMenuOpen((prev) => !prev);
              setLangMenuOpen(false);
            }}
            aria-haspopup="listbox"
            aria-expanded={themeMenuOpen}
            aria-label={`${t.header.themeLabel}: ${activeTheme.label}`}
            title={`${t.header.themeLabel}: ${activeTheme.label}`}
            className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white sm:px-3"
          >
            <ActiveThemeIcon
              className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-300"
              aria-hidden="true"
            />
            <span className="hidden lg:inline">{activeTheme.label}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 dark:text-slate-400 ${
                themeMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {themeMenuOpen && (
            <div
              role="listbox"
              aria-label={t.header.themeLabel}
              className="absolute right-0 z-50 mt-1.5 w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-700 dark:bg-slate-900"
            >
              {themeChoices.map((opt) => {
                const OptIcon = opt.icon;
                const active = opt.id === theme;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onThemeChange?.(opt.id);
                      setThemeMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition ${
                      active
                        ? 'bg-awash-50 font-semibold text-awash-900 dark:bg-awash-900/50 dark:text-awash-200'
                        : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <OptIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </span>
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-300"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Language Dropdown */}
        <div className="relative" ref={langMenuRef}>
          <button
            type="button"
            onClick={() => {
              setLangMenuOpen((prev) => !prev);
              setThemeMenuOpen(false);
            }}
            aria-haspopup="listbox"
            aria-expanded={langMenuOpen}
            aria-label={`${t.header.languageLabel}: ${activeLang.nativeName}`}
            className="flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <Globe
              className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-300"
              aria-hidden="true"
            />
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
              className="absolute right-0 z-50 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-700 dark:bg-slate-900"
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
                        ? 'bg-awash-50 font-semibold text-awash-900 dark:bg-awash-900/50 dark:text-awash-200'
                        : 'font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <span className="truncate">{lang.nativeName}</span>
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-300"
                        aria-hidden="true"
                      />
                    )}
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
            className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-awash-800 px-3.5 text-xs font-medium text-white shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.header.backToChat}</span>
          </button>
        ) : quoteAllowed ? (
          <button
            type="button"
            onClick={() => onNavigate?.('quote')}
            className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-awash-800 px-3.5 text-xs font-medium text-white shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:bg-awash-600 dark:hover:bg-awash-500"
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
