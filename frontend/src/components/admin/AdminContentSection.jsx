import React, { useCallback, useEffect, useState } from 'react';
import { Save, Plus, Trash2, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const AdminContentSection = () => {
  const [quoteConfig, setQuoteConfig] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [guideItems, setGuideItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingQuote, setSavingQuote] = useState(false);
  const [savingGuide, setSavingGuide] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const loadContent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminAPI.getContent();
      setQuoteConfig(res.quoteConfig);
      setCatalog(res.productsCatalog || []);
      setGuideItems(res.guideOverrides || []);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load content settings.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContent();
  }, [loadContent]);

  const handleSaveQuote = async (e) => {
    e.preventDefault();
    if (!quoteConfig) return;
    setSavingQuote(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.saveQuoteConfig(quoteConfig);
      setQuoteConfig(res.quoteConfig);
      setStatusMsg({ type: 'success', text: 'Quote products and ETB rate multipliers saved.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to save quote config.' });
    } finally {
      setSavingQuote(false);
    }
  };

  const handleSaveGuide = async (itemsToSave = guideItems) => {
    setSavingGuide(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.saveGuideContent(itemsToSave);
      setGuideItems(res.guideOverrides || []);
      setStatusMsg({
        type: 'success',
        text:
          itemsToSave.length === 0
            ? 'Terms Guide restored to built-in multilingual defaults.'
            : 'Custom Terms Guide entries published.',
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to save Terms Guide.' });
    } finally {
      setSavingGuide(false);
    }
  };

  const addGuideItem = () => {
    setGuideItems((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        term: '',
        meaning: '',
        example: '',
        prompt: '',
      },
    ]);
  };

  if (loading && !quoteConfig) {
    return <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Products, Pricing & Terms Guide Content
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Enable or adjust quote calculator lines and manage custom plain-language glossary terms shown to customers.
        </p>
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

      {/* Quote Products & Multipliers */}
      {quoteConfig && (
        <form onSubmit={handleSaveQuote} className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Quote Estimator Products & Tariff Multipliers</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Toggle individual insurance lines and apply underwriting rate factors (0.50x to 2.50x).
              </p>
            </div>
            <button
              type="submit"
              disabled={savingQuote}
              className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingQuote ? 'Saving...' : 'Save Quote Settings'}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                <tr>
                  <th className="px-5 py-2.5">Insurance Product</th>
                  <th className="px-4 py-2.5 text-center">Questions</th>
                  <th className="px-4 py-2.5 text-center">Public Availability</th>
                  <th className="px-5 py-2.5 text-right">Tariff Multiplier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {catalog.map((prod) => {
                  const id = prod.flow_id;
                  const enabled = quoteConfig.enabledProducts?.[id] !== false;
                  const mult = quoteConfig.multipliers?.[id] ?? 1;
                  return (
                    <tr key={id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3 font-semibold text-slate-800 dark:text-slate-200">{prod.name}</td>
                      <td className="px-4 py-3 text-center font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {prod.questionCount}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={enabled}
                          aria-label={`Enable ${prod.name}`}
                          onChange={(e) =>
                            setQuoteConfig((prev) => ({
                              ...prev,
                              enabledProducts: {
                                ...prev.enabledProducts,
                                [id]: e.target.checked,
                              },
                            }))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-awash-800 focus:ring-awash-500 dark:border-slate-600 dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <input
                          type="number"
                          step="0.05"
                          min="0.5"
                          max="2.5"
                          value={mult}
                          aria-label={`Multiplier for ${prod.name}`}
                          onChange={(e) =>
                            setQuoteConfig((prev) => ({
                              ...prev,
                              multipliers: {
                                ...prev.multipliers,
                                [id]: Number(e.target.value) || 1,
                              },
                            }))
                          }
                          className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="border-t border-slate-200 p-5 dark:border-slate-800">
            <label htmlFor="quote-disclaimer" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Custom Quote Disclaimer Override (leave empty to use localized default)
            </label>
            <input
              id="quote-disclaimer"
              type="text"
              value={quoteConfig.customDisclaimer || ''}
              onChange={(e) =>
                setQuoteConfig((prev) => ({ ...prev, customDisclaimer: e.target.value }))
              }
              placeholder="Indicative estimate in ETB. Final premium depends on inspection..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
        </form>
      )}

      {/* Custom Terms Guide Entries */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Terms Guide Additional Glossary Entries</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add supplementary Ethiopian insurance explanations displayed alongside the built-in glossary.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {guideItems.length > 0 && (
              <button
                type="button"
                onClick={() => handleSaveGuide([])}
                disabled={savingGuide}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear Custom Items</span>
              </button>
            )}
            <button
              type="button"
              onClick={addGuideItem}
              className="inline-flex items-center gap-1.5 rounded-lg border border-awash-200 bg-awash-50 px-3 py-2 text-xs font-semibold text-awash-800 whitespace-nowrap hover:bg-awash-100 dark:border-awash-700 dark:bg-awash-900/50 dark:text-awash-200 dark:hover:bg-awash-900/80"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Term</span>
            </button>
            <button
              type="button"
              onClick={() => handleSaveGuide(guideItems)}
              disabled={savingGuide}
              className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingGuide ? 'Saving...' : 'Save Glossary'}</span>
            </button>
          </div>
        </div>

        <div className="p-5">
          {guideItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
              Using built-in localized EN/AM/OM insurance glossary. Click &ldquo;Add Term&rdquo; above to append custom company explanations.
            </p>
          ) : (
            <div className="space-y-4">
              {guideItems.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Term #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setGuideItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove term ${idx + 1}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={item.term}
                      onChange={(e) =>
                        setGuideItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, term: e.target.value } : x))
                        )
                      }
                      placeholder="Term title (e.g., Constructive Total Loss)"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                    <input
                      type="text"
                      value={item.prompt}
                      onChange={(e) =>
                        setGuideItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, prompt: e.target.value } : x))
                        )
                      }
                      placeholder="One-click chat prompt when clicked"
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={item.meaning}
                    onChange={(e) =>
                      setGuideItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, meaning: e.target.value } : x))
                      )
                    }
                    placeholder="Plain-language meaning..."
                    className="mt-2.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <input
                    type="text"
                    value={item.example}
                    onChange={(e) =>
                      setGuideItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, example: e.target.value } : x))
                      )
                    }
                    placeholder="Everyday ETB example (optional)"
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default AdminContentSection;
