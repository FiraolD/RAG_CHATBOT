import React from 'react';
import {
  FileText,
  ShieldCheck,
  Car,
  HeartPulse,
  Calculator,
  ClipboardList,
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
};

/** Structured 2-column inquiry cards shown in the empty chat workspace. */
const QuickReplies = ({ onSelect, language = 'en' }) => {
  const t = getTranslations(language);

  return (
    <div className="grid w-full max-w-2xl grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
      {t.quickReplies.map(({ id, title, description, prompt }) => {
        const Icon = CARD_ICONS[id] || FileText;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(prompt)}
            className="group flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-soft transition hover:border-awash-300 hover:bg-awash-50/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-awash-50 text-awash-700 transition group-hover:bg-awash-100">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-slate-800 group-hover:text-awash-900">
                  {title}
                </span>
                <ArrowRight
                  className="h-3.5 w-3.5 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-awash-700"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
                {description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default QuickReplies;
