import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { bootstrapInitialSuperAdminApi, fetchBootstrapStatus } from '../../lib/api';
import { formatUserFriendlyError } from '../../lib/feedback';

interface ManageSignInProps {
  onBackToPublic: () => void;
  timeoutNotice: string | null;
  onDismissTimeout: () => void;
}

export const ManageSignIn: React.FC<ManageSignInProps> = ({
  onBackToPublic,
  timeoutNotice,
  onDismissTimeout,
}) => {
  const { profile, isApprovedStaff, signIn, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // One-time Initial Super Administrator setup state (only available when zero super admins exist)
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState(false);
  const [setupFullName, setSetupFullName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupDoneNotice, setSetupDoneNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchBootstrapStatus()
      .then((res) => {
        if (active) setNeedsInitialAdmin(Boolean(res.serviceRoleReady && res.needsInitialAdmin));
      })
      .catch(() => {
        // Safe fallback to standard sign-in form
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await signIn(email, password);
      if (res.error) {
        setErrorMsg(formatUserFriendlyError(res.error, 'Incorrect email or password. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (setupPassword.length < 8) {
      setErrorMsg('Please choose a password of at least 8 characters.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setErrorMsg('Passwords do not match. Please re-enter them carefully.');
      return;
    }

    setBusy(true);
    try {
      await bootstrapInitialSuperAdminApi({
        fullName: setupFullName.trim(),
        email: setupEmail.trim(),
        password: setupPassword,
      });
      setSetupDoneNotice('Super Administrator account created. Signing you in...');
      const signInRes = await signIn(setupEmail.trim(), setupPassword);
      if (signInRes.error) {
        setNeedsInitialAdmin(false);
        setEmail(setupEmail.trim());
        setErrorMsg('Account created, but automatic sign-in failed. Please sign in with your new credentials.');
      }
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, 'Could not complete initial Super Administrator setup.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-white px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4FAF6] text-[#007A4D]">
            {needsInitialAdmin ? (
              <UserPlus className="h-6 w-6" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[#11211C]">
            {needsInitialAdmin ? 'Initial Super Administrator Setup' : 'FCT-ECC Staff Sign In'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            {needsInitialAdmin
              ? 'No Super Administrator account exists yet. Create the first administrator account to manage elections and staff.'
              : 'Authorised election staff only. Public visitors do not need an account to view results.'}
          </p>
        </div>

        {timeoutNotice && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <span>{timeoutNotice}</span>
            <button
              type="button"
              onClick={onDismissTimeout}
              className="shrink-0 font-semibold underline underline-offset-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {setupDoneNotice && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-[#007A4D]/30 bg-[#F4FAF6] px-4 py-3 text-sm font-medium text-[#064E3B]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{setupDoneNotice}</span>
          </div>
        )}

        {/* Signed in, but account is pending approval or inactive */}
        {profile && !isApprovedStaff ? (
          <div className="rounded-2xl border border-[#DCE6E1] bg-white p-6 text-center space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#11211C]">Account not active</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
                Signed in as <strong className="font-medium text-[#11211C]">{profile.email}</strong>. Your account is currently{' '}
                {profile.approval_status === 'pending'
                  ? 'awaiting administrator approval'
                  : 'deactivated or not assigned a staff role'}
                . Please contact an administrator.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#C2D4CB] bg-white px-5 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </button>
          </div>
        ) : needsInitialAdmin ? (
          <form
            onSubmit={handleInitialSetup}
            className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8 space-y-4"
          >
            <div>
              <label htmlFor="setup-name" className="block text-sm font-medium text-[#11211C]">
                Full name
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={setupFullName}
                onChange={(e) => setSetupFullName(e.target.value)}
                placeholder="e.g. Amina Bello"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-email" className="block text-sm font-medium text-[#11211C]">
                Administrator email address
              </label>
              <input
                id="setup-email"
                type="email"
                required
                autoComplete="email"
                value={setupEmail}
                onChange={(e) => setSetupEmail(e.target.value)}
                placeholder="admin@example.org"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-password" className="block text-sm font-medium text-[#11211C]">
                Password (at least 8 characters)
              </label>
              <input
                id="setup-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-confirm" className="block text-sm font-medium text-[#11211C]">
                Confirm password
              </label>
              <input
                id="setup-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={setupConfirmPassword}
                onChange={(e) => setSetupConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[52px] w-full rounded-xl bg-[#007A4D] px-5 text-base font-medium text-white transition-colors hover:bg-[#064E3B] disabled:opacity-60"
            >
              {busy ? 'Creating Super Administrator...' : 'Create Super Administrator'}
            </button>

            <button
              type="button"
              onClick={() => setNeedsInitialAdmin(false)}
              className="w-full text-center text-xs font-medium text-[#4C635B] hover:text-[#007A4D]"
            >
              Already have a staff account? Sign in instead
            </button>
          </form>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8 space-y-5"
          >
            <div>
              <label htmlFor="manage-email" className="block text-sm font-medium text-[#11211C]">
                Staff email address
              </label>
              <input
                id="manage-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.org"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="manage-password" className="block text-sm font-medium text-[#11211C]">
                Password
              </label>
              <input
                id="manage-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[52px] w-full rounded-xl bg-[#007A4D] px-5 text-base font-medium text-white transition-colors hover:bg-[#064E3B] disabled:opacity-60"
            >
              {busy ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        )}

        <div className="text-center">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-5 text-sm font-medium text-[#2B423B] transition-colors hover:border-[#007A4D] hover:text-[#007A4D]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Public Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
};
