import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Shield,
  BookOpen,
  Calculator,
  MessageSquare,
  FileSpreadsheet,
  Sliders,
  History,
  ArrowLeft,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Monitor,
  MapPin,
} from 'lucide-react';
import { adminAPI, setAdminToken, setOnAdminUnauthorized } from '../../services/adminApi';
import { useTheme } from '../../hooks/useTheme';
import AdminAuthGate from './AdminAuthGate';
import AdminOverviewSection from './AdminOverviewSection';
import AdminPagesAccessSection from './AdminPagesAccessSection';
import AdminKnowledgeSection from './AdminKnowledgeSection';
import AdminContentSection from './AdminContentSection';
import AdminConversationsSection from './AdminConversationsSection';
import AdminDocumentsSection from './AdminDocumentsSection';
import AdminSystemSection from './AdminSystemSection';
import AdminAuditSection from './AdminAuditSection';
import AdminBranchesSection from './AdminBranchesSection';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', perm: 'overview', icon: LayoutDashboard },
  { id: 'pages_access', label: 'Pages & Access', perm: 'pages_access', icon: Shield },
  { id: 'branches', label: 'Branches & Map', perm: 'branches_config', icon: MapPin },
  { id: 'knowledge', label: 'Knowledge Base (RAG)', perm: 'content_kb', icon: BookOpen },
  { id: 'content', label: 'Products & Guide', perm: 'quotes_config', icon: Calculator },
  { id: 'conversations', label: 'Chats & Feedback', perm: 'conversations', icon: MessageSquare },
  { id: 'documents', label: 'Policy Scans', perm: 'documents', icon: FileSpreadsheet },
  { id: 'system', label: 'System & AI', perm: 'system_settings', icon: Sliders },
  { id: 'audit', label: 'Audit Trail', perm: 'audit_logs', icon: History },
];

const AdminPortal = ({ onExitToChat }) => {
  const { theme, setTheme } = useTheme();
  const [booting, setBooting] = useState(true);
  const [authStatus, setAuthStatus] = useState(null);
  const [adminUser, setAdminUser] = useState(null);
  const [activeSection, setActiveSection] = useState('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [overviewData, setOverviewData] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const checkStatus = useCallback(async () => {
    setBooting(true);
    try {
      const status = await adminAPI.authStatus();
      setAuthStatus(status);
      if (status.authenticated && status.admin) {
        setAdminUser(status.admin);
      } else {
        setAdminUser(null);
      }
    } catch {
      setAuthStatus({ needsSetup: false, hasEnvPasscode: false, authenticated: false });
      setAdminUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    setOnAdminUnauthorized(() => {
      setAdminToken(null);
      setAdminUser(null);
      setOverviewData(null);
    });
    void checkStatus();
    return () => setOnAdminUnauthorized(null);
  }, [checkStatus]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await adminAPI.overview();
      setOverviewData(res);
    } catch {
      // Errors surfaced gracefully inside overview or via 401 gate
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminUser && activeSection === 'overview') {
      void loadOverview();
    }
  }, [adminUser, activeSection, loadOverview]);

  const permissions = useMemo(
    () => (Array.isArray(adminUser?.permissions) ? adminUser.permissions : []),
    [adminUser]
  );

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => permissions.includes(item.perm)),
    [permissions]
  );

  useEffect(() => {
    if (visibleNavItems.length > 0 && !visibleNavItems.some((n) => n.id === activeSection)) {
      setActiveSection(visibleNavItems[0].id);
    }
  }, [visibleNavItems, activeSection]);

  const handleAuthenticated = async (authResponse) => {
    if (authResponse?.admin) {
      setAdminUser(authResponse.admin);
      setActiveSection('overview');
    } else {
      await checkStatus();
    }
  };

  const handleLogout = async () => {
    await adminAPI.logout();
    setAdminUser(null);
    setOverviewData(null);
    await checkStatus();
  };

  if (booting) {
    return (
      <div className="flex min-h-full items-center justify-center bg-slate-50 px-4 dark:bg-slate-950">
        <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="h-5 w-40 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-9 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  if (!adminUser) {
    return (
      <AdminAuthGate
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
        onExitToChat={onExitToChat}
      />
    );
  }

  const activeNav = visibleNavItems.find((item) => item.id === activeSection) || visibleNavItems[0];

  const renderSection = () => {
    switch (activeSection) {
      case 'pages_access':
        return <AdminPagesAccessSection currentAdmin={adminUser} permissions={permissions} />;
      case 'branches':
        return <AdminBranchesSection />;
      case 'knowledge':
        return <AdminKnowledgeSection />;
      case 'content':
        return <AdminContentSection />;
      case 'conversations':
        return <AdminConversationsSection />;
      case 'documents':
        return <AdminDocumentsSection />;
      case 'system':
        return <AdminSystemSection />;
      case 'audit':
        return <AdminAuditSection />;
      case 'overview':
      default:
        return (
          <AdminOverviewSection
            data={overviewData}
            loading={overviewLoading}
            onRefresh={loadOverview}
            onSelectSection={setActiveSection}
            permissions={permissions}
          />
        );
    }
  };

  return (
    <div className="flex h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden dark:bg-black/60"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Admin Navigation Rail */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] shrink-0 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:translate-x-0 dark:border-slate-800 dark:bg-slate-900 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-awash-900 text-white dark:bg-awash-700">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Awash Insurance
              </p>
              <p className="truncate font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Admin Console
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close admin menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav className="chat-scroll flex-1 space-y-1 overflow-y-auto p-3">
          <p className="px-2.5 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">Administration</p>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveSection(item.id);
                  setMobileNavOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  active
                    ? 'bg-awash-50 font-semibold text-awash-900 dark:bg-awash-900/50 dark:text-awash-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-awash-800 dark:text-awash-300' : 'text-slate-400 dark:text-slate-500'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="shrink-0 border-t border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{adminUser.displayName}</p>
          <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">{adminUser.email}</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-awash-800 dark:text-awash-300">
            Role: {adminUser.role}
          </p>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={onExitToChat}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Chatbot</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-red-800 dark:hover:bg-red-950/50 dark:hover:text-red-300"
              aria-label="Sign out of Admin Console"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden font-medium text-slate-400 dark:text-slate-500 sm:inline">Admin Console</span>
              <span className="hidden text-slate-300 dark:text-slate-700 sm:inline">/</span>
              <h1 className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {activeNav?.label || 'Overview'}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <span className="hidden font-mono text-xs text-slate-500 dark:text-slate-400 md:inline">
              {adminUser.email} · {adminUser.role}
            </span>

            {/* Theme Selector */}
            <div
              role="group"
              aria-label="Theme mode"
              className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
            >
              {[
                { id: 'light', label: 'Light theme', icon: Sun },
                { id: 'dark', label: 'Dark theme', icon: Moon },
                { id: 'system', label: 'System theme', icon: Monitor },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    aria-label={opt.label}
                    aria-pressed={active}
                    title={opt.label}
                    className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                      active
                        ? 'bg-white text-awash-800 shadow-soft dark:bg-slate-700 dark:text-awash-300'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onExitToChat}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Chatbot</span>
            </button>
          </div>
        </header>

        <main className="chat-scroll flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-7xl">{renderSection()}</div>
        </main>
      </div>
    </div>
  );
};

export default AdminPortal;
