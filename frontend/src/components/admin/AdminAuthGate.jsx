import React, { useState } from 'react';
import { Shield, Lock, ArrowLeft, KeyRound, CheckCircle2, AlertCircle } from 'lucide-react';
import { adminAPI } from '../../services/adminApi';

const AdminAuthGate = ({ authStatus, status, onAuthenticated, onExitToChat, onBackToChat }) => {
  const gateStatus = authStatus || status;
  const handleBack = onExitToChat || onBackToChat;
  const isSetup = Boolean(gateStatus?.needsSetup);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('Primary Administrator');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (isSetup) {
      if (!email.trim()) {
        setError('Please enter an administrator email address.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Please enter your password or administrator passcode.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSetup
        ? await adminAPI.setup({
            email: email.trim(),
            displayName: displayName.trim() || 'Primary Administrator',
            password,
          })
        : await adminAPI.login({
            email: email.trim(),
            password,
          });
      onAuthenticated?.(result);
    } catch (err) {
      setError(err?.detail || err?.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-4 py-8 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Return to Chatbot</span>
        </button>
        <span className="font-mono text-xs text-slate-400 dark:text-slate-500">/admin</span>
      </div>

      <div className="mx-auto my-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-soft sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-awash-900 text-white dark:bg-awash-700">
            {isSetup ? (
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Lock className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Awash Insurance · System Console</p>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {isSetup ? 'Claim Primary Admin Access' : 'Administrator Sign In'}
            </h1>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {isSetup
            ? 'No administrator account has been registered yet. Create the initial super-administrator account below to manage pages, knowledge base entries, and system settings.'
            : 'Sign in with your administrator credentials to manage portal pages, RAG knowledge content, user conversations, and system configuration.'}
        </p>

        {gateStatus?.hasEnvPasscode && !isSetup && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>
              Environment passcode override is active. You may sign in with your configured passcode or a database admin account.
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {isSetup && (
            <div>
              <label htmlFor="admin-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Full Name
              </label>
              <input
                id="admin-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                placeholder="e.g., Firaol Delesa"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-awash-900/40"
              />
            </div>
          )}

          <div>
            <label htmlFor="admin-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Administrator Email {gateStatus?.hasEnvPasscode && !isSetup ? '(optional with passcode)' : ''}
            </label>
            <input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required={isSetup || !gateStatus?.hasEnvPasscode}
              autoComplete="email"
              placeholder="admin@awashinsurance.com"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-awash-900/40"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {isSetup ? 'Create Password (min. 8 characters)' : 'Password or Passcode'}
            </label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              placeholder="••••••••"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-awash-900/40"
            />
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="admin-confirm-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Confirm Password
              </label>
              <input
                id="admin-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                autoComplete="new-password"
                placeholder="••••••••"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-awash-900/40"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-awash-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-awash-900 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-awash-500 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <Shield className="h-4 w-4" aria-hidden="true" />
            <span>
              {submitting
                ? isSetup
                  ? 'Creating Admin Account...'
                  : 'Verifying...'
                : isSetup
                ? 'Claim Admin Access & Continue'
                : 'Sign In to Admin Console'}
            </span>
          </button>
        </form>
      </div>

      <p className="text-center text-xs text-slate-400 dark:text-slate-500">
        Session tokens are verified on the server and cleared when this tab closes.
      </p>
    </div>
  );
};

export default AdminAuthGate;
