import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Car,
  Heart,
  Home,
  Plane,
  Stethoscope,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { chatAPI } from '../../services/api';
import { getTranslations } from '../../i18n/translations';

const PRODUCTS = [
  { id: 'motor', icon: Car, color: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70' },
  { id: 'life', icon: Heart, color: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70' },
  { id: 'health', icon: Stethoscope, color: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70' },
  { id: 'property', icon: Home, color: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70' },
  { id: 'travel', icon: Plane, color: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800/70' },
];

const QuotePage = ({ onBack, language = 'en', enabledProducts }) => {
  const t = getTranslations(language);
  const visibleProducts = PRODUCTS.filter((p) =>
    enabledProducts ? enabledProducts[p.id] !== false : true
  );
  const [step, setStep] = useState('select'); // select | questions | loading | quote | error
  const [flow, setFlow] = useState(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const [chatHistory, setChatHistory] = useState([]);
  const scrollRef = useRef(null);
  const quoteRef = useRef(null);

  useEffect(() => {
    if (step !== 'quote') {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [chatHistory, step]);

  useEffect(() => {
    if (step === 'quote' && quoteRef.current) {
      setTimeout(() => {
        quoteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }, [step]);

  const selectProduct = useCallback(
    async (productId) => {
      try {
        setError(null);
        setStep('loading');
        const flowData = await chatAPI.quote.start(productId, language);
        setFlow(flowData);
        setQuestionIndex(0);
        setAnswers({});
        setStep('questions');
        const productName = flowData.localized_name || flowData.name;
        const firstQuestionText =
          flowData.questions[0].localized_text || flowData.questions[0].text;
        setChatHistory([
          {
            role: 'bot',
            text: `${t.quote.introMessage} ${productName}.`,
          },
          { role: 'bot', text: firstQuestionText, questionId: flowData.questions[0].id },
        ]);
      } catch {
        setError(t.quote.loadError);
        setStep('error');
      }
    },
    [language, t]
  );

  const answerQuestion = useCallback(
    async (questionId, rawValue, displayLabel) => {
      const newAnswers = { ...answers, [questionId]: rawValue };
      setAnswers(newAnswers);

      const nextIndex = questionIndex + 1;
      const nextQuestion = flow.questions[nextIndex];

      setChatHistory((prev) => [
        ...prev,
        { role: 'user', text: displayLabel || rawValue },
      ]);

      if (nextQuestion) {
        setQuestionIndex(nextIndex);
        setChatHistory((prev) => [
          ...prev,
          {
            role: 'bot',
            text: nextQuestion.localized_text || nextQuestion.text,
            questionId: nextQuestion.id,
          },
        ]);
      } else {
        setStep('loading');
        try {
          const result = await chatAPI.quote.calculate(flow.flow_id, newAnswers, language);
          setQuote(result);
          setChatHistory((prev) => [
            ...prev,
            { role: 'bot', text: t.quote.readyMessage },
          ]);
          setStep('quote');
        } catch {
          setError(t.quote.calcError);
          setStep('error');
        }
      }
    },
    [answers, flow, language, questionIndex, t]
  );

  const goBack = useCallback(() => {
    if (step === 'quote' || step === 'error') {
      if (flow?.questions?.length) {
        setStep('questions');
        setQuestionIndex(flow.questions.length - 1);
        setChatHistory((prev) => prev.slice(0, -1));
      } else {
        setStep('select');
        setChatHistory([]);
      }
      return;
    }
    if (step === 'questions') {
      if (questionIndex > 0) {
        setQuestionIndex(questionIndex - 1);
        setChatHistory((prev) => prev.slice(0, -2));
      } else {
        setStep('select');
        setChatHistory([]);
      }
    }
  }, [step, flow, questionIndex]);

  return (
    <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950">
      {/* Sticky header */}
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 flex-shrink-0 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-awash-600 to-awash-900">
            <ShieldCheck className="h-4 w-4 text-white" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.quote.header}</h2>
        </div>
        <button
          type="button"
          onClick={onBack}
          aria-label={t.quote.backToChat}
          className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t.quote.backToChat}</span>
        </button>
      </div>

      {/* Scrollable content */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
        {step === 'select' && (
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-6 py-8 animate-fade-in">
            <Sparkles className="h-12 w-12 text-awash-500 dark:text-awash-400" aria-hidden="true" />
            <h3 className="text-center text-xl font-semibold text-slate-900 dark:text-slate-100 sm:text-2xl">
              {t.quote.title}
            </h3>
            <p className="max-w-md text-center text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {t.quote.subtitle}
            </p>
            {visibleProducts.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                No quote products are currently published. Please ask the assistant in chat for help.
              </div>
            ) : (
              <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {visibleProducts.map((product) => {
                  const Icon = product.icon;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => selectProduct(product.id)}
                      className={`flex flex-col items-center gap-3 rounded-2xl border px-4 py-6 text-sm font-medium transition hover:-translate-y-0.5 hover:shadow-card active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 ${product.color}`}
                    >
                      <Icon className="h-10 w-10" aria-hidden="true" />
                      <span className="text-center text-base">
                        {t.quote.products[product.id] || product.id}
                      </span>
                      <span className="text-xs opacity-70">{t.quote.insuranceLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {(step === 'questions' || step === 'loading' || step === 'quote' || step === 'error') && (
          <div className="mx-auto max-w-2xl space-y-3">
            {chatHistory.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-message-in`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    msg.role === 'user'
                      ? 'rounded-tr-sm bg-awash-700 text-white dark:bg-awash-600'
                      : 'rounded-tl-sm border border-slate-200 bg-white text-slate-700 shadow-soft dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}

            {step === 'loading' && (
              <div className="flex justify-start animate-message-in">
                <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3.5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex gap-1.5">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-awash-600 dark:bg-awash-400"
                        style={{ animationDelay: `${i * 0.15}s` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {step === 'questions' && (
              <QuestionInput
                question={flow.questions[questionIndex]}
                placeholder={t.quote.typeAnswer}
                onAnswer={(value, label) =>
                  answerQuestion(flow.questions[questionIndex].id, value, label)
                }
              />
            )}

            {step === 'quote' && quote && (
              <div ref={quoteRef}>
                <QuoteSummary
                  quote={quote}
                  onBack={() => {
                    setStep('select');
                    setFlow(null);
                    setQuote(null);
                    setChatHistory([]);
                  }}
                  t={t}
                />
              </div>
            )}

            {step === 'error' && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                {error}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom navigation */}
      {step !== 'select' && step !== 'quote' && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 flex-shrink-0 dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex max-w-2xl items-center justify-between">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 'loading'}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t.quote.back}
            </button>
            <p className="text-xs text-slate-400 dark:text-slate-500">
              {step === 'questions' && flow
                ? `${t.quote.questionProgress} ${questionIndex + 1} ${t.quote.of} ${flow.questions.length}`
                : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

/** Renders chip-based or text input for a question. */
const QuestionInput = ({ question, onAnswer, placeholder = 'Type your answer...' }) => {
  const [textValue, setTextValue] = useState('');

  const optionItems = question.localized_options?.length
    ? question.localized_options
    : (question.options || []).map((opt) => ({ value: opt, label: opt }));

  if (question.type === 'choice' && optionItems.length) {
    return (
      <div className="flex flex-wrap gap-2 pt-2 animate-message-in">
        {optionItems.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onAnswer(opt.value, opt.label)}
            className="rounded-full border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600 shadow-soft transition hover:-translate-y-0.5 hover:border-awash-300 hover:text-awash-700 hover:shadow-card active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-500 dark:hover:text-awash-300"
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = textValue.trim();
        if (trimmed) {
          onAnswer(trimmed, trimmed);
          setTextValue('');
        }
      }}
      className="flex items-center gap-2 pt-2 animate-message-in"
    >
      <input
        type="text"
        value={textValue}
        onChange={(e) => setTextValue(e.target.value)}
        placeholder={placeholder}
        className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-awash-400 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-awash-500 dark:focus:ring-awash-900/40"
      />
      <button
        type="submit"
        disabled={!textValue.trim()}
        className="flex h-10 w-10 items-center justify-center rounded-xl bg-awash-700 text-white transition hover:bg-awash-800 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-300 dark:bg-awash-600 dark:hover:bg-awash-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </form>
  );
};

/** Displays the final quote summary. */
const QuoteSummary = ({ quote, onBack, t }) => {
  const isTravel = quote.product_name === 'Travel Insurance';

  return (
    <div className="mt-3 rounded-2xl border border-awash-200 bg-gradient-to-br from-awash-50 to-white p-5 animate-message-in shadow-card dark:border-awash-800/70 dark:from-awash-950/60 dark:to-slate-900">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-awash-600 dark:text-awash-400" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.quote.yourQuote}</h3>
        </div>
        <span className="rounded-full bg-awash-100 px-2.5 py-0.5 text-xs font-medium text-awash-800 dark:bg-awash-900/60 dark:text-awash-200">
          {quote.localized_product_name || quote.product_name}
        </span>
      </div>

      <div className="mb-4 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
        {Object.entries(quote.answers).map(([key, value]) => (
          <div key={key} className="flex justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">
              {t.quote.fieldLabels?.[key] || key.replace(/_/g, ' ')}:
            </span>
            <span className="font-medium text-slate-700 dark:text-slate-200 text-right">{value}</span>
          </div>
        ))}
      </div>

      <div className="border-t border-awash-100 pt-4 dark:border-slate-800">
        {isTravel ? (
          <div className="text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.quote.totalPremium}</p>
            <p className="text-3xl font-bold text-awash-700 dark:text-awash-300">
              ETB {quote.premium_annual.toLocaleString()}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 text-center">
            <div className="rounded-xl bg-white p-3 shadow-soft dark:bg-slate-900 dark:border dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quote.monthly}</p>
              <p className="text-2xl font-bold text-awash-700 dark:text-awash-300">
                ETB {quote.premium_monthly.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl bg-white p-3 shadow-soft dark:bg-slate-900 dark:border dark:border-slate-800">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.quote.annual}</p>
              <p className="text-2xl font-bold text-awash-700 dark:text-awash-300">
                ETB {quote.premium_annual.toLocaleString()}
              </p>
            </div>
          </div>
        )}
      </div>

      <p className="mt-4 text-center text-xs text-slate-400 dark:text-slate-500">
        {quote.disclaimer || t.quote.disclaimer}
      </p>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <a
          href="tel:+251116185000"
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-awash-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-awash-800 active:scale-[0.97] dark:bg-awash-600 dark:hover:bg-awash-500"
        >
          {t.quote.contactProceed}
        </a>
        <button
          type="button"
          onClick={onBack}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600 transition hover:bg-slate-50 active:scale-[0.97] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {t.quote.anotherQuote}
        </button>
      </div>
    </div>
  );
};

export default QuotePage;
