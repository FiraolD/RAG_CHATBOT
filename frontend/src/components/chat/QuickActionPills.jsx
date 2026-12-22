import React from 'react';
import {
  FileText,
  ShieldCheck,
  ClipboardList,
  Clock,
  Calculator,
  MapPin,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

const PILL_ICONS = {
  claim: FileText,
  status: ShieldCheck,
  docs: ClipboardList,
  settlement: Clock,
  premium: Calculator,
  branches: MapPin,
};

/** Horizontal quick-action suggestion pills rendered above the chat composer. */
const QuickActionPills = ({ onSelect, onOpenBranches, disabled, language = 'en' }) => {
  const t = getTranslations(language);

  return (
    <section
      aria-label="Quick insurance inquiries"
      className="border-t border-slate-200/80 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="mx-auto max-w-3xl px-4 py-2">
        <div className="scrollbar-hide flex items-center gap-2 overflow-x-auto py-0.5">
          {t.quickPills.map(({ id, label, prompt }) => {
            const Icon = PILL_ICONS[id] || FileText;
            const opensDirectory = id === 'branches' && typeof onOpenBranches === 'function';
            return (
              <button
                key={id}
                type="button"
                disabled={opensDirectory ? false : disabled}
                onClick={() => (opensDirectory ? onOpenBranches() : onSelect(prompt))}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-awash-50/60 hover:text-awash-700 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:bg-slate-700 dark:hover:text-awash-300"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-awash-600 dark:text-awash-400" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default QuickActionPills;
