import React, { useState } from 'react';
import {
  FileText,
  ShieldCheck,
  Car,
  HeartPulse,
  Calculator,
  ClipboardList,
  Home,
  Heart,
  ArrowRight,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

const CARD_ICONS = {
  claim: FileText,
  status: ShieldCheck,
  docs: ClipboardList,
  motor: Car,
  premium: Calculator,
  health: HeartPulse,
  life: Heart,
  property: Home,
};

/** Interactive categorized inquiry cards shown in the empty chat workspace. */
const QuickReplies = ({ onSelect, language = 'en' }) => {
  const t = getTranslations(language);
  const [selectedCategory, setSelectedCategory] = useState('all');

  const categories = t.welcome.categories || [];
  const items =
    selectedCategory === 'all'
      ? t.quickReplies.slice(0, 6)
      : t.quickReplies.filter((item) => item.category === selectedCategory);

  return (
    <div className="w-full max-w-2xl space-y-3 text-left">
      {categories.length > 0 && (
        <div
          className="scrollbar-hide flex items-center justify-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80"
          role="tablist"
          aria-label="Insurance categories"
        >
          {categories.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {items.map(({ id, title, description, prompt }) => {
          const Icon = CARD_ICONS[id] || FileText;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(prompt)}
              className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-soft transition hover:border-awash-300 hover:bg-awash-50/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-awash-700 dark:hover:bg-slate-800/80"
            >
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-awash-50 text-awash-700 transition group-hover:bg-awash-100 dark:bg-awash-900/50 dark:text-awash-300 dark:group-hover:bg-awash-900/80">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-800 group-hover:text-awash-900 dark:text-slate-100 dark:group-hover:text-awash-300">
                    {title}
                  </span>
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-awash-700 dark:text-slate-600 dark:group-hover:text-awash-400"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default QuickReplies;
