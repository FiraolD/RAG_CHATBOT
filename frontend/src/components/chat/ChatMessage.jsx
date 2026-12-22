import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Shield,
  User,
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  ChevronDown,
  FileText,
  RotateCcw,
  CornerUpLeft,
  Volume2,
  Square,
  ArrowRight,
  MapPin,
  UserCheck,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

/**
 * Classifies the bot answer into one of the localized follow-up topic buckets
 * so users unfamiliar with insurance workflows always see helpful next steps.
 */
function detectFollowUpTopic(message) {
  const sourceText = Array.isArray(message?.sources)
    ? message.sources.map((s) => `${s.source || ''} ${s.text || ''}`).join(' ')
    : '';
  const combined = `${message?.content || ''} ${sourceText}`.toLowerCase();

  if (
    /(claim|settlement|police report|repair|garage|beenyaa|gaaraajii|ይገባኛል|የካሳ|ጋራዥ|ጥገና|ሪፖርት)/.test(
      combined
    ) &&
    !/(compare|third-party vs|ሶስተኛ ወገን እና|wal bira qabi)/.test(combined)
  ) {
    return 'claims';
  }
  if (
    /(motor|vehicle|car|libre|comprehensive|third-party|konkolaataa|liibree|መኪና|ተሽከርካሪ|ሊብሬ|ሁሉን አቀፍ)/.test(
      combined
    )
  ) {
    return 'motor';
  }
  if (
    /(health|medical|hospital|pre-existing|waiting period|term life|fayyaa|jireenya|hospitaala|ጤና|ሕክምና|ሆስፒታል|ሕይወት|የመጠበቂያ)/.test(
      combined
    )
  ) {
    return 'health';
  }
  return 'general';
}

