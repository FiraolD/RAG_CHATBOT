import React, { useCallback, useEffect, useState } from 'react';
import {
  Save,
  UserPlus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Power,
} from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const PAGE_ITEMS = [
  { id: 'chat', label: 'AI Assistant', desc: 'Main streaming Q&A chat and quick-action prompts.' },
  { id: 'quote', label: 'Quote Tool', desc: 'Interactive ETB premium estimator across insurance classes.' },
  { id: 'documents', label: 'Policy Scan', desc: 'PDF/DOCX/XLSX policy schedule analyzer and grounded Q&A.' },
  { id: 'guide', label: 'Terms Guide', desc: 'Plain-language Ethiopian insurance glossary.' },
  { id: 'branches', label: 'Branch Locations', desc: 'Searchable Addis Ababa & Regional directory with branch managers.' },
];

const LANG_ITEMS = [
  { id: 'en', label: 'English (EN)' },
  { id: 'am', label: 'አማርኛ (AM)' },
  { id: 'om', label: 'Afaan Oromoo (OM)' },
];

const PERMISSION_LABELS = {
  overview: 'Overview',
  pages_access: 'Pages Access',
  content_kb: 'RAG KB',
  branches_config: 'Branches & Map',
  conversations: 'Chats & CSAT',
  documents: 'Policy Scans',
  quotes_config: 'Products & Guide',
  system_settings: 'System Config',
  audit_logs: 'Audit Trail',
  team_access: 'Admin Team',
};

