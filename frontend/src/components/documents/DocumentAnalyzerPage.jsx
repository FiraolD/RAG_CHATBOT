import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { chatAPI } from '../../services/api';
import { getTranslations } from '../../i18n/translations';

const ACCEPTED_EXTENSIONS = '.pdf,.docx,.xlsx,.pptx,.txt,.csv';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso, locale) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(locale || undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const DocumentAnalyzerPage = ({ onBack, onDiscussInChat, language = 'en' }) => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [focusPrompt, setFocusPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [scanStepIdx, setScanStepIdx] = useState(0);
  const [error, setError] = useState('');
  const [activeDoc, setActiveDoc] = useState(null);
  const [activeTab, setActiveTab] = useState('overview'); // overview | schedule | exclusions | fields
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [qaInput, setQaInput] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaThread, setQaThread] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);
  const t = getTranslations(language);

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await chatAPI.documents.list();
      setHistory(res.documents || []);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    if (!analyzing) {
      setScanStepIdx(0);
      return undefined;
    }
    const timer = setInterval(() => {
      setScanStepIdx((prev) => (prev < 2 ? prev + 1 : prev));
    }, 1600);
    return () => clearInterval(timer);
  }, [analyzing]);

  const handleFilePick = (file) => {
    if (!file) return;
    setError('');
    setSelectedFile(file);
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!selectedFile || analyzing) return;
    setError('');
    setAnalyzing(true);
    setQaThread([]);

    try {
      const result = await chatAPI.documents.analyze(selectedFile, focusPrompt, language);
      setActiveDoc({
        ...result,
        canAsk: true,
      });
      setActiveTab(result.coverageSchedule?.length > 0 ? 'schedule' : 'overview');
      setSelectedFile(null);
      setFocusPrompt('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchHistory();
    } catch (err) {
      setError(err?.detail || err?.message || t.documents.errorAnalyze);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSelectHistory = (record) => {
    const data = record.structuredData || {};
    setActiveDoc({
      id: record.id,
      docId: null,
      canAsk: false,
      fileName: record.fileName,
      mimeType: record.mimeType,
      fileSize: record.fileSize,
      documentType: data.documentType || t.documents.savedDocument,
      summary: record.summary,
      policyOverview: data.policyOverview || {},
      coverageSchedule: Array.isArray(data.coverageSchedule) ? data.coverageSchedule : [],
      exclusionsAndConditions: Array.isArray(data.exclusionsAndConditions)
        ? data.exclusionsAndConditions
        : [],
      riskAndGapChecks: Array.isArray(data.riskAndGapChecks) ? data.riskAndGapChecks : [],
      keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
      extractedEntities: Array.isArray(data.extractedEntities) ? data.extractedEntities : [],
      recommendedActions: Array.isArray(data.recommendedActions) ? data.recommendedActions : [],
      createdAt: record.createdAt,
    });
    setActiveTab(data.coverageSchedule?.length > 0 ? 'schedule' : 'overview');
    setQaThread([]);
    setError('');
  };

  const askQuestionText = async (rawQuestion) => {
    const question = rawQuestion.trim();
    if (!question || !activeDoc?.docId || qaLoading) return;

    setQaLoading(true);
    setQaThread((prev) => [...prev, { role: 'user', text: question }]);
    setQaInput('');

    try {
      const res = await chatAPI.documents.ask(activeDoc.docId, question, language);
      setQaThread((prev) => [...prev, { role: 'assistant', text: res.answer }]);
    } catch (err) {
      setQaThread((prev) => [
        ...prev,
        { role: 'error', text: err?.detail || err?.message || t.documents.errorAsk },
      ]);
    } finally {
      setQaLoading(false);
    }
  };

  const handleAskQuestion = async (e) => {
    e.preventDefault();
    await askQuestionText(qaInput);
  };

  const handleDiscussInChat = () => {
    if (!activeDoc || !onDiscussInChat) return;
    const po = activeDoc.policyOverview || {};
    const details = [
      `${activeDoc.documentType} (${activeDoc.fileName})`,
      po.productLine ? `${t.documents.overviewLabels.productLine}: ${po.productLine}` : '',
      po.sumInsured ? `${t.documents.overviewLabels.sumInsured}: ${po.sumInsured}` : '',
      po.totalPremium ? `${t.documents.overviewLabels.totalPremium}: ${po.totalPremium}` : '',
      po.excessOrDeductible
        ? `${t.documents.overviewLabels.excess}: ${po.excessOrDeductible}`
        : '',
    ]
      .filter(Boolean)
      .join(' | ');
    onDiscussInChat(`${details}\n\n${activeDoc.summary}`);
  };

  const po = activeDoc?.policyOverview || {};
  const overviewFields = [
    { key: 'policyNumber', label: t.documents.overviewLabels.policyNumber, value: po.policyNumber, mono: true },
    { key: 'insurer', label: t.documents.overviewLabels.insurer, value: po.insurer },
    { key: 'insuredName', label: t.documents.overviewLabels.insuredName, value: po.insuredName },
    { key: 'productLine', label: t.documents.overviewLabels.productLine, value: po.productLine },
    { key: 'policyPeriod', label: t.documents.overviewLabels.policyPeriod, value: po.policyPeriod, mono: true },
    { key: 'sumInsured', label: t.documents.overviewLabels.sumInsured, value: po.sumInsured, mono: true },
    { key: 'totalPremium', label: t.documents.overviewLabels.totalPremium, value: po.totalPremium, mono: true },
    { key: 'excessOrDeductible', label: t.documents.overviewLabels.excess, value: po.excessOrDeductible, mono: true },
  ];

  return (
    <div className="chat-scroll h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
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
                {t.documents.title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{t.documents.subtitle}</p>
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_290px]">
          {/* Main Upload + Policy Schedule Breakdown */}
          <div className="min-w-0 space-y-5">
            <form
              onSubmit={handleAnalyze}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-soft sm:p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleFilePick(dropped);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                  dragOver
                    ? 'border-awash-500 bg-awash-50/70 dark:bg-awash-950/40'
                    : 'border-slate-200 bg-slate-50/70 hover:border-awash-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-awash-600 dark:hover:bg-slate-800/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  onChange={(e) => handleFilePick(e.target.files?.[0])}
                  className="sr-only"
                />
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-awash-700 dark:border-slate-700 dark:bg-slate-900 dark:text-awash-400">
                  <Upload className="h-5 w-5" aria-hidden="true" />
                </div>
                {selectedFile ? (
                  <div className="mt-3">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{selectedFile.name}</p>
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {formatBytes(selectedFile.size)} · {t.documents.replaceHint}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {t.documents.dropPrefix}{' '}
                      <span className="font-semibold text-awash-700 underline dark:text-awash-400">
                        {t.documents.browse}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">{t.documents.supported}</p>
                  </div>
                )}
              </div>

              {/* Preset scan focus choices for quick selection */}
              <div className="mt-3">
                <p className="mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {t.documents.focusPresetsLabel}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {t.documents.focusPresets.map((preset) => {
                    const selected = focusPrompt === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFocusPrompt(selected ? '' : preset)}
                        className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? 'border-awash-400 bg-awash-50 font-medium text-awash-900 dark:border-awash-600 dark:bg-awash-900/50 dark:text-awash-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  placeholder={t.documents.promptPlaceholder}
                  className="h-10 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-awash-500 dark:focus:bg-slate-900 dark:focus:ring-awash-900/40"
                />
                <button
                  type="submit"
                  disabled={!selectedFile || analyzing}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white whitespace-nowrap shadow-soft transition hover:bg-awash-900 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-awash-600 dark:hover:bg-awash-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>{t.documents.analyzing}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.documents.analyzeBtn}</span>
                    </>
                  )}
                </button>
              </div>

              {analyzing && (
                <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {t.documents.scanSteps.map((label, idx) => {
                    const active = idx === scanStepIdx;
                    const done = idx < scanStepIdx;
                    return (
                      <div
                        key={label}
                        className={`flex items-center gap-2 text-xs ${
                          done
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : active
                              ? 'font-medium text-awash-800 dark:text-awash-300'
                              : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {done ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : active ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                        ) : (
                          <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300 dark:border-slate-600" />
                        )}
                        <span>{label}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  {error}
                </div>
              )}
            </form>

            {activeDoc && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
                  {/* Unboxed Document Metadata Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-awash-800 dark:text-awash-300">
                          {activeDoc.documentType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatBytes(activeDoc.fileSize)}
                        </span>
                      </div>
                      <h2 className="mt-1 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                        {activeDoc.fileName}
                      </h2>
                    </div>

                    {onDiscussInChat && (
                      <button
                        type="button"
                        onClick={handleDiscussInChat}
                        className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:border-awash-300 hover:bg-awash-50 hover:text-awash-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:bg-slate-700 dark:hover:text-awash-200"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                        <span>{t.documents.discussInChat}</span>
                      </button>
                    )}
                  </div>

                  {/* Policy Schedule Key Figures Grid */}
                  <div className="mt-4 grid grid-cols-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/50 sm:grid-cols-4 sm:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                    {overviewFields.map((field) => (
                      <div key={field.key} className="p-3">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{field.label}</p>
                        <p
                          className={`mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 ${
                            field.mono ? 'font-mono tabular-nums' : ''
                          }`}
                        >
                          {field.value || (
                            <span className="font-normal text-slate-400 dark:text-slate-500">
                              {t.documents.overviewLabels.notSpecified}
                            </span>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Breakdown Section Tabs */}
                  <div className="mt-5 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
                    {[
                      { id: 'overview', label: t.documents.tabs.overview },
                      {
                        id: 'schedule',
                        label: `${t.documents.tabs.schedule}${
                          activeDoc.coverageSchedule?.length
                            ? ` (${activeDoc.coverageSchedule.length})`
                            : ''
                        }`,
                      },
                      {
                        id: 'exclusions',
                        label: `${t.documents.tabs.exclusions}${
                          activeDoc.exclusionsAndConditions?.length
                            ? ` (${activeDoc.exclusionsAndConditions.length})`
                            : ''
                        }`,
                      },
                      {
                        id: 'fields',
                        label: `${t.documents.tabs.fields}${
                          activeDoc.extractedEntities?.length
                            ? ` (${activeDoc.extractedEntities.length})`
                            : ''
                        }`,
                      },
                    ].map((tab) => {
                      const active = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`relative px-3 py-2 text-xs font-medium whitespace-nowrap transition ${
                            active
                              ? 'text-awash-800 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-awash-800 dark:text-awash-300 dark:after:bg-awash-400'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Tab 1: Overview, Risk Audit & Next Steps */}
                  {activeTab === 'overview' && (
                    <div className="mt-5 space-y-5">
                      <div>
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {t.documents.summary}
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                          {activeDoc.summary}
                        </p>
                      </div>

                      {activeDoc.riskAndGapChecks?.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800/60 dark:bg-amber-950/30">
                          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
                            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                            <span>{t.documents.riskAuditTitle}</span>
                          </h3>
                          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                            {activeDoc.riskAndGapChecks.map((check, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span aria-hidden="true" className="mt-1 text-amber-700 dark:text-amber-400">•</span>
                                <span>{check}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeDoc.keyPoints?.length > 0 && (
                        <div>
                          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {t.documents.keyFindings}
                          </h3>
                          <ul className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                            {activeDoc.keyPoints.map((point, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <CheckCircle2
                                  className="mt-0.5 h-4 w-4 shrink-0 text-awash-700 dark:text-awash-400"
                                  aria-hidden="true"
                                />
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeDoc.recommendedActions?.length > 0 && (
                        <div>
                          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            {t.documents.nextSteps}
                          </h3>
                          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                            {activeDoc.recommendedActions.map((act, idx) => (
                              <li key={idx}>{act}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 2: Itemized Policy Coverage Schedule Table */}
                  {activeTab === 'schedule' && (
                    <div className="mt-4">
                      {!activeDoc.coverageSchedule?.length ? (
                        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          {t.documents.noScheduleRows}
                        </p>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                              <tr className="border-b border-slate-200 dark:border-slate-800">
                                <th className="px-3 py-2.5 font-semibold">{t.documents.scheduleCols.item}</th>
                                <th className="px-3 py-2.5 font-semibold">{t.documents.scheduleCols.scope}</th>
                                <th className="px-3 py-2.5 text-right font-semibold">{t.documents.scheduleCols.limit}</th>
                                <th className="px-3 py-2.5 text-right font-semibold">{t.documents.scheduleCols.excess}</th>
                                <th className="px-3 py-2.5 text-right font-semibold">{t.documents.scheduleCols.premium}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {activeDoc.coverageSchedule.map((row, idx) => (
                                <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                  <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                                    {row.item}
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                                    {row.coveredPerilsOrScope || '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                    {row.limitOrSumInsured || '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                    {row.excessOrSubLimit || '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-awash-800 dark:text-awash-300">
                                    {row.premiumContribution || '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 3: Exclusions, Conditions & Warranties */}
                  {activeTab === 'exclusions' && (
                    <div className="mt-4">
                      {!activeDoc.exclusionsAndConditions?.length ? (
                        <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          {t.documents.noExclusions}
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                          {activeDoc.exclusionsAndConditions.map((item, idx) => {
                            const sev = item.severity || 'condition';
                            const labelText =
                              t.documents.severityLabels?.[sev] || sev;
                            const isExclusion = sev === 'exclusion';
                            return (
                              <div key={idx} className="flex items-start gap-3 p-3.5">
                                <ShieldAlert
                                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                                    isExclusion ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                      {item.title}
                                    </span>
                                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                                    <span
                                      className={`font-medium ${
                                        isExclusion ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                                      }`}
                                    >
                                      {labelText}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                                    {item.detail}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 4: All Extracted Structured Fields */}
                  {activeTab === 'fields' && (
                    <div className="mt-4">
                      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                            <tr className="border-b border-slate-200 dark:border-slate-800">
                              <th className="px-3 py-2 font-semibold">{t.documents.category}</th>
                              <th className="px-3 py-2 font-semibold">{t.documents.field}</th>
                              <th className="px-3 py-2 font-semibold">{t.documents.value}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(activeDoc.extractedEntities || []).map((item, idx) => (
                              <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                <td className="px-3 py-2 font-medium text-slate-500 dark:text-slate-400">
                                  {item.category}
                                </td>
                                <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                                  {item.label}
                                </td>
                                <td className="px-3 py-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                  {item.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                {/* Grounded Q&A */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {t.documents.qaTitle}
                  </h3>
                  {!activeDoc.canAsk ? (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      {t.documents.qaHistoryNotice}
                    </p>
                  ) : (
                    <>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {t.documents.qaSuggestions.map((sug) => (
                          <button
                            key={sug}
                            type="button"
                            disabled={qaLoading}
                            onClick={() => askQuestionText(sug)}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 transition hover:border-awash-300 hover:bg-awash-50 hover:text-awash-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:bg-slate-700 dark:hover:text-white"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>

                      {qaThread.length > 0 && (
                        <div className="mt-3 space-y-2.5">
                          {qaThread.map((msg, idx) => (
                            <div
                              key={idx}
                              className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                                msg.role === 'user'
                                  ? 'bg-awash-50 font-medium text-awash-900 dark:bg-awash-900/40 dark:text-awash-200'
                                  : msg.role === 'error'
                                    ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                    : 'border border-slate-100 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200'
                              }`}
                            >
                              {msg.text}
                            </div>
                          ))}
                        </div>
                      )}

                      <form onSubmit={handleAskQuestion} className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={qaInput}
                          onChange={(e) => setQaInput(e.target.value)}
                          placeholder={t.documents.qaPlaceholder}
                          className="h-10 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-awash-500 dark:focus:bg-slate-900 dark:focus:ring-awash-900/40"
                        />
                        <button
                          type="submit"
                          disabled={!qaInput.trim() || qaLoading}
                          className="flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white transition hover:bg-awash-900 disabled:bg-slate-200 disabled:text-slate-400 dark:bg-awash-600 dark:hover:bg-awash-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-600"
                        >
                          {qaLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{t.documents.ask}</span>
                        </button>
                      </form>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Saved Analysis History */}
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-soft dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {t.documents.savedTitle}
                </h2>
              </div>
              {loadingHistory && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400 dark:text-slate-500" aria-hidden="true" />
              )}
            </div>

            {history.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                {t.documents.savedEmpty}
              </p>
            ) : (
              <ul className="space-y-2">
                {history.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectHistory(item)}
                      className={`flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                        activeDoc?.id === item.id
                          ? 'border-awash-300 bg-awash-50/70 dark:border-awash-600 dark:bg-awash-900/40'
                          : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <FileText
                        className="mt-0.5 h-4 w-4 shrink-0 text-awash-700 dark:text-awash-400"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {item.fileName}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                          {formatBytes(item.fileSize)} · {formatDate(item.createdAt, t.locale)}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};

export default DocumentAnalyzerPage;
