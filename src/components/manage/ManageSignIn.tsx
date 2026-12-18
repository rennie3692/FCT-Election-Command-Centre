import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Lock, LogOut, MailCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { bootstrapInitialSuperAdminApi, fetchBootstrapStatus } from '../../lib/api';
import { formatUserFriendlyError } from '../../lib/feedback';

interface ManageSignInProps {
  onBackToPublic: () => void;
  timeoutNotice: string | null;
  onDismissTimeout: () => void;
}

type AuthView = 'signin' | 'signup' | 'forgot' | 'initial_admin';

export const ManageSignIn: React.FC<ManageSignInProps> = ({
  onBackToPublic,
  timeoutNotice,
  onDismissTimeout,
}) => {
  const {
    profile,
    isApprovedStaff,
    isPasswordRecovery,
    authCallbackError,
    clearAuthCallbackError,
    signIn,
    signUp,
    resendConfirmationEmail,
    requestPasswordReset,
    updatePassword,
    signOut,
  } = useAuth();

  const [view, setView] = useState<AuthView>('signin');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Sign in fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showResendFor, setShowResendFor] = useState<string | null>(null);

  // Create account fields (Full name, Email, Password, Confirm password only)
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [confirmEmailSentTo, setConfirmEmailSentTo] = useState<string | null>(null);

  // Forgot password & password recovery fields
  const [resetEmail, setResetEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // One-time Initial Super Administrator setup (only when zero active super_admins exist)
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    fetchBootstrapStatus()
      .then((res) => {
        if (active && res.serviceRoleReady && res.needsInitialAdmin) {
          setNeedsInitialAdmin(true);
          setView('initial_admin');
        }
      })
      .catch(() => {
        // Fallback to standard sign-in
      });
    return () => {
      active = false;
    };
  }, []);

  const switchView = (next: AuthView) => {
    setView(next);
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowResendFor(null);
    setConfirmEmailSentTo(null);
    clearAuthCallbackError();
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowResendFor(null);
    setBusy(true);
    try {
      const res = await signIn(email, password);
      if (res.error) {
        if (res.error.toLowerCase().includes('email not confirmed')) {
          setShowResendFor(email.trim().toLowerCase());
        }
        setErrorMsg(formatUserFriendlyError(res.error, 'Incorrect email or password.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Enter your full name.');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await signUp(fullName, regEmail, regPassword);
      if (res.error) {
        setErrorMsg(formatUserFriendlyError(res.error, 'Could not create account.'));
      } else if (res.needsEmailConfirmation) {
        setConfirmEmailSentTo(regEmail.trim().toLowerCase());
        setRegPassword('');
        setRegConfirmPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResendConfirmation = async (targetEmail: string) => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await resendConfirmationEmail(targetEmail);
      if (res.error) {
        setErrorMsg(formatUserFriendlyError(res.error, 'Could not resend confirmation email.'));
      } else {
        setSuccessMsg(`Confirmation link sent to ${targetEmail}.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const res = await requestPasswordReset(resetEmail);
      if (res.error) {
        setErrorMsg(formatUserFriendlyError(res.error, 'Could not send reset link.'));
      } else {
        setSuccessMsg('If an account exists for that email, a password reset link has been sent.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRecoveredPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await updatePassword(newPassword);
      if (res.error) {
        setErrorMsg(formatUserFriendlyError(res.error, 'Could not update password.'));
      } else {
        setSuccessMsg('Password updated.');
        setNewPassword('');
        setConfirmNewPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleInitialAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Enter your full name.');
      return;
    }
    if (regPassword.length < 10) {
      setErrorMsg('Administrator password must be at least 10 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await bootstrapInitialSuperAdminApi({
        fullName: fullName.trim(),
        email: regEmail.trim(),
        password: regPassword,
      });
      setSuccessMsg('Super Administrator created. Signing you in...');
      const signInRes = await signIn(regEmail.trim(), regPassword);
      if (signInRes.error) {
        setNeedsInitialAdmin(false);
        setView('signin');
        setEmail(regEmail.trim());
        setErrorMsg('Account created. Sign in with your new credentials.');
      }
    } catch (err) {
      setErrorMsg(formatUserFriendlyError(err, 'Could not complete administrator setup.'));
    } finally {
      setBusy(false);
    }
  };

  const headerTitle = isPasswordRecovery
    ? 'Set New Password'
    : view === 'initial_admin'
      ? 'Initial Administrator Setup'
      : view === 'signup'
        ? 'Create Staff Account'
        : view === 'forgot'
          ? 'Reset Password'
          : 'Staff Sign In';

  const headerSubtitle = isPasswordRecovery
    ? 'Choose a new password for your account.'
    : view === 'initial_admin'
      ? 'Create the first Super Administrator account.'
      : view === 'signup'
        ? 'Register as a Data Entry Officer.'
        : view === 'forgot'
          ? 'Enter your email to receive a reset link.'
          : 'FCT Election Command Centre · APC Support Group Initiative';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6F8] px-4 py-8">
      <div className="w-full max-w-sm space-y-4">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-[#E2E8EE] bg-white p-1 shadow-[0_1px_2px_rgba(23,43,36,0.05)]">
            {isPasswordRecovery || view === 'forgot' ? (
              <KeyRound className="h-5 w-5 text-[#14532D]" aria-hidden="true" />
            ) : view === 'signup' || view === 'initial_admin' ? (
              <UserPlus className="h-5 w-5 text-[#14532D]" aria-hidden="true" />
            ) : (
              <img
                src="/party-logos/apc.jpg"
                alt="APC official logo"
                className="h-full w-full object-contain"
              />
            )}
          </div>
          <h1 className="mt-3 text-[21px] font-semibold tracking-tight text-[#172B24]">
            {headerTitle}
          </h1>
          <p className="mt-1 text-[13px] text-[#5C6E66]">{headerSubtitle}</p>
        </div>

        {timeoutNotice && (
          <div
            role="status"
            className="flex items-start justify-between gap-2 rounded-[10px] border border-[#D97706]/40 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-950"
          >
            <span>{timeoutNotice}</span>
            <button type="button" onClick={onDismissTimeout} className="shrink-0 font-medium underline">
              Dismiss
            </button>
          </div>
        )}

        {authCallbackError && !errorMsg && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-[10px] border border-[#DC2626]/30 bg-red-50 px-3.5 py-2.5 text-[13px] text-[#DC2626]"
          >
            <span>{authCallbackError}</span>
            <button type="button" onClick={clearAuthCallbackError} className="shrink-0 font-medium underline">
              Dismiss
            </button>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-[10px] border border-[#247A52]/35 bg-white px-3.5 py-2.5 text-[13px] font-medium text-[#123C2D]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#247A52]" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Password recovery flow (from Forgot Password email link) */}
        {isPasswordRecovery ? (
          <form
            onSubmit={handleUpdateRecoveredPassword}
            className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5"
          >
            <div>
              <label htmlFor="recovery-pwd" className="block text-[12px] font-medium text-[#66736D]">
                New password (8+ characters)
              </label>
              <input
                id="recovery-pwd"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="recovery-pwd-confirm" className="block text-[12px] font-medium text-[#66736D]">
                Confirm new password
              </label>
              <input
                id="recovery-pwd-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50"
            >
              {busy ? 'Updating...' : 'Update password'}
            </button>
          </form>
        ) : profile && !isApprovedStaff ? (
          /* Deactivated account screen */
          <div className="space-y-3 rounded-[10px] border border-[#E2E8E4] bg-white p-5 text-center">
            <Lock className="mx-auto h-6 w-6 text-[#D97706]" aria-hidden="true" />
            <div>
              <h2 className="text-[16px] font-semibold text-[#202B26]">Account deactivated</h2>
              <p className="mt-1 text-[13px] text-[#66736D]">
                Signed in as <strong className="text-[#202B26]">{profile.email}</strong>. Contact an administrator to restore access.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E2E8E4] bg-white px-4 text-[14px] font-medium text-[#202B26] hover:bg-[#F5F7F6]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        ) : view === 'initial_admin' && needsInitialAdmin ? (
          /* One-time Initial Super Administrator Setup */
          <form
            onSubmit={handleInitialAdminSetup}
            className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5"
          >
            <div>
              <label htmlFor="init-name" className="block text-[12px] font-medium text-[#66736D]">
                Full name
              </label>
              <input
                id="init-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="init-email" className="block text-[12px] font-medium text-[#66736D]">
                Email address
              </label>
              <input
                id="init-email"
                type="email"
                required
                autoComplete="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="admin@example.org"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="init-pwd" className="block text-[12px] font-medium text-[#66736D]">
                Password (10+ characters)
              </label>
              <input
                id="init-pwd"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="init-confirm" className="block text-[12px] font-medium text-[#66736D]">
                Confirm password
              </label>
              <input
                id="init-confirm"
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={regConfirmPassword}
                onChange={(e) => setRegConfirmPassword(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50"
            >
              {busy ? 'Creating...' : 'Create Super Administrator'}
            </button>

            <button
              type="button"
              onClick={() => switchView('signin')}
              className="w-full text-center text-[13px] font-medium text-[#66736D] hover:text-[#123C2D]"
            >
              Sign in instead
            </button>
          </form>
        ) : view === 'signup' ? (
          /* Simple Create Account Form */
          confirmEmailSentTo ? (
            <div className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5 text-center">
              <MailCheck className="mx-auto h-7 w-7 text-[#247A52]" aria-hidden="true" />
              <div>
                <h2 className="text-[16px] font-semibold text-[#202B26]">Check your email</h2>
                <p className="mt-1 text-[13px] text-[#66736D]">
                  We sent a confirmation link to <strong className="text-[#202B26]">{confirmEmailSentTo}</strong>. Confirm your email to activate your account and sign in right away.
                </p>
              </div>
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-left text-[13px] text-[#DC2626]"
                >
                  {errorMsg}
                </div>
              )}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEmail(confirmEmailSentTo);
                    switchView('signin');
                  }}
                  className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22]"
                >
                  Go to Sign In
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResendConfirmation(confirmEmailSentTo)}
                  className="min-h-[38px] w-full rounded-lg border border-[#E2E8E4] bg-white px-4 text-[13px] font-medium text-[#202B26] hover:bg-[#F5F7F6] disabled:opacity-50"
                >
                  {busy ? 'Sending...' : 'Resend confirmation email'}
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSignUp}
              className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5"
            >
              <div>
                <label htmlFor="reg-name" className="block text-[12px] font-medium text-[#66736D]">
                  Full name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Full name"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-email" className="block text-[12px] font-medium text-[#66736D]">
                  Email address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.org"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-pwd" className="block text-[12px] font-medium text-[#66736D]">
                  Password (8+ characters)
                </label>
                <input
                  id="reg-pwd"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create password"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reg-confirm" className="block text-[12px] font-medium text-[#66736D]">
                  Confirm password
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50"
              >
                {busy ? 'Creating account...' : 'Create account'}
              </button>

              <div className="pt-1 text-center text-[13px] text-[#66736D]">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('signin')}
                  className="font-medium text-[#123C2D] hover:underline"
                >
                  Sign in
                </button>
              </div>
            </form>
          )
        ) : view === 'forgot' ? (
          /* Forgot Password Form */
          <form
            onSubmit={handleForgotPassword}
            className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5"
          >
            <div>
              <label htmlFor="reset-email" className="block text-[12px] font-medium text-[#66736D]">
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="name@example.org"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50"
            >
              {busy ? 'Sending link...' : 'Send reset link'}
            </button>

            <button
              type="button"
              onClick={() => switchView('signin')}
              className="w-full text-center text-[13px] font-medium text-[#123C2D] hover:underline"
            >
              Back to Sign In
            </button>
          </form>
        ) : (
          /* Default Sign In Form */
          <form
            onSubmit={handleSignIn}
            className="space-y-3.5 rounded-[10px] border border-[#E2E8E4] bg-white p-5"
          >
            <div>
              <label htmlFor="manage-email" className="block text-[12px] font-medium text-[#66736D]">
                Email address
              </label>
              <input
                id="manage-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.org"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="manage-password" className="text-[12px] font-medium text-[#66736D]">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email);
                    switchView('forgot');
                  }}
                  className="text-[12px] font-medium text-[#123C2D] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="manage-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]"
              >
                <p>{errorMsg}</p>
                {showResendFor && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResendConfirmation(showResendFor)}
                    className="font-medium text-[#123C2D] underline"
                  >
                    Resend confirmation email
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-lg bg-[#14532D] px-4 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50"
            >
              {busy ? 'Signing in...' : 'Sign in'}
            </button>

            <div className="border-t border-[#E2E8E4] pt-3 text-center text-[13px] text-[#66736D]">
              New officer?{' '}
              <button
                type="button"
                onClick={() => switchView('signup')}
                className="font-medium text-[#123C2D] hover:underline"
              >
                Create account
              </button>
            </div>
          </form>
        )}

        <div className="text-center">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-white px-4 text-[13px] font-medium text-[#172B24] hover:border-[#14532D] hover:text-[#14532D]"
          >
            <ArrowLeft className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
            <span>Return to Public Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
};