const AdminPagesAccessSection = ({ currentAdmin, permissions = [] }) => {
  const canManageTeam = permissions.includes('team_access');
  const [pageAccess, setPageAccess] = useState(null);
  const [rolePermissions, setRolePermissions] = useState({});
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  // New admin user form
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('content_manager');
  const [newPassword, setNewPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const accessRes = await adminAPI.getPagesAccess();
      setPageAccess(accessRes.pageAccess);
      setRolePermissions(accessRes.rolePermissions || {});
      setRoles(accessRes.roles || []);

      if (canManageTeam) {
        const usersRes = await adminAPI.listUsers();
        setUsers(usersRes.users || []);
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to load access controls.' });
    } finally {
      setLoading(false);
    }
  }, [canManageTeam]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSavePageAccess = async (e) => {
    e.preventDefault();
    if (!pageAccess) return;
    setSaving(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.savePagesAccess(pageAccess);
      setPageAccess(res.pageAccess);
      setStatusMsg({ type: 'success', text: 'Portal page access and language policies saved.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Could not save page access settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setCreatingUser(true);
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.createUser({
        email: newEmail.trim(),
        displayName: newName.trim(),
        role: newRole,
        password: newPassword,
      });
      setUsers((prev) => [...prev, res.user]);
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setStatusMsg({ type: 'success', text: `Created ${res.user.role} account for ${res.user.email}.` });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to create admin user.' });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleUpdateUser = async (id, patch) => {
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await adminAPI.updateUser(id, patch);
      setUsers((prev) => prev.map((u) => (u.id === id ? res.user : u)));
      setStatusMsg({ type: 'success', text: `Updated access for ${res.user.email}.` });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to update admin account.' });
    }
  };

  const handleDeleteUser = async (id) => {
    setStatusMsg({ type: '', text: '' });
    try {
      await adminAPI.deleteUser(id);
      setUsers((prev) => prev.filter((u) => u.id !== id));
      setConfirmDeleteId(null);
      setStatusMsg({ type: 'success', text: 'Administrator account removed.' });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err?.detail || 'Failed to remove admin account.' });
    }
  };

  if (loading && !pageAccess) {
    return <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Pages & Access Administration
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Control which public chatbot pages and languages are accessible, configure maintenance notices, and manage admin team roles.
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

      {/* Public Page & Language Controls */}
      {pageAccess && (
        <form
          onSubmit={handleSavePageAccess}
          className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Public Portal Page Access</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Changes immediately govern navigation links and route access in the customer portal.
              </p>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-awash-800 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Page Access'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Customer Pages</p>
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {PAGE_ITEMS.map((item) => {
                  const enabled = Boolean(pageAccess.pages?.[item.id]);
                  return (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{item.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) =>
                          setPageAccess((prev) => ({
                            ...prev,
                            pages: { ...prev.pages, [item.id]: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-awash-800 focus:ring-awash-500 dark:border-slate-600 dark:bg-slate-950"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Available Languages & Default</p>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {LANG_ITEMS.map((lang) => {
                    const enabled = Boolean(pageAccess.languages?.[lang.id]);
                    return (
                      <label
                        key={lang.id}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200">{lang.label}</span>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) =>
                            setPageAccess((prev) => ({
                              ...prev,
                              languages: { ...prev.languages, [lang.id]: e.target.checked },
                            }))
                          }
                          className="h-4 w-4 rounded border-slate-300 text-awash-800 focus:ring-awash-500 dark:border-slate-600 dark:bg-slate-950"
                        />
                      </label>
                    );
                  })}
                </div>
                <div className="mt-3">
                  <label htmlFor="default-lang-select" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Default Portal Language
                  </label>
                  <select
                    id="default-lang-select"
                    value={pageAccess.defaultLanguage || 'en'}
                    onChange={(e) =>
                      setPageAccess((prev) => ({ ...prev, defaultLanguage: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {LANG_ITEMS.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Power className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    Enable Maintenance Mode (Locks public chat & tools)
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(pageAccess.maintenanceMode)}
                    onChange={(e) =>
                      setPageAccess((prev) => ({ ...prev, maintenanceMode: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-awash-800 focus:ring-awash-500 dark:border-slate-600 dark:bg-slate-950"
                  />
                </label>
                <textarea
                  rows={2}
                  value={pageAccess.maintenanceMessage || ''}
                  onChange={(e) =>
                    setPageAccess((prev) => ({ ...prev, maintenanceMessage: e.target.value }))
                  }
                  placeholder="Message displayed during maintenance..."
                  className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div>
                <label htmlFor="announcement-banner" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Live Customer Announcement Banner (optional)
                </label>
                <input
                  id="announcement-banner"
                  type="text"
                  value={pageAccess.announcementBanner || ''}
                  onChange={(e) =>
                    setPageAccess((prev) => ({ ...prev, announcementBanner: e.target.value }))
                  }
                  placeholder="e.g., Holiday hours notice or urgent claim hotline reminder..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>
          </div>
        </form>
      )}

      {/* RBAC Permission Matrix */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Admin Role Permission Matrix</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Server-verified module permissions assigned to each administrator role.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Role</th>
                {Object.entries(PERMISSION_LABELS).map(([permKey, label]) => (
                  <th key={permKey} className="px-3 py-2.5 text-center whitespace-nowrap">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {roles.map((role) => {
                const granted = rolePermissions[role] || [];
                return (
                  <tr key={role} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-800 whitespace-nowrap dark:text-slate-200">
                      {role}
                    </td>
                    {Object.keys(PERMISSION_LABELS).map((permKey) => (
                      <td key={permKey} className="px-3 py-2.5 text-center font-mono">
                        {granted.includes(permKey) ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">YES</span>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-600">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Admin Accounts Management */}
      {canManageTeam && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Administrator Accounts</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Provision staff credentials, assign least-privilege roles, or suspend access.
            </p>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-950/60"
          >
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name"
              required
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="staff@awashinsurance.com"
              required
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (min. 8 chars)"
              minLength={8}
              required
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-awash-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={creatingUser}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-awash-800 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap transition hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{creatingUser ? 'Adding...' : 'Add Admin'}</span>
            </button>
          </form>

          {users.length === 0 ? (
            <p className="px-5 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
              No database administrator accounts recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Account</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Last Login</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => {
                    const isSelf = currentAdmin?.id === u.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-800 dark:text-slate-200">
                            {u.displayName}{' '}
                            {isSelf && (
                              <span className="font-mono text-[10px] text-awash-700 dark:text-awash-300">(you)</span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{u.email}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) => handleUpdateUser(u.id, { role: e.target.value })}
                            className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            {roles.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() =>
                              handleUpdateUser(u.id, {
                                status: u.status === 'active' ? 'suspended' : 'active',
                              })
                            }
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium disabled:opacity-50 ${
                              u.status === 'active'
                                ? 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                                : 'text-amber-700 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/40'
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{u.status === 'active' ? 'Active' : 'Suspended'}</span>
                          </button>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {!isSelf && (
                            confirmDeleteId === u.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u.id)}
                                  className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(u.id)}
                                aria-label={`Delete ${u.email}`}
                                className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default AdminPagesAccessSection;
