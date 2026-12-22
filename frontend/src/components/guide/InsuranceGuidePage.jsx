import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, MessageSquare } from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

/** Plain-language Ethiopian insurance terms guide for bridging adoption gaps. */
const InsuranceGuidePage = ({ onBack, onAskTerm, language = 'en', guideOverrides = [] }) => {
  const t = getTranslations(language);
  const [expandedIndex, setExpandedIndex] = useState(0);

  const guideItems = React.useMemo(() => {
    const base = Array.isArray(t.guide.items) ? [...t.guide.items] : [];
    if (!Array.isArray(guideOverrides) || guideOverrides.length === 0) return base;
    const byTerm = new Map(base.map((item, idx) => [item.term.toLowerCase(), idx]));
    for (const custom of guideOverrides) {
      if (!custom?.term || !custom?.meaning) continue;
      const key = custom.term.trim().toLowerCase();
      const entry = {
        term: custom.term.trim(),
        meaning: custom.meaning.trim(),
        example: custom.example?.trim() || '',
        prompt: custom.prompt?.trim() || `Explain ${custom.term.trim()} in simple terms.`,
      };
      if (byTerm.has(key)) {
        base[byTerm.get(key)] = entry;
      } else {
        base.push(entry);
      }
    }
    return base;
  }, [t.guide.items, guideOverrides]);

  return (
    <div className="chat-scroll h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-soft transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                aria-label={t.header.backToChat}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 sm:text-xl">
                {t.guide.title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t.guide.subtitle}</p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-soft dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {guideItems.map((item, idx) => {
            const isOpen = expandedIndex === idx;
            return (
              <div key={item.term} className="transition-colors">
                <button
                  type="button"
                  onClick={() => setExpandedIndex(isOpen ? -1 : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-awash-500 dark:hover:bg-slate-800/60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="font-mono text-xs font-medium tabular-nums text-slate-400 dark:text-slate-500">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.term}
                    </span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-awash-700 dark:text-awash-300' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/40 px-5 py-4 pl-12 dark:border-slate-800 dark:bg-slate-950/60">
                    <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{item.meaning}</p>

                    <div className="mt-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                      <span className="font-semibold text-slate-800 dark:text-slate-100">
                        {t.guide.exampleLabel}:{' '}
                      </span>
                      <span>{item.example}</span>
                    </div>

                    {onAskTerm && (
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => onAskTerm(item.prompt)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 text-xs font-medium text-white shadow-soft transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
                        >
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.guide.askAboutTerm}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs text-slate-600 shadow-soft dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-awash-700 dark:text-awash-400" aria-hidden="true" />
            <span>{t.welcome.subtitle}</span>
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="ml-4 shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-awash-800 transition hover:bg-awash-50 dark:border-slate-700 dark:bg-slate-800 dark:text-awash-300 dark:hover:bg-slate-700"
            >
              {t.header.backToChat}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default InsuranceGuidePage;
