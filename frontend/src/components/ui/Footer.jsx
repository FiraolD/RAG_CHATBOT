import React from 'react';
import config from '../../config';
import { getTranslations } from '../../i18n/translations';

/** Quiet legal/verification footer for the enterprise workspace. */
const Footer = ({ language = 'en', supportInfo, onOpenAdmin }) => {
  const t = getTranslations(language);
  const phone = supportInfo?.phone || config.support.phone;
  const email = supportInfo?.email || config.support.email;

  return (
    <footer className="border-t border-slate-200/80 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px] text-slate-400 dark:text-slate-500">
        <span>{t.footer.disclaimer}</span>
        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <a
            href={`tel:${phone.replace(/[^+\d]/g, '')}`}
            className="hover:text-awash-800 dark:hover:text-awash-300"
          >
            {phone}
          </a>
          <span aria-hidden="true">·</span>
          <a href={`mailto:${email}`} className="font-sans hover:text-awash-800 dark:hover:text-awash-300">
            {email}
          </a>
          {onOpenAdmin && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenAdmin}
                className="font-sans text-slate-500 transition hover:text-awash-800 focus-visible:outline-none focus-visible:underline dark:text-slate-400 dark:hover:text-awash-300"
              >
                Admin
              </button>
            </>
          )}
        </div>
      </div>
    </footer>
  );
};

export default Footer;
