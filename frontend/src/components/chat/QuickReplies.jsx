import React from 'react';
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

/** Compact starter question suggestions shown in the empty chat workspace. */
const QuickReplies = ({ onSelect, language = 'en' }) => {
  const t = getTranslations(language);
  const items = (t.quickReplies || []).slice(0, 4);

  return (
    <div className="grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2">
      {items.map(({ id, title, prompt }) => {
        const Icon = CARD_ICONS[id] || FileText;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(prompt)}
            className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left shadow-soft transition hover:border-awash-300 hover:bg-awash-50/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-awash-700 dark:hover:bg-slate-800/80"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-awash-50 text-awash-700 transition group-hover:bg-awash-100 dark:bg-awash-900/50 dark:text-awash-300 dark:group-hover:bg-awash-900/80">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="truncate text-xs font-medium text-slate-800 group-hover:text-awash-900 dark:text-slate-100 dark:group-hover:text-awash-300 sm:text-[13px]">
                {title}
              </span>
            </div>
            <ArrowRight
              className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-awash-700 dark:text-slate-600 dark:group-hover:text-awash-400"
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
};

export default QuickReplies;
