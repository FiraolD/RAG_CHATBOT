import React from 'react';
import {
  PanelLeft,
  Download,
  Calculator,
  MessageSquare,
  Phone,
  Globe,
} from 'lucide-react';
import config from '../../config';
import { LANGUAGES, getTranslations } from '../../i18n/translations';

/**
 * Slim enterprise top bar: sidebar toggle + workspace breadcrumb on left,
 * language selector, transcript export, hotline, and primary quote action on right.
 */
const Header = ({
  sidebarOpen,
  onToggleSidebar,
  hasMessages,
  onExportTranscript,
  onNavigate,
  currentView,
  language,
  onLanguageChange,
}) => {
  const t = getTranslations(language);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
      {/* Left: sidebar toggle + contextual breadcrumb */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Collapse navigation sidebar' : 'Open navigation sidebar'}
          aria-expanded={sidebarOpen}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
        >
          <PanelLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
          <span className="truncate font-semibold tracking-tight text-slate-900 whitespace-nowrap">
            smart Insurance
          </span>
          <span className="text-slate-300" aria-hidden="true">/</span>
          <span className="truncate text-slate-500 whitespace-nowrap">
            {t.views[currentView] || t.views.chat}
          </span>
        </nav>
      </div>

      {/* Right: language switcher + export + hotline + primary CTA */}
      <div className="flex shrink-0 items-center gap-2">
        <div
          className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          role="group"
          aria-label={t.header.languageLabel}
        >
          <Globe className="ml-1.5 hidden h-3.5 w-3.5 text-slate-400 sm:block" aria-hidden="true" />
          {LANGUAGES.map((lang) => {
            const active = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onLanguageChange?.(lang.code)}
                className={`rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? 'bg-white text-awash-800 shadow-soft'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="sm:hidden">{lang.shortLabel}</span>
                <span className="hidden sm:inline">{lang.label}</span>
              </button>
            );
          })}
        </div>

        {currentView === 'chat' && hasMessages && (
          <button
            type="button"
            onClick={onExportTranscript}
            aria-label={t.header.export}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t.header.export}</span>
          </button>
        )}

        <a
          href={`tel:${config.support.phone.replace(/[^+\d]/g, '')}`}
          aria-label={`Call hotline ${config.support.phone}`}
          className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums text-slate-600 whitespace-nowrap transition hover:bg-slate-100 hover:text-awash-800 lg:flex"
        >
          <Phone className="h-3.5 w-3.5 text-awash-700" aria-hidden="true" />
          <span>{config.support.phone}</span>
        </a>

        {currentView !== 'chat' ? (
          <button
            type="button"
            onClick={() => onNavigate?.('chat')}
            className="flex items-center gap-1.5 rounded-lg bg-awash-800 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.header.backToChat}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate?.('quote')}
            className="flex items-center gap-1.5 rounded-lg bg-awash-800 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shadow-soft transition hover:bg-awash-900 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.header.getQuote}</span>
          </button>
        )}
      </div>
    </header>
  );
};

export default Header;
