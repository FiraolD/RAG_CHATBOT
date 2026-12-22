import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';
import AdminBranchMapPicker from './AdminBranchMapPicker';

const CATEGORY_OPTIONS = [
  { id: 'addisababa', label: 'Addis Ababa Branch' },
  { id: 'regional', label: 'Regional Branch' },
  { id: 'contact', label: 'Contact Office' },
];

function formatCategoryBadge(cat) {
  if (cat === 'addisababa') return 'Addis Ababa';
  if (cat === 'regional') return 'Regional';
  if (cat === 'contact') return 'Contact Office';
  return cat;
}

function parseListInput(text) {
  return String(text || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const AdminBranchesSection = () => {
  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [pinFilter, setPinFilter] = useState('all'); // all | pinned | auto

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Modal editor state: mode = 'create' | 'edit' | 'headOffice' | null
  const [editorMode, setEditorMode] = useState(null);
  const [editingId, setEditingId] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: 'addisababa',
    location: '',
    manager: '',
    phonesText: '',
    emailsText: '',
    lat: '',
    lng: '',
    placeId: '',
    formattedAddress: '',
  });

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminAPI.listBranches();
      setDirectory(data);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load branch directory.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const counts = directory?.counts || {
    all: 0,
    addisababa: 0,
    regional: 0,
    contact: 0,
    pinned: 0,
  };

  const headOffice = directory?.headOffice;

  const filteredBranches = useMemo(() => {
    const list = directory?.branches || [];
    const q = search.trim().toLowerCase();
    return list.filter((b) => {
      if (categoryFilter !== 'all' && b.category !== categoryFilter) return false;
      const isPinned = typeof b.lat === 'number' && typeof b.lng === 'number';
      if (pinFilter === 'pinned' && !isPinned) return false;
      if (pinFilter === 'auto' && isPinned) return false;
      if (!q) return true;
      const hay = [
        b.name,
        b.location,
        b.manager,
        ...(b.phones || []),
        ...(b.emails || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [directory, search, categoryFilter, pinFilter]);

  const openCreateModal = () => {
    setEditorMode('create');
    setEditingId('');
    setForm({
      name: '',
      category: 'addisababa',
      location: '',
      manager: '',
      phonesText: '',
      emailsText: '',
      lat: '',
      lng: '',
      placeId: '',
      formattedAddress: '',
    });
  };

  const openEditBranchModal = (branch) => {
    setEditorMode('edit');
    setEditingId(branch.id);
    setForm({
      name: branch.name || '',
      category: branch.category || 'addisababa',
      location: branch.location || '',
      manager: branch.manager || '',
      phonesText: (branch.phones || []).join(', '),
      emailsText: (branch.emails || []).join(', '),
      lat: typeof branch.lat === 'number' ? String(branch.lat) : '',
      lng: typeof branch.lng === 'number' ? String(branch.lng) : '',
      placeId: branch.placeId || '',
      formattedAddress: branch.formattedAddress || '',
    });
  };

  const openHeadOfficeModal = () => {
    if (!headOffice) return;
    setEditorMode('headOffice');
    setEditingId('head-office');
    setForm({
      name: headOffice.name || 'Awash Insurance S.C. Head Office',
      category: 'addisababa',
      location: headOffice.address || '',
      manager: '',
      phonesText: (headOffice.phones || []).join(', '),
      emailsText: (headOffice.emails || []).join(', '),
      lat: typeof headOffice.lat === 'number' ? String(headOffice.lat) : '',
      lng: typeof headOffice.lng === 'number' ? String(headOffice.lng) : '',
      placeId: headOffice.placeId || '',
      formattedAddress: headOffice.formattedAddress || '',
    });
  };

  const closeEditorModal = () => {
    setEditorMode(null);
    setEditingId('');
  };

  const parsedLat = form.lat !== '' && Number.isFinite(Number(form.lat)) ? Number(form.lat) : null;
  const parsedLng = form.lng !== '' && Number.isFinite(Number(form.lng)) ? Number(form.lng) : null;

  const handlePickLocation = useCallback(({ lat, lng, placeId, formattedAddress }) => {
    setForm((prev) => ({
      ...prev,
      lat: lat != null ? String(lat) : '',
      lng: lng != null ? String(lng) : '',
      placeId: placeId || prev.placeId || '',
      formattedAddress: formattedAddress || prev.formattedAddress || '',
    }));
  }, []);

  const handleUseFormattedAddress = useCallback((addr) => {
    if (!addr) return;
    setForm((prev) => ({ ...prev, location: addr }));
  }, []);

  const handleClearPin = () => {
    setForm((prev) => ({
      ...prev,
      lat: '',
      lng: '',
      placeId: '',
      formattedAddress: '',
    }));
  };

  const handleSaveEditor = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setStatusMsg({ type: 'error', text: 'Branch name is required.' });
      return;
    }

    const latTrimmed = form.lat.trim();
    const lngTrimmed = form.lng.trim();
    const hasLat = latTrimmed !== '';
    const hasLng = lngTrimmed !== '';

    if (hasLat !== hasLng) {
      setStatusMsg({
        type: 'error',
        text: 'Please provide both Latitude and Longitude, or click "Clear Pin" to use automatic map search.',
      });
      return;
    }

    let latVal = null;
    let lngVal = null;
    if (hasLat && hasLng) {
      latVal = Number(latTrimmed);
      lngVal = Number(lngTrimmed);
      if (
        !Number.isFinite(latVal) ||
        !Number.isFinite(lngVal) ||
        latVal < -90 ||
        latVal > 90 ||
        lngVal < -180 ||
        lngVal > 180
      ) {
        setStatusMsg({
          type: 'error',
          text: 'Coordinates must be valid numbers (Latitude -90..90, Longitude -180..180).',
        });
        return;
      }
    }

    setSaving(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const phones = parseListInput(form.phonesText);
      const emails = parseListInput(form.emailsText);

      if (editorMode === 'headOffice') {
        const res = await adminAPI.updateHeadOffice({
          name: form.name.trim(),
          address: form.location.trim(),
          phones,
          emails,
          lat: latVal,
          lng: lngVal,
          placeId: latVal != null ? form.placeId : '',
          formattedAddress: latVal != null ? form.formattedAddress : '',
          clearPin: latVal === null,
        });
        setDirectory(res.directory);
        setStatusMsg({ type: 'success', text: 'Head Office address and map pin saved.' });
      } else if (editorMode === 'create') {
        const res = await adminAPI.createBranch({
          name: form.name.trim(),
          category: form.category,
          location: form.location.trim(),
          manager: form.manager.trim(),
          phones,
          emails,
          lat: latVal,
          lng: lngVal,
          placeId: latVal != null ? form.placeId : '',
          formattedAddress: latVal != null ? form.formattedAddress : '',
        });
        setDirectory(res.directory);
        setStatusMsg({
          type: 'success',
          text: `Added branch "${res.branch.name}"${res.branch.lat != null ? ' with exact map pin' : ''}.`,
        });
      } else if (editorMode === 'edit' && editingId) {
        const res = await adminAPI.updateBranch(editingId, {
          name: form.name.trim(),
          category: form.category,
          location: form.location.trim(),
          manager: form.manager.trim(),
          phones,
          emails,
          lat: latVal,
          lng: lngVal,
          placeId: latVal != null ? form.placeId : '',
          formattedAddress: latVal != null ? form.formattedAddress : '',
          clearPin: latVal === null,
        });
        setDirectory(res.directory);
        setStatusMsg({
          type: 'success',
          text: `Updated "${res.branch.name}" — customer directory, chatbot answers, and map updated.`,
        });
      }

      closeEditorModal();
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to save branch information.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBranch = async (id) => {
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.deleteBranch(id);
      setDirectory(res.directory);
      setConfirmDeleteId(null);
      setStatusMsg({ type: 'success', text: 'Branch removed from directory.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to delete branch.' });
    }
  };

  const handleResetDirectory = async () => {
    setResetting(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.resetBranches();
      setDirectory(res);
      setConfirmReset(false);
      setStatusMsg({
        type: 'success',
        text: `Restored official baseline (${res.counts?.all ?? 0} branches).`,
      });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to reset branch directory.' });
    } finally {
      setResetting(false);
    }
  };

  if (loading && !directory) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Branch Directory & Map Locations
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Keep branch buildings, addresses, managers, contacts, and exact Google Map pins up to date. Changes apply live to the chatbot and Branch Map.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {confirmReset ? (
            <div className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs dark:border-amber-800 dark:bg-amber-950/60">
              <span className="font-medium text-amber-900 dark:text-amber-200">
                Restore baseline?
              </span>
              <button
                type="button"
                disabled={resetting}
                onClick={handleResetDirectory}
                className="rounded bg-amber-700 px-2 py-0.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {resetting ? 'Restoring...' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded px-2 py-0.5 font-medium text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore Official List</span>
            </button>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Branch</span>
          </button>
        </div>
      </div>

      {statusMsg.text && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            statusMsg.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{statusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMsg({ type: '', text: '' })}
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: 'Total Branches', value: counts.all },
          { label: 'Addis Ababa', value: counts.addisababa },
          { label: 'Regional', value: counts.regional },
          { label: 'Contact Offices', value: counts.contact },
          { label: 'Exact Map Pins', value: counts.pinned ?? 0 },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Head Office Configuration Card */}
      {headOffice && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-awash-900 text-white dark:bg-awash-700">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {headOffice.name}
                </h3>
                {typeof headOffice.lat === 'number' && typeof headOffice.lng === 'number' ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <MapPin className="h-3 w-3" aria-hidden="true" />
                    Pinned {headOffice.lat.toFixed(4)}, {headOffice.lng.toFixed(4)}
                  </span>
                ) : (
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                    Auto-located via Google Search
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{headOffice.address}</p>
              <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {(headOffice.phones || []).join(' · ')}
                {headOffice.emails?.length ? ` · ${headOffice.emails.join(', ')}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openHeadOfficeModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-awash-300 hover:bg-awash-50 hover:text-awash-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-awash-600"
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit & Pin Head Office</span>
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {[
              { id: 'all', label: 'All' },
              { id: 'addisababa', label: 'Addis Ababa' },
              { id: 'regional', label: 'Regional' },
              { id: 'contact', label: 'Contact Offices' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  categoryFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-soft dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={pinFilter}
            onChange={(e) => setPinFilter(e.target.value)}
            aria-label="Filter by map pin status"
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All Pin States</option>
            <option value="pinned">Pinned Coordinates Only</option>
            <option value="auto">Auto-located Only</option>
          </select>
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search branch, building, manager..."
            aria-label="Search branches"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Branches Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="px-4 py-3">Branch & Building / Location</th>
                <th className="px-4 py-3">Manager & Contacts</th>
                <th className="px-4 py-3">Map Location Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredBranches.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    No branches match your current filters.
                  </td>
                </tr>
              ) : (
                filteredBranches.map((branch) => {
                  const isPinned = typeof branch.lat === 'number' && typeof branch.lng === 'number';
                  return (
                    <tr
                      key={branch.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="max-w-xs px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {branch.name}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {formatCategoryBadge(branch.category)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-300">
                          {branch.location || 'No building description set'}
                        </p>
                      </td>

                      <td className="px-4 py-3 align-top">
                        {branch.manager && (
                          <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span>{branch.manager}</span>
                          </p>
                        )}
                        {branch.phones?.length > 0 && (
                          <p className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{branch.phones.join(', ')}</span>
                          </p>
                        )}
                        {branch.emails?.length > 0 && (
                          <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{branch.emails.join(', ')}</span>
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        {isPinned ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <MapPin className="h-3 w-3" aria-hidden="true" />
                              Pinned
                            </span>
                            <p className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {branch.lat.toFixed(5)}, {branch.lng.toFixed(5)}
                            </p>
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            Auto (Google Search)
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditBranchModal(branch)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-awash-300 hover:bg-awash-50 hover:text-awash-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-awash-600"
                          >
                            <MapPin className="h-3.5 w-3.5 text-awash-700 dark:text-awash-400" aria-hidden="true" />
                            <span>Edit / Pin</span>
                          </button>

                          {confirmDeleteId === branch.id ? (
                            <div className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/60">
                              <button
                                type="button"
                                onClick={() => handleDeleteBranch(branch.id)}
                                className="font-semibold text-red-700 hover:underline dark:text-red-300"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:text-slate-800 dark:text-slate-400"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(branch.id)}
                              aria-label={`Delete ${branch.name}`}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-900 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Editor with Interactive Google Map Location Picker */}
      {editorMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="branch-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-6"
        >
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div>
                <h3
                  id="branch-editor-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {editorMode === 'headOffice'
                    ? 'Edit & Pin Head Office'
                    : editorMode === 'create'
                      ? 'Add New Branch & Set Map Location'
                      : `Edit Branch: ${form.name || editingId}`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update branch contact info and search or click directly on Google Maps to lock the exact building location.
                </p>
              </div>
              <button
                type="button"
                onClick={closeEditorModal}
                aria-label="Close branch editor"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body */}
            <form
              onSubmit={handleSaveEditor}
              className="chat-scroll grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12"
            >
              {/* Left Form Fields */}
              <div className="space-y-3.5 lg:col-span-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {editorMode === 'headOffice' ? 'Head Office Name *' : 'Branch Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Bole Medhanialem Branch"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                {editorMode !== 'headOffice' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Region / Category
                    </label>
                    <select
                      value={form.category}
                      onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Building & Street Address
                  </label>
                  <textarea
                    rows={2}
                    value={form.location}
                    onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                    placeholder="e.g. Bole Road, Abyssinia Real Estate Bldg. 1st floor"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                {editorMode !== 'headOffice' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Branch Manager Name
                    </label>
                    <input
                      type="text"
                      value={form.manager}
                      onChange={(e) => setForm((p) => ({ ...p, manager: e.target.value }))}
                      placeholder="e.g. Mr. Belete Getachew"
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Phone Numbers (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.phonesText}
                      onChange={(e) => setForm((p) => ({ ...p, phonesText: e.target.value }))}
                      placeholder="+251 11 557 0001, +251 91..."
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Emails (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={form.emailsText}
                      onChange={(e) => setForm((p) => ({ ...p, emailsText: e.target.value }))}
                      placeholder="branch@awashinsurance.com"
                      className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* Exact Map Coordinates */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Exact Map Coordinates
                    </span>
                    {(form.lat || form.lng) && (
                      <button
                        type="button"
                        onClick={handleClearPin}
                        className="text-[11px] font-medium text-red-600 hover:underline dark:text-red-400"
                      >
                        Clear Pin (Auto Search)
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Latitude
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={form.lat}
                        onChange={(e) => setForm((p) => ({ ...p, lat: e.target.value }))}
                        placeholder="e.g. 9.019200"
                        className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Longitude
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={form.lng}
                        onChange={(e) => setForm((p) => ({ ...p, lng: e.target.value }))}
                        placeholder="e.g. 38.752500"
                        className="mt-0.5 h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Interactive Google Map Picker */}
              <div className="space-y-3 lg:col-span-7">
                <AdminBranchMapPicker
                  lat={parsedLat}
                  lng={parsedLng}
                  branchName={form.name}
                  initialQuery={
                    form.location
                      ? `${form.name ? `${form.name}, ` : ''}${form.location}`
                      : form.name
                  }
                  onPickLocation={handlePickLocation}
                  onUseFormattedAddress={handleUseFormattedAddress}
                />

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeEditorModal}
                    className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white transition hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Save Branch Location'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminBranchesSection;
