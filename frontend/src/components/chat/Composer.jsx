import React, { useEffect, useRef, useState } from 'react';
import { Send, Square, ListPlus, Calculator, Paperclip, Mic, MicOff } from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

const MAX_LENGTH = 4000;
const COUNTER_THRESHOLD = 3200;

const SPEECH_LANG_MAP = {
  en: 'en-US',
  am: 'am-ET',
  om: 'om-ET',
};

/**
 * Enterprise auto-growing message composer with localized guided prompt templates,
 * optional browser voice dictation, quick quote & document scan shortcuts, and stop streaming.
 */
const Composer = ({
  onSend,
  onStop,
  disabled,
  draftText,
  onDraftConsumed,
  onOpenQuote,
  onOpenDocuments,
  language = 'en',
}) => {
  const [value, setValue] = useState('');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const textareaRef = useRef(null);
  const menuRef = useRef(null);
  const recognitionRef = useRef(null);
  const t = getTranslations(language);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (draftText) {
      setValue(draftText);
      onDraftConsumed?.();
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [draftText, onDraftConsumed]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [value]);

  useEffect(() => {
    if (!templatesOpen) return undefined;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setTemplatesOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [templatesOpen]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  const toggleVoice = () => {
    if (!speechSupported) return;
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setListening(false);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const recognition = new SpeechRec();
    recognition.lang = SPEECH_LANG_MAP[language] || 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setValue((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || disabled || value.length > MAX_LENGTH) return;
    onSend(trimmed);
    setValue('');
    setTemplatesOpen(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const insertTemplate = (text) => {
    setValue(text);
    setTemplatesOpen(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const overLimit = value.length > MAX_LENGTH;
  const showCounter = value.length >= COUNTER_THRESHOLD;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="bg-white dark:bg-slate-900"
    >
      <div className="mx-auto max-w-3xl px-4 pt-2 pb-2.5">
        <div
          className={`relative rounded-xl border bg-white shadow-soft transition focus-within:border-awash-400 focus-within:ring-2 focus-within:ring-awash-100 dark:bg-slate-900 dark:focus-within:border-awash-500 dark:focus-within:ring-awash-900/50 ${
            overLimit ? 'border-red-300 dark:border-red-700' : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              disabled
                ? t.composer.placeholderDisabled
                : t.composer.placeholder
            }
            aria-label="Message"
            className="max-h-36 w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-[0.925rem] leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
          />

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
            <div className="flex items-center gap-1" ref={menuRef}>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setTemplatesOpen((prev) => !prev)}
                  aria-expanded={templatesOpen}
                  className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 whitespace-nowrap transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <ListPlus className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                  <span>{t.composer.templates}</span>
                </button>

                {templatesOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-full left-0 z-40 mb-2 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-card dark:border-slate-700 dark:bg-slate-900"
                  >
                    <p className="px-2.5 py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      {t.composer.templatesHeader}
                    </p>
                    {t.composer.promptTemplates.map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        role="menuitem"
                        onClick={() => insertTemplate(tpl.text)}
                        className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition hover:bg-awash-50 dark:hover:bg-slate-800"
                      >
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {tpl.label}
                        </span>
                        <span className="mt-0.5 line-clamp-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {tpl.text}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {onOpenQuote && (
                <button
                  type="button"
                  onClick={onOpenQuote}
                  className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 whitespace-nowrap transition hover:bg-slate-100 hover:text-awash-800 sm:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-awash-300"
                >
                  <Calculator className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                  <span>{t.composer.estimateQuote}</span>
                </button>
              )}

              {onOpenDocuments && (
                <button
                  type="button"
                  onClick={onOpenDocuments}
                  className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 whitespace-nowrap transition hover:bg-slate-100 hover:text-awash-800 md:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-awash-300"
                >
                  <Paperclip className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                  <span>{t.composer.analyzeFile}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {showCounter && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    overLimit ? 'font-medium text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-live="polite"
                >
                  {value.length.toLocaleString()}/{MAX_LENGTH.toLocaleString()}
                </span>
              )}

              {speechSupported && !disabled && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  aria-label={listening ? t.composer.voiceStop : t.composer.voiceStart}
                  title={listening ? t.composer.voiceStop : t.composer.voiceStart}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 ${
                    listening
                      ? 'border-red-300 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950/50 dark:text-red-400'
                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100'
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}

              {disabled ? (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label={t.composer.stop}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-medium text-white shadow-soft transition hover:bg-slate-700 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:bg-slate-700 dark:hover:bg-slate-600"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>{t.composer.stop}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!value.trim() || overLimit}
                  aria-label={t.composer.send}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-awash-800 px-3 text-xs font-medium text-white shadow-soft transition hover:bg-awash-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none dark:bg-awash-600 dark:hover:bg-awash-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
                >
                  <span>{t.composer.send}</span>
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400 dark:text-slate-500">
          <span>{t.composer.hintLeft}</span>
          <span className="hidden sm:inline">{t.composer.hintRight}</span>
        </div>
      </div>
    </form>
  );
};

export default Composer;
