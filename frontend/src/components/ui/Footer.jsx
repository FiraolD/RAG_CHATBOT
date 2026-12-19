import React from 'react';
import config from '../../config';
import { getTranslations } from '../../i18n/translations';

/** Quiet legal/verification footer for the enterprise workspace. */
const Footer = ({ language = 'en' }) => {
  const t = getTranslations(language);

  return (
    <footer className="border-t border-slate-200/80 bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px] text-slate-400">
        <span>{t.footer.disclaimer}</span>
        <div className="flex items-center gap-3 font-mono tabular-nums">
          <a
            href={`tel:${config.support.phone.replace(/[^+\d]/g, '')}`}
            className="hover:text-awash-800"
          >
            {config.support.phone}
          </a>
          <span aria-hidden="true">·</span>
          <a href={`mailto:${config.support.email}`} className="font-sans hover:text-awash-800">
            {config.support.email}
          </a>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
