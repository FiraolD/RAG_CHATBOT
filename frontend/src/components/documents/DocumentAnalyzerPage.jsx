import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import { chatAPI } from '../../services/api';
import { getTranslations } from '../../i18n/translations';

const ACCEPTED_EXTENSIONS = '.pdf,.docx,.xlsx,.pptx';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const DocumentAnalyzerPage = ({ onBack, language = 'en' }) => {
  const [selectedFile, setSelectedFile] = useState(null);
  const [focusPrompt, setFocusPrompt] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [activeDoc, setActiveDoc] = useState(null);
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
      setSelectedFile(null);
      setFocusPrompt('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchHistory();
    } catch (err) {
      setError(err?.detail || err?.message || 'Document analysis failed.');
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
      documentType: data.documentType || 'Saved Document',
      summary: record.summary,
      keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
      extractedEntities: Array.isArray(data.extractedEntities) ? data.extractedEntities : [],
      recommendedActions: Array.isArray(data.recommendedActions) ? data.recommendedActions : [],
      createdAt: record.createdAt,
    });
    setQaThread([]);
    setError('');
  };

  const handleAskQuestion = async (e) => {
    e.preventDefault();
    const question = qaInput.trim();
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
        { role: 'error', text: err?.detail || err?.message || 'Unable to answer question.' },
      ]);
    } finally {
      setQaLoading(false);
    }
  };

  return (
    <div className="chat-scroll h-full overflow-y-auto bg-slate-50">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-soft transition hover:bg-slate-50 hover:text-slate-900"
                aria-label={t.header.backToChat}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
                {t.documents.title}
              </h1>
              <p className="text-xs text-slate-500">{t.documents.subtitle}</p>
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          {/* Main Upload + Results Area */}
          <div className="space-y-5">
            <form
              onSubmit={handleAnalyze}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-soft sm:p-5"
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
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-7 text-center transition ${
                  dragOver
                    ? 'border-awash-500 bg-awash-50/70'
                    : 'border-slate-200 bg-slate-50/70 hover:border-awash-300 hover:bg-slate-50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  onChange={(e) => handleFilePick(e.target.files?.[0])}
                  className="sr-only"
                />
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-awash-700 shadow-soft">
                  <Upload className="h-5 w-5" aria-hidden="true" />
                </div>
                {selectedFile ? (
                  <div className="mt-3">
                    <p className="text-sm font-semibold text-slate-900">{selectedFile.name}</p>
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
                      {formatBytes(selectedFile.size)} · {t.documents.replaceHint}
                    </p>
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-sm font-medium text-slate-700">
                      {t.documents.dropPrefix}{' '}
                      <span className="text-awash-700 underline">{t.documents.browse}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{t.documents.supported}</p>
                  </div>
                )}
              </div>

              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  value={focusPrompt}
                  onChange={(e) => setFocusPrompt(e.target.value)}
                  placeholder={t.documents.promptPlaceholder}
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-awash-100"
                />
                <button
                  type="submit"
                  disabled={!selectedFile || analyzing}
                  className="flex items-center justify-center gap-2 rounded-lg bg-awash-800 px-4 py-2 text-xs font-semibold text-white shadow-soft transition hover:bg-awash-900 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>{t.documents.analyzing}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.documents.analyzeBtn}</span>
                    </>
                  )}
                </button>
              </div>

              {error && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}
            </form>

            {activeDoc && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <span className="inline-block rounded bg-awash-50 px-2 py-0.5 text-[11px] font-semibold text-awash-800">
                        {activeDoc.documentType}
                      </span>
                      <h2 className="mt-1.5 text-base font-semibold text-slate-900">
                        {activeDoc.fileName}
                      </h2>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {formatBytes(activeDoc.fileSize)}
                    </span>
                  </div>

                  <div className="mt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      {t.documents.summary}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                      {activeDoc.summary}
                    </p>
                  </div>

                  {activeDoc.keyPoints?.length > 0 && (
                    <div className="mt-5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {t.documents.keyFindings}
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                        {activeDoc.keyPoints.map((point, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircle2
                              className="mt-0.5 h-4 w-4 shrink-0 text-awash-700"
                              aria-hidden="true"
                            />
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeDoc.extractedEntities?.length > 0 && (
                    <div className="mt-5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {t.documents.extractedFields}
                      </h3>
                      <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="px-3 py-2 font-semibold">{t.documents.category}</th>
                              <th className="px-3 py-2 font-semibold">{t.documents.field}</th>
                              <th className="px-3 py-2 font-semibold">{t.documents.value}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeDoc.extractedEntities.map((item, idx) => (
                              <tr key={idx} className="hover:bg-slate-50/60">
                                <td className="px-3 py-2 font-medium text-slate-500">
                                  {item.category}
                                </td>
                                <td className="px-3 py-2 font-medium text-slate-800">
                                  {item.label}
                                </td>
                                <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                                  {item.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {activeDoc.recommendedActions?.length > 0 && (
                    <div className="mt-5">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        {t.documents.nextSteps}
                      </h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
                        {activeDoc.recommendedActions.map((act, idx) => (
                          <li key={idx}>{act}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Grounded Q&A */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-soft">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    {t.documents.qaTitle}
                  </h3>
                  {!activeDoc.canAsk ? (
                    <p className="mt-2 text-xs text-slate-500">
                      {t.documents.qaHistoryNotice}
                    </p>
                  ) : (
                    <>
                      <div className="mt-3 space-y-2.5">
                        {qaThread.map((msg, idx) => (
                          <div
                            key={idx}
                            className={`rounded-lg px-3 py-2 text-sm ${
                              msg.role === 'user'
                                ? 'bg-awash-50 font-medium text-awash-900'
                                : msg.role === 'error'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-slate-50 text-slate-800'
                            }`}
                          >
                            {msg.text}
                          </div>
                        ))}
                      </div>
                      <form onSubmit={handleAskQuestion} className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={qaInput}
                          onChange={(e) => setQaInput(e.target.value)}
                          placeholder={t.documents.qaPlaceholder}
                          className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-awash-100"
                        />
                        <button
                          type="submit"
                          disabled={!qaInput.trim() || qaLoading}
                          className="flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-awash-900 disabled:bg-slate-200 disabled:text-slate-400"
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
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-soft">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t.documents.savedTitle}
                </h2>
              </div>
              {loadingHistory && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden="true" />
              )}
            </div>

            {history.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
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
                          ? 'border-awash-300 bg-awash-50/70'
                          : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <FileText
                        className="mt-0.5 h-4 w-4 shrink-0 text-awash-700"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-800">
                          {item.fileName}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                          {formatBytes(item.fileSize)} · {formatDate(item.createdAt)}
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
