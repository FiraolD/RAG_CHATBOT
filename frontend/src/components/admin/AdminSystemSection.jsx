import React, { useCallback, useEffect, useState } from 'react';
import {
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Cpu,
  ShieldCheck,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const AdminSystemSection = () => {
  const [aiConfig, setAiConfig] = useState(null);
  const [sysInfo, setSysInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const loadSystem = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminAPI.getSystem();
      setAiConfig(res.aiConfig);
      setSysInfo({
        llm: res.llm,
        rag: res.rag,
        secretPresence: res.secretPresence || {},
        runtime: res.runtime || {},
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load system parameters.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSystem();
  }, [loadSystem]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!aiConfig) return;
    setSaving(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.saveSystem(aiConfig);
      setAiConfig(res.aiConfig);
      setStatusMsg({
        type: 'success',
        text: 'System AI, rate-limiting, guardrail, and support channel settings saved.',
      });
      await loadSystem();
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Could not save system configuration.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading && !aiConfig) {
    return <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            System, AI & Infrastructure Administration
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure LLM routing, RAG retrieval depth, request rate limits, compliance guardrails, and support channels.
          </p>
        </div>
        <button
          type="button"
          onClick={loadSystem}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh Runtime</span>
        </button>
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

      {/* Runtime & Provider Read-Only Summary */}
      {sysInfo && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Cpu className="h-4 w-4 text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <h3>Active Provider & Process Telemetry</h3>
            </div>
            <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Resolved Primary Provider</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {sysInfo.llm?.configured
                    ? `${sysInfo.llm.primary} · ${sysInfo.llm.model}`
                    : 'Not configured'}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Vector & BM25+ Index</span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {sysInfo.rag?.doc_count ?? 0} docs · {sysInfo.rag?.embedded_count ?? 0} embeddings
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Runtime Memory (RSS / Heap)</span>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {sysInfo.runtime?.rssMb ?? 0} MB / {sysInfo.runtime?.heapUsedMb ?? 0} MB
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Server Process</span>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {sysInfo.runtime?.nodeVersion || 'Node'} · uptime {sysInfo.runtime?.uptimeSeconds ?? 0}s
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <h3>Configured Environment Secrets</h3>
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Boolean presence only — secret credentials are never transmitted to browser clients.
            </p>
            <div className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {Object.entries(sysInfo.secretPresence).map(([key, isSet]) => (
                <div key={key} className="flex items-center justify-between py-2">
                  <span className="font-mono text-slate-700 dark:text-slate-300">{key}</span>
                  <span
                    className={`font-mono font-semibold ${
                      isSet
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {isSet ? 'CONFIGURED' : 'NOT SET'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Editable AI, Guardrails & Support Form */}
      {aiConfig && (
        <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI Generation, Throttling & Official Contact Settings
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Persisted to PostgreSQL and applied immediately to new chat & quote requests.
              </p>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save System Config'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
            {/* AI & Rate Limit Parameters */}
            <div className="space-y-4">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">AI & Retrieval Parameters</p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sys-provider" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Preferred LLM Provider
                  </label>
                  <select
                    id="sys-provider"
                    value={aiConfig.preferredProvider}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, preferredProvider: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="auto">Auto (Configured Priority)</option>
                    <option value="gemini">Gemini</option>
                    <option value="groq">Groq</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="sys-temp" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Temperature (0.0 – 1.0)
                  </label>
                  <input
                    id="sys-temp"
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={aiConfig.temperature}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, temperature: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-topk" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    RAG Retrieval TOP_K (1 – 12)
                  </label>
                  <input
                    id="sys-topk"
                    type="number"
                    min="1"
                    max="12"
                    value={aiConfig.topK}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, topK: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-mem" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Memory Window Turns (2 – 20)
                  </label>
                  <input
                    id="sys-mem"
                    type="number"
                    min="2"
                    max="20"
                    value={aiConfig.memoryWindow}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, memoryWindow: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-rate-chat" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Chat Rate Limit (req/min)
                  </label>
                  <input
                    id="sys-rate-chat"
                    type="number"
                    min="5"
                    max="300"
                    value={aiConfig.rateLimitChat}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, rateLimitChat: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-rate-def" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Default API Rate Limit (req/min)
                  </label>
                  <input
                    id="sys-rate-def"
                    type="number"
                    min="10"
                    max="600"
                    value={aiConfig.rateLimitDefault}
                    onChange={(e) =>
                      setAiConfig((prev) => ({
                        ...prev,
                        rateLimitDefault: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="sys-maxlen" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Max Customer Message Characters (200 – 12000)
                  </label>
                  <input
                    id="sys-maxlen"
                    type="number"
                    min="200"
                    max="12000"
                    value={aiConfig.maxMessageLength}
                    onChange={(e) =>
                      setAiConfig((prev) => ({
                        ...prev,
                        maxMessageLength: Number(e.target.value),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sys-guardrails" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Custom Compliance Guardrails (appended to system instructions)
                </label>
                <textarea
                  id="sys-guardrails"
                  rows={3}
                  value={aiConfig.customGuardrails || ''}
                  onChange={(e) =>
                    setAiConfig((prev) => ({ ...prev, customGuardrails: e.target.value }))
                  }
                  placeholder="Optional additional rules, e.g., always remind customers of original police report requirements for motor theft claims..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            {/* Official Contact Channels */}
            <div className="space-y-4">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Official Customer Support Channels</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Displayed across the sidebar, footer, maintenance view, and AI fallback prompts.
              </p>

              <div className="space-y-3">
                <div>
                  <label htmlFor="sys-phone" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    24/7 Emergency & Claims Hotline
                  </label>
                  <input
                    id="sys-phone"
                    type="text"
                    value={aiConfig.supportPhone || ''}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, supportPhone: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-email" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Support Email Address
                  </label>
                  <input
                    id="sys-email"
                    type="email"
                    value={aiConfig.supportEmail || ''}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, supportEmail: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-address" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Head Office Location
                  </label>
                  <input
                    id="sys-address"
                    type="text"
                    value={aiConfig.headOfficeAddress || ''}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, headOfficeAddress: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="sys-hours" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Branch Business Hours
                  </label>
                  <input
                    id="sys-hours"
                    type="text"
                    value={aiConfig.businessHours || ''}
                    onChange={(e) =>
                      setAiConfig((prev) => ({ ...prev, businessHours: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};

export default AdminSystemSection;
