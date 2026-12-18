import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { EmailOtpType, Session, User } from '@supabase/supabase-js';
import { resolveManagePortalUrl } from '../lib/appConfig';
import { clearSensitiveLocalData } from '../lib/offlineDb';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type {
  AppEnvironment,
  BackupOfficerActivation,
  OfficerAssignment,
  UserPermissionOverride,
  UserProfile,
  UserRoleCode,
} from '../types/election';

interface SignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  effectiveRole: UserRoleCode;
  isApprovedStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isPasswordRecovery: boolean;
  authCallbackError: string | null;
  clearAuthCallbackError: () => void;
  loading: boolean;
  permissionOverrides: UserPermissionOverride[];
  assignments: OfficerAssignment[];
  backupActivations: BackupOfficerActivation[];
  hasPermission: (key: string) => boolean;
  canSubmitForCouncil: (env: AppEnvironment, areaCouncilId: string) => boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (fullName: string, email: string, password: string) => Promise<SignUpResult>;
  resendConfirmationEmail: (email: string) => Promise<{ error: string | null }>;
  requestPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  clearPasswordRecovery: () => void;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const ROLE_DEFAULT_PERMISSIONS: Record<UserRoleCode, string[]> = {
  public_viewer: [],
  data_entry_officer: ['submit_results', 'report_incidents', 'access_demo_mode'],
  admin: [
    'submit_results',
    'edit_registered_voters',
    'report_incidents',
    'access_demo_mode',
    'manage_elections',
    'manage_parties_candidates',
    'manage_staff',
    'approve_corrections',
    'resolve_conflicts',
    'record_declarations',
    'export_restricted_reports',
  ],
  super_admin: [
    'submit_results',
    'edit_registered_voters',
    'report_incidents',
    'access_demo_mode',
    'manage_elections',
    'manage_parties_candidates',
    'manage_staff',
    'approve_corrections',
    'resolve_conflicts',
    'record_declarations',
    'export_restricted_reports',
    'verify_results',
    'reopen_declarations',
    'manage_admins',
    'export_database_backup',
  ],
};

const SUPER_ADMIN_ONLY_KEYS = new Set([
  'verify_results',
  'reopen_declarations',
  'manage_admins',
  'export_database_backup',
]);

function parseAuthCallbackParams(): {
  isRecovery: boolean;
  errorMessage: string | null;
  tokenHash: string | null;
  otpType: EmailOtpType | null;
  hasCallbackParams: boolean;
} {
  if (typeof window === 'undefined') {
    return { isRecovery: false, errorMessage: null, tokenHash: null, otpType: null, hasCallbackParams: false };
  }
  const searchParams = new URLSearchParams(window.location.search || '');
  const rawHash = window.location.hash || '';
  const hashParams = new URLSearchParams(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);

  const type = searchParams.get('type') || hashParams.get('type') || '';
  const errorDesc = searchParams.get('error_description') || hashParams.get('error_description');
  const errorCode = searchParams.get('error') || hashParams.get('error');
  const tokenHash = searchParams.get('token_hash');
  const hasCode = searchParams.has('code');
  const hasAccessToken = hashParams.has('access_token');

  const validOtpTypes: EmailOtpType[] = ['signup', 'email', 'recovery', 'invite', 'magiclink', 'email_change'];
  const otpType = validOtpTypes.includes(type as EmailOtpType) ? (type as EmailOtpType) : null;

  let errorMessage: string | null = null;
  if (errorDesc || errorCode) {
    const clean = (errorDesc || errorCode || '').replace(/\+/g, ' ').trim();
    if (clean.toLowerCase().includes('expired') || clean.toLowerCase().includes('invalid')) {
      errorMessage = 'That verification link is invalid or has expired. Request a new link below.';
    } else if (clean) {
      errorMessage = clean;
    }
  }

  return {
    isRecovery: type === 'recovery',
    errorMessage,
    tokenHash,
    otpType,
    hasCallbackParams: Boolean(hasCode || hasAccessToken || tokenHash || errorDesc || errorCode || type),
  };
}