function cleanSpeechText(markdown) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/[#*_>|~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Collapsible list of retrieval citations under a bot answer. */
const SourcesSection = ({ sources, t }) => {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;

  return (
    <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded text-xs font-medium text-awash-700 transition hover:text-awash-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-awash-300 dark:hover:text-awash-200"
      >
        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>
          {sources.length}{' '}
          {sources.length === 1 ? t.message.verifiedSource : t.message.verifiedSources}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      <div
        className={`overflow-hidden transition-all duration-200 ease-out ${
          open ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        <ul className="space-y-1.5 pt-2">
          {sources.map((source, index) => (
            <li
              key={index}
              className="rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300"
            >
              <p className="line-clamp-3 leading-relaxed">{source.text}</p>
              <p className="mt-1 flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                <span className="font-sans font-medium text-slate-600 dark:text-slate-300">{source.source}</span>
                {typeof source.score === 'number' &&
                  source.score >= 0 &&
                  source.score <= 1 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {Math.round(source.score * 100)}% {t.message.match}
                      </span>
                    </>
                  )}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

/** Clickable branch cards rendered inside bot replies so users can jump straight to Google Maps. */
const MatchedBranchesSection = ({ branches, onLocateBranch, onOpenBranchMap, t }) => {
  if (!Array.isArray(branches) || branches.length === 0 || !onLocateBranch) {
    return null;
  }

  const bt = t.branchesPage || {};
  const visibleBranches = branches.slice(0, 6);

  return (
    <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <MapPin className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
          <span>{bt.matchedBranchesTitle || 'Click a branch to see its location on Google Maps'}</span>
        </p>
        {onOpenBranchMap && (
          <button
            type="button"
            onClick={onOpenBranchMap}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-awash-700 transition hover:bg-awash-50 hover:text-awash-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-awash-300 dark:hover:bg-awash-950/60 dark:hover:text-awash-200"
          >
            <span>{bt.viewAllOnMap || 'Open Branch Map'}</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleBranches.map((branch) => (
          <button
            key={branch.id || branch.name}
            type="button"
            onClick={() => onLocateBranch(branch)}
            className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-left transition hover:border-awash-400 hover:bg-awash-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700/80 dark:bg-slate-800/60 dark:hover:border-awash-500 dark:hover:bg-awash-950/40"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 group-hover:text-awash-800 dark:text-slate-100 dark:group-hover:text-awash-300">
                  {branch.name}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-awash-700 dark:text-awash-300">
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  <span>{bt.locateOnMap || 'Locate on map'}</span>
                </span>
              </div>
              {branch.location && (
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  {branch.location}
                </p>
              )}
            </div>

            {(branch.manager || branch.phones?.[0]) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200/70 pt-1.5 text-[11px] text-slate-500 dark:border-slate-700/70 dark:text-slate-400">
                {branch.manager && (
                  <span className="inline-flex items-center gap-1 truncate">
                    <UserCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{branch.manager}</span>
                  </span>
                )}
                {branch.phones?.[0] && (
                  <span className="font-mono tabular-nums">{branch.phones[0]}</span>
                )}
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};

/** Thumbs up/down feedback, sent once per message. */
const FeedbackButtons = ({ message, onFeedback, t }) => {
  if (message.streaming) return null;
  const voted = message.feedback != null;

  return (
    <div className="flex items-center gap-0.5">
      {voted ? (
        <span className="px-1.5 text-[11px] text-slate-400 dark:text-slate-500">
          {t.message.feedbackRecorded}
        </span>
      ) : (
        <>
          <button
            type="button"
            aria-label={t.message.helpful}
            title={t.message.helpful}
            onClick={() => onFeedback(message.id, 5)}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:hover:bg-slate-800 dark:hover:text-emerald-400"
          >
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t.message.unhelpful}
            title={t.message.unhelpful}
            onClick={() => onFeedback(message.id, 1)}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:hover:bg-slate-800 dark:hover:text-red-400"
          >
            <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
};

const ChatMessage = ({
  message,
  onFeedback,
  onReusePrompt,
  onRegenerate,
  onFollowUp,
  onLocateBranch,
  onOpenBranchMap,
  isLatestBot,
  isStreaming,
  language = 'en',
}) => {
  const isBot = message.role === 'bot';
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const t = getTranslations(language);

  const canSpeak =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => {
    return () => {
      if (speaking && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speaking]);

  const toggleSpeak = () => {
    if (!canSpeak) return;
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }

    const spokenText = cleanSpeechText(message.content);
    if (!spokenText) return;

    synth.cancel();
    const utterance = new window.SpeechSynthesisUtterance(spokenText);
    utterance.lang = language === 'am' ? 'am-ET' : 'en-US';
    utterance.rate = 0.98;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  };

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable; ignore */
    }
  };

  const timestamp = message.timestamp instanceof Date
    ? message.timestamp
    : new Date(message.timestamp || Date.now());
  const time = timestamp.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (!isBot) {
    return (
      <div className="group flex animate-message-in justify-end gap-3">
        <div className="flex max-w-[85%] flex-col items-end sm:max-w-[75%]">
          <div className="flex items-start gap-1.5">
            {onReusePrompt && (
              <button
                type="button"
                onClick={() => onReusePrompt(message.content)}
                aria-label={t.message.reusePrompt}
                title={t.message.reusePrompt}
                className="mt-1.5 rounded-md p-1.5 text-slate-400 opacity-0 transition hover:bg-slate-200/70 hover:text-slate-700 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <CornerUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <div className="rounded-2xl rounded-tr-sm bg-awash-800 px-4 py-2.5 text-white shadow-soft dark:bg-awash-600">
              <p className="whitespace-pre-line text-[0.925rem] leading-relaxed">
                {message.content}
              </p>
            </div>
          </div>
          <p className="mt-1 pr-1 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
            {t.message.you} · {time}
          </p>
        </div>
        <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <User className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
    );
  }

  const showFollowUps =
    isLatestBot &&
    !message.streaming &&
    !isStreaming &&
    Boolean(message.content) &&
    typeof onFollowUp === 'function';
  const topicBucket = showFollowUps ? detectFollowUpTopic(message) : 'general';
  const followUpItems = showFollowUps
    ? (t.followUps?.[topicBucket] || t.followUps?.general || [])
    : [];

  return (
    <div className="flex animate-message-in gap-3">
      <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-awash-900 shadow-soft dark:bg-awash-700">
        <Shield className="h-4 w-4 text-white" aria-hidden="true" />
      </div>
      <div className="min-w-0 max-w-[88%] flex-1 sm:max-w-[82%]">
        <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3.5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-slate-400 dark:text-slate-500">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-700 dark:text-slate-200">awashAI</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{time}</span>
            </div>
            {message.streaming && (
              <span className="font-mono text-[10px] text-awash-700 dark:text-awash-300">
                {t.message.generating}
              </span>
            )}
          </div>

          {message.content ? (
            <div className={`prose-chat text-slate-800 dark:text-slate-100 ${message.streaming ? 'stream-caret' : ''}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
            </div>
          ) : null}

          {message.partial && (
            <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-400">
              {t.message.interrupted}
            </p>
          )}

          {!message.streaming && (
            <MatchedBranchesSection
              branches={message.branches}
              onLocateBranch={onLocateBranch}
              onOpenBranchMap={onOpenBranchMap}
              t={t}
            />
          )}

          <SourcesSection sources={message.sources} t={t} />

          {!message.streaming && message.content && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={copyToClipboard}
                  aria-label={t.message.copy}
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-700 dark:text-emerald-400">{t.message.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.message.copy}</span>
                    </>
                  )}
                </button>

                {canSpeak && (
                  <button
                    type="button"
                    onClick={toggleSpeak}
                    aria-label={speaking ? t.message.stopListening : t.message.listen}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 ${
                      speaking
                        ? 'bg-awash-50 font-medium text-awash-800 hover:bg-awash-100 dark:bg-awash-900/50 dark:text-awash-200 dark:hover:bg-awash-900/70'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                    }`}
                  >
                    {speaking ? (
                      <>
                        <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                        <span>{t.message.stopListening}</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.message.listen}</span>
                      </>
                    )}
                  </button>
                )}

                {isLatestBot && onRegenerate && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={onRegenerate}
                    aria-label={t.message.regenerate}
                    className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.message.regenerate}</span>
                  </button>
                )}
              </div>

              <FeedbackButtons message={message} onFeedback={onFeedback} t={t} />
            </div>
          )}
        </div>

        {followUpItems.length > 0 && (
          <div className="mt-2.5 pl-0.5">
            <p className="mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {t.message.nextStepsLabel}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {followUpItems.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onFollowUp(item.prompt)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 shadow-soft transition hover:border-awash-300 hover:bg-awash-50/60 hover:text-awash-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-700 dark:hover:bg-slate-800 dark:hover:text-awash-300"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-awash-600 dark:text-awash-400" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ChatMessage;

