import { useCallback, useEffect, useRef, useState } from 'react';
import { chatAPI, ApiError } from '../services/api';

const SESSION_KEY = 'awash_chat_session_id';
const CONVERSATIONS_KEY = 'awash_conversations_v1';
const ACTIVE_CONV_KEY = 'awash_active_conversation_id';

let messageCounter = 0;
const nextId = () => `msg-${Date.now()}-${++messageCounter}`;
const nextConvId = () => `conv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Map an ApiError into a UI-facing error descriptor. */
function classifyError(error) {
  if (error instanceof ApiError && error.isRateLimited) {
    return {
      type: 'rate-limit',
      retryAfter: error.retryAfter || 60,
      detail: error.detail,
    };
  }
  if (error instanceof ApiError && error.isUnavailable) {
    return { type: 'unavailable', detail: error.detail };
  }
  if (error instanceof ApiError && error.status === 403) {
    return { type: 'unauthorized', detail: error.detail };
  }
  return { type: 'network', detail: error?.detail || error?.message };
}

function serializeMessages(msgs) {
  return msgs.map((m) => ({
    ...m,
    streaming: false,
    timestamp: m.timestamp instanceof Date ? m.timestamp.toISOString() : m.timestamp,
  }));
}

function hydrateMessages(msgs = []) {
  return msgs.map((m) => ({
    ...m,
    streaming: false,
    timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
  }));
}

function loadStoredConversations() {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function deriveTitle(msgs) {
  const firstUser = msgs.find((m) => m.role === 'user' && m.content?.trim());
  if (!firstUser) return 'New inquiry';
  const text = firstUser.content.trim().replace(/\s+/g, ' ');
  return text.length > 46 ? `${text.slice(0, 46)}…` : text;
}

/**
 * Enterprise chat state: messages, streaming, session history,
 * regeneration, transcript export, and feedback.
 */
export function useChat(language = 'en') {
  const [conversations, setConversations] = useState(() => loadStoredConversations());
  const [activeConvId, setActiveConvId] = useState(
    () => sessionStorage.getItem(ACTIVE_CONV_KEY) || nextConvId()
  );
  const [messages, setMessages] = useState(() => {
    const activeId = sessionStorage.getItem(ACTIVE_CONV_KEY);
    if (!activeId) return [];
    const found = loadStoredConversations().find((c) => c.id === activeId);
    return found ? hydrateMessages(found.messages) : [];
  });
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState(null);
  const [rateLimitUntil, setRateLimitUntil] = useState(null);
  const [sessionId, setSessionId] = useState(
    () => sessionStorage.getItem(SESSION_KEY) || null
  );
  const sessionIdRef = useRef(sessionId);
  const activeConvIdRef = useRef(activeConvId);
  const languageRef = useRef(language);
  const abortRef = useRef(null);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
    if (sessionId) sessionStorage.setItem(SESSION_KEY, sessionId);
    else sessionStorage.removeItem(SESSION_KEY);
  }, [sessionId]);

  useEffect(() => {
    activeConvIdRef.current = activeConvId;
    if (activeConvId) sessionStorage.setItem(ACTIVE_CONV_KEY, activeConvId);
  }, [activeConvId]);

  // Persist completed messages into conversation history
  useEffect(() => {
    if (messages.length === 0) return;
    if (isStreaming) return;

    setConversations((prev) => {
      const currentId = activeConvIdRef.current;
      const entry = {
        id: currentId,
        sessionId: sessionIdRef.current,
        title: deriveTitle(messages),
        updatedAt: new Date().toISOString(),
        messageCount: messages.length,
        messages: serializeMessages(messages),
      };
      const filtered = prev.filter((c) => c.id !== currentId);
      const next = [entry, ...filtered].slice(0, 30);
      try {
        localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, [messages, isStreaming]);

  const patchMessage = useCallback((id, patch) => {
    setMessages((prev) =>
      prev.map((msg) => (msg.id === id ? { ...msg, ...patch } : msg))
    );
  }, []);

  const streamUserPrompt = useCallback(
    async (trimmed, baseMessages = null) => {
      setError(null);

      const userMessage = {
        id: nextId(),
        role: 'user',
        content: trimmed,
        timestamp: new Date(),
      };
      const botMessage = {
        id: nextId(),
        role: 'bot',
        content: '',
        timestamp: new Date(),
        sources: [],
        streaming: true,
        receivedTokens: false,
      };

      setMessages((prev) => [...(baseMessages ?? prev), userMessage, botMessage]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      await chatAPI.stream(
        trimmed,
        sessionIdRef.current,
        {
          onStart: (sid) => {
            if (sid) setSessionId(sid);
          },
          onSources: (sources) => {
            patchMessage(botMessage.id, { sources });
          },
          onToken: (token) => {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === botMessage.id
                  ? {
                      ...msg,
                      content: msg.content + token,
                      receivedTokens: true,
                    }
                  : msg
              )
            );
          },
          onEnd: () => {
            patchMessage(botMessage.id, { streaming: false });
          },
          onError: (apiError) => {
            const classified = classifyError(apiError);
            if (classified.type === 'rate-limit') {
              setRateLimitUntil(Date.now() + classified.retryAfter * 1000);
            }
            setMessages((prev) =>
              prev.flatMap((msg) => {
                if (msg.id !== botMessage.id) return [msg];
                if (msg.receivedTokens) {
                  return [{ ...msg, streaming: false, partial: true }];
                }
                return [];
              })
            );
            setError(classified);
          },
          onAbort: () => {
            setMessages((prev) =>
              prev.flatMap((msg) => {
                if (msg.id !== botMessage.id) return [msg];
                if (msg.receivedTokens) {
                  return [{ ...msg, streaming: false }];
                }
                return [];
              })
            );
          },
        },
        { signal: controller.signal, language: languageRef.current }
      );

      abortRef.current = null;
      setIsStreaming(false);
    },
    [patchMessage]
  );

  const send = useCallback(
    async (text) => {
      const trimmed = text.trim();
      if (!trimmed || isStreaming) return;
      await streamUserPrompt(trimmed);
    },
    [isStreaming, streamUserPrompt]
  );

  const regenerateLast = useCallback(async () => {
    if (isStreaming || messages.length === 0) return;
    let lastUserIndex = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex === -1) return;
    const prompt = messages[lastUserIndex].content;
    const prefix = messages.slice(0, lastUserIndex);
    await streamUserPrompt(prompt, prefix);
  }, [isStreaming, messages, streamUserPrompt]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const newConversation = useCallback(() => {
    if (isStreaming) abortRef.current?.abort();
    setMessages([]);
    setError(null);
    setSessionId(null);
    setActiveConvId(nextConvId());
    sessionStorage.removeItem(SESSION_KEY);
  }, [isStreaming]);

  const loadConversation = useCallback(
    async (convId) => {
      if (isStreaming) abortRef.current?.abort();
      const target = conversations.find((c) => c.id === convId);
      if (!target) return;
      setActiveConvId(target.id);
      setSessionId(target.sessionId || null);
      setError(null);

      if (target.messages && target.messages.length > 0) {
        setMessages(hydrateMessages(target.messages));
        return;
      }

      if (target.sessionId) {
        try {
          const res = await chatAPI.conversations.history(target.sessionId);
          const hydrated = (res.messages || []).map((m, idx) => ({
            id: m.id || `db-msg-${idx}`,
            role: m.role,
            content: m.content,
            sources: Array.isArray(m.sources) ? m.sources : [],
            timestamp: m.created_at ? new Date(m.created_at) : new Date(),
            streaming: false,
          }));
          setMessages(hydrated);
        } catch {
          setMessages([]);
        }
      } else {
        setMessages([]);
      }
    },
    [conversations, isStreaming]
  );

  const deleteConversation = useCallback((convId) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== convId);
      try {
        localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });

    if (activeConvIdRef.current === convId) {
      setMessages([]);
      setSessionId(null);
      setActiveConvId(nextConvId());
      setError(null);
    }
  }, []);

  const exportTranscript = useCallback(() => {
    if (messages.length === 0) return;
    const lines = [
      '# smart Insurance — AI Assistant Transcript',
      `Exported: ${new Date().toLocaleString()}`,
      '',
      ...messages.map((m) => {
        const speaker = m.role === 'user' ? 'Customer' : 'awashAI';
        const time = m.timestamp instanceof Date
          ? m.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : '';
        return `### ${speaker} (${time})\n${m.content}\n`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `smart-insurance-chat-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [messages]);

  const dismissError = useCallback(() => setError(null), []);

  const submitFeedback = useCallback(
    async (messageId, rating) => {
      patchMessage(messageId, { feedback: rating });
      try {
        await chatAPI.feedback({ sessionId: sessionIdRef.current, rating });
      } catch {
        patchMessage(messageId, { feedback: null });
      }
    },
    [patchMessage]
  );

  return {
    messages,
    conversations,
    activeConvId,
    sessionId,
    isStreaming,
    error,
    rateLimitUntil,
    send,
    regenerateLast,
    stopStreaming,
    newConversation,
    loadConversation,
    deleteConversation,
    exportTranscript,
    dismissError,
    submitFeedback,
  };
}

export default useChat;