function scrubAuthCallbackUrl(): void {
  if (typeof window === 'undefined') return;
  const { hasCallbackParams } = parseAuthCallbackParams();
  if (hasCallbackParams) {
    window.history.replaceState({}, '', window.location.pathname || '/manage');
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCb = parseAuthCallbackParams();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [permissionOverrides, setPermissionOverrides] = useState<UserPermissionOverride[]>([]);
  const [assignments, setAssignments] = useState<OfficerAssignment[]>([]);
  const [backupActivations, setBackupActivations] = useState<BackupOfficerActivation[]>([]);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(initialCb.isRecovery);
  const [authCallbackError, setAuthCallbackError] = useState<string | null>(initialCb.errorMessage);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const loadProfileAndAccess = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabaseClient();

    const readAll = () =>
      Promise.all([
        supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('user_permission_overrides').select('*').eq('user_id', userId),
        supabase.from('officer_assignments').select('*').eq('user_id', userId).eq('is_active', true),
        supabase.from('backup_officer_activations').select('*').eq('backup_officer_id', userId).eq('is_active', true),
      ]);

    let [profRes, ovRes, assignRes, backupRes] = await readAll();
    let loadedProfile = (profRes.data as UserProfile | null) ?? null;

    // Safety net: if a newly email-confirmed account hasn't activated yet (and was not deactivated by admin),
    // invoke the server-side sync_confirmed_profile() RPC to activate it cleanly.
    if (!loadedProfile || (loadedProfile.approval_status === 'pending' && !loadedProfile.deactivated_at)) {
      const { error: syncErr } = await supabase.rpc('sync_confirmed_profile');
      if (!syncErr) {
        [profRes, ovRes, assignRes, backupRes] = await readAll();
        loadedProfile = (profRes.data as UserProfile | null) ?? null;
      }
    }

    setProfile(loadedProfile);
    setPermissionOverrides((ovRes.data ?? []) as UserPermissionOverride[]);
    setAssignments((assignRes.data ?? []) as OfficerAssignment[]);
    setBackupActivations((backupRes.data ?? []) as BackupOfficerActivation[]);

    // If account was deactivated by an administrator while session is active, purge sensitive local data
    if (loadedProfile && !loadedProfile.is_active && loadedProfile.deactivated_at) {
      await clearSensitiveLocalData();
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user?.id) {
      await loadProfileAndAccess(session.user.id);
    }
  }, [session, loadProfileAndAccess]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    const supabase = getSupabaseClient();
    let mounted = true;

    const initAuth = async () => {
      const cb = parseAuthCallbackParams();

      // Support Supabase token_hash email verification / recovery links directly
      if (cb.tokenHash && cb.otpType) {
        const { error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: cb.tokenHash,
          type: cb.otpType,
        });
        if (mounted && otpErr) {
          setAuthCallbackError('That verification link is invalid or has expired. Request a new link below.');
        } else if (mounted && cb.otpType === 'recovery') {
          setIsPasswordRecovery(true);
        }
      }

      const { data } = await supabase.auth.getSession();
      if (!mounted) return;

      setSession(data.session);
      if (data.session?.user?.id) {
        await loadProfileAndAccess(data.session.user.id);
      }

      // Scrub auth callback tokens/codes from URL after Supabase has processed them
      if (cb.hasCallbackParams && (data.session || cb.errorMessage)) {
        scrubAuthCallbackUrl();
      }

      if (mounted) setLoading(false);
    };

    void initAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
      } else if (event === 'SIGNED_IN') {
        setAuthCallbackError(null);
        scrubAuthCallbackUrl();
      }

      setSession(nextSession);
      if (nextSession?.user?.id) {
        await loadProfileAndAccess(nextSession.user.id);
      } else {
        setProfile(null);
        setPermissionOverrides([]);
        setAssignments([]);
        setBackupActivations([]);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadProfileAndAccess]);

  // Revalidate active status on window focus
  useEffect(() => {
    const onFocus = () => {
      if (session?.user?.id && navigator.onLine) {
        void loadProfileAndAccess(session.user.id);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [session, loadProfileAndAccess]);

  const isApprovedStaff = Boolean(
    profile && profile.is_active && profile.approval_status === 'approved' && profile.role_code !== 'public_viewer'
  );

  const effectiveRole: UserRoleCode = isApprovedStaff && profile ? profile.role_code : 'public_viewer';
  const isSuperAdmin = effectiveRole === 'super_admin';
  const isAdmin = effectiveRole === 'admin' || effectiveRole === 'super_admin';

  const hasPermission = useCallback(
    (key: string): boolean => {
      if (!isApprovedStaff) return false;
      if (effectiveRole === 'super_admin') return true;
      if (SUPER_ADMIN_ONLY_KEYS.has(key)) return false;

      const override = permissionOverrides.find((o) => o.permission_key === key);
      if (override) {
        if (
          effectiveRole === 'data_entry_officer' &&
          !['submit_results', 'report_incidents', 'edit_registered_voters', 'access_demo_mode'].includes(key)
        ) {
          return false;
        }
        return override.is_granted;
      }

      return ROLE_DEFAULT_PERMISSIONS[effectiveRole].includes(key);
    },
    [isApprovedStaff, effectiveRole, permissionOverrides]
  );

  const canSubmitForCouncil = useCallback(
    (env: AppEnvironment, areaCouncilId: string): boolean => {
      if (!isApprovedStaff) return false;
      if (effectiveRole === 'super_admin' || effectiveRole === 'admin') return true;
      if (effectiveRole !== 'data_entry_officer') return false;

      const primary = assignments.some(
        (a) =>
          a.environment === env &&
          a.area_council_id === areaCouncilId &&
          a.assignment_type === 'primary' &&
          a.is_active
      );
      if (primary) return true;

      const isAssignedBackup = assignments.some(
        (a) =>
          a.environment === env &&
          a.area_council_id === areaCouncilId &&
          a.assignment_type === 'backup' &&
          a.is_active
      );
      if (!isAssignedBackup) return false;

      return backupActivations.some(
        (b) => b.environment === env && b.area_council_id === areaCouncilId && b.is_active
      );
    },
    [isApprovedStaff, effectiveRole, assignments, backupActivations]
  );

  const signIn = async (email: string, password: string): Promise<{ error: string | null }> => {
    if (!isSupabaseConfigured) {
      return { error: 'Database connection is not configured.' };
    }
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) return { error: error.message };
    if (data.user) {
      await loadProfileAndAccess(data.user.id);
    }
    return { error: null };
  };

  const signUp = async (fullName: string, email: string, password: string): Promise<SignUpResult> => {
    if (!isSupabaseConfigured) {
      return { error: 'Database connection is not configured.', needsEmailConfirmation: false };
    }
    const supabase = getSupabaseClient();
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    const redirectUrl = await resolveManagePortalUrl();

    // Never pass any role metadata — database trigger strictly assigns data_entry_officer
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          full_name: cleanName,
        },
        emailRedirectTo: redirectUrl,
      },
    });

    if (error) {
      return { error: error.message, needsEmailConfirmation: false };
    }

    // Supabase returns a user with empty identities array when email is already registered
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        error: 'An account with this email address already exists. Sign in instead.',
        needsEmailConfirmation: false,
      };
    }

    if (data.session?.user?.id) {
      await loadProfileAndAccess(data.session.user.id);
      return { error: null, needsEmailConfirmation: false };
    }

    return { error: null, needsEmailConfirmation: true };
  };

  const resendConfirmationEmail = async (email: string): Promise<{ error: string | null }> => {
    if (!isSupabaseConfigured) {
      return { error: 'Database connection is not configured.' };
    }
    const supabase = getSupabaseClient();
    const redirectUrl = await resolveManagePortalUrl();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
      options: {
        emailRedirectTo: redirectUrl,
      },
    });
    return { error: error ? error.message : null };
  };

  const requestPasswordReset = async (email: string): Promise<{ error: string | null }> => {
    if (!isSupabaseConfigured) {
      return { error: 'Database connection is not configured.' };
    }
    const supabase = getSupabaseClient();
    const redirectUrl = await resolveManagePortalUrl();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: redirectUrl,
    });
    return { error: error ? error.message : null };
  };

  const updatePassword = async (newPassword: string): Promise<{ error: string | null }> => {
    if (!isSupabaseConfigured) {
      return { error: 'Database connection is not configured.' };
    }
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { error: error.message };
    setIsPasswordRecovery(false);
    if (data.user?.id) {
      await loadProfileAndAccess(data.user.id);
    }
    return { error: null };
  };

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  const clearAuthCallbackError = useCallback(() => {
    setAuthCallbackError(null);
  }, []);

  const signOut = async () => {
    await clearSensitiveLocalData();
    if (isSupabaseConfigured) {
      const supabase = getSupabaseClient();
      await supabase.auth.signOut();
    }
    setIsPasswordRecovery(false);
    setAuthCallbackError(null);
    setSession(null);
    setProfile(null);
    setPermissionOverrides([]);
    setAssignments([]);
    setBackupActivations([]);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        effectiveRole,
        isApprovedStaff,
        isAdmin,
        isSuperAdmin,
        isPasswordRecovery,
        authCallbackError,
        clearAuthCallbackError,
        loading,
        permissionOverrides,
        assignments,
        backupActivations,
        hasPermission,
        canSubmitForCouncil,
        signIn,
        signUp,
        resendConfirmationEmail,
        requestPasswordReset,
        updatePassword,
        clearPasswordRecovery,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
