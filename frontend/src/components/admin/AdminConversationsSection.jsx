import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Trash2,
  MessageSquare,
  ThumbsUp,
  ThumbsDown,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const AdminConversationsSection = () => {
  const [subTab, setSubTab] = useState('conversations');
  const [conversations, setConversations] = useState([]);
  const [selectedConv, setSelectedConv] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(null);

  const [feedbackList, setFeedbackList] = useState([]);
  const [ratingFilter, setRatingFilter] = useState('all');
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await adminAPI.listConversations({ search: search.trim() || undefined });
      setConversations(res.conversations || []);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load conversations.' });
    } finally {
      setLoadingList(false);
    }
  }, [search]);

  const loadFeedback = useCallback(async () => {
    setLoadingFeedback(true);
    try {
      const res = await adminAPI.listFeedback({ ratingFilter });
      setFeedbackList(res.feedback || []);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load feedback.' });
    } finally {
      setLoadingFeedback(false);
    }
  }, [ratingFilter]);

  useEffect(() => {
    if (subTab === 'conversations') void loadConversations();
    else void loadFeedback();
  }, [subTab, loadConversations, loadFeedback]);

  const inspectConversation = async (sessionId) => {
    setLoadingDetail(true);
    try {
      const detail = await adminAPI.getConversation(sessionId);
      setSelectedConv(detail);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Could not open conversation.' });
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDeleteConversation = async (sessionId) => {
    try {
      await adminAPI.deleteConversation(sessionId);
      setConversations((prev) => prev.filter((c) => c.sessionId !== sessionId));
      if (selectedConv?.sessionId === sessionId) setSelectedConv(null);
      setConfirmDeleteSession(null);
      setStatusMsg({ type: 'success', text: 'Conversation transcript purged.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to delete conversation.' });
    }
  };

  const handleDeleteFeedback = async (id) => {
    try {
      await adminAPI.deleteFeedback(id);
      setFeedbackList((prev) => prev.filter((f) => f.id !== id));
      setStatusMsg({ type: 'success', text: 'Feedback record removed.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to delete feedback.' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Conversations & Feedback Moderation
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Inspect full customer chat transcripts, verify RAG citations used, and monitor satisfaction ratings.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:border dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSubTab('conversations')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
              subTab === 'conversations'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Conversations
          </button>
          <button
            type="button"
            onClick={() => setSubTab('feedback')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
              subTab === 'feedback'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            User Ratings
          </button>
        </div>
      </div>

      {statusMsg.text && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            statusMsg.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
          }`}
        >
          {statusMsg.type === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {subTab === 'conversations' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Session List */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search session title or ID..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                />
              </div>
            </div>

            <div className="chat-scroll max-h-[540px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {loadingList ? (
                <div className="space-y-2 p-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  ))}
                </div>
              ) : conversations.length === 0 ? (
                <p className="px-4 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                  No conversations recorded yet.
                </p>
              ) : (
                conversations.map((conv) => {
                  const active = selectedConv?.sessionId === conv.sessionId;
                  return (
                    <div
                      key={conv.sessionId}
                      className={`flex items-center justify-between gap-2 px-4 py-3 transition ${
                        active
                          ? 'bg-awash-50/70 dark:bg-awash-900/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => inspectConversation(conv.sessionId)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {conv.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {conv.messageCount} msgs · {conv.updatedAt.slice(0, 16).replace('T', ' ')}
                        </p>
                      </button>

                      {confirmDeleteSession === conv.sessionId ? (
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteConversation(conv.sessionId)}
                            className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSession(null)}
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300"
                          >
                            No
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSession(conv.sessionId)}
                          aria-label={`Delete session ${conv.title}`}
                          className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Transcript Viewer */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {selectedConv ? selectedConv.title : 'Transcript Inspector'}
                </h3>
                {selectedConv && (
                  <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    Session {selectedConv.sessionId}
                  </p>
                )}
              </div>
            </div>

            <div className="chat-scroll max-h-[540px] flex-1 space-y-3 overflow-y-auto p-5">
              {loadingDetail ? (
                <div className="space-y-3">
                  <div className="h-16 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                  <div className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                </div>
              ) : !selectedConv ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <MessageSquare className="h-7 w-7 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Select a session on the left to inspect user messages, AI answers, and cited sources.
                  </p>
                </div>
              ) : (
                selectedConv.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-3.5 text-xs ${
                      m.role === 'user'
                        ? 'border-awash-200 bg-awash-50/40 dark:border-awash-800/60 dark:bg-awash-950/40'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-sans font-semibold text-slate-800 dark:text-slate-200">
                        {m.role === 'user' ? 'Customer' : 'awashAI'}
                      </span>
                      <span className="tabular-nums">
                        {m.createdAt?.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">{m.content}</p>
                    {m.sources?.length > 0 && (
                      <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        Sources:{' '}
                        {m.sources
                          .map(
                            (s) =>
                              `${s.source} (${Math.round((s.score || 0) * 100)}%)`
                          )
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Response Ratings</h3>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:border dark:border-slate-800 dark:bg-slate-950">
              {[
                { id: 'all', label: 'All' },
                { id: 'positive', label: 'Helpful (4-5)' },
                { id: 'negative', label: 'Needs Review (1-2)' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRatingFilter(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    ratingFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loadingFeedback ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : feedbackList.length === 0 ? (
            <p className="px-5 py-10 text-center text-xs text-slate-400 dark:text-slate-500">
              No feedback entries match this filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Rating</th>
                    <th className="px-4 py-2.5">Session</th>
                    <th className="px-4 py-2.5">Comment</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {feedbackList.map((fb) => (
                    <tr key={fb.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            fb.rating >= 4
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {fb.rating >= 4 ? (
                            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span className="tabular-nums">{fb.rating}/5</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {fb.sessionId || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">
                        {fb.comment || 'No comment attached'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap dark:text-slate-500">
                        {fb.createdAt?.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteFeedback(fb.id)}
                          aria-label={`Delete feedback ${fb.id}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default AdminConversationsSection;
