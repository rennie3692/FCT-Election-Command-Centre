import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import { clearSensitiveLocalData } from '../lib/offlineDb';
import type {
  AppEnvironment,
  BackupOfficerActivation,
  OfficerAssignment,
  UserPermissionOverride,
  UserProfile,
  UserRoleCode,
} from '../types/election';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  effectiveRole: UserRoleCode;
  isApprovedStaff: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  permissionOverrides: UserPermissionOverride[];
  assignments: OfficerAssignment[];
  backupActivations: BackupOfficerActivation[];
  hasPermission: (key: string) => boolean;
  canSubmitForCouncil: (env: AppEnvironment, areaCouncilId: string) => boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [permissionOverrides, setPermissionOverrides] = useState<UserPermissionOverride[]>([]);
  const [assignments, setAssignments] = useState<OfficerAssignment[]>([]);
  const [backupActivations, setBackupActivations] = useState<BackupOfficerActivation[]>([]);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  const loadProfileAndAccess = useCallback(async (userId: string) => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabaseClient();
    const [profRes, ovRes, assignRes, backupRes] = await Promise.all([
      supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('user_permission_overrides').select('*').eq('user_id', userId),
      supabase.from('officer_assignments').select('*').eq('user_id', userId).eq('is_active', true),
      supabase.from('backup_officer_activations').select('*').eq('backup_officer_id', userId).eq('is_active', true),
    ]);

    const loadedProfile = (profRes.data as UserProfile | null) ?? null;
    setProfile(loadedProfile);
    setPermissionOverrides((ovRes.data ?? []) as UserPermissionOverride[]);
    setAssignments((assignRes.data ?? []) as OfficerAssignment[]);
    setBackupActivations((backupRes.data ?? []) as BackupOfficerActivation[]);

    // If account was deactivated by an administrator while session is active, purge sensitive local data
    if (loadedProfile && !loadedProfile.is_active && loadedProfile.approval_status === 'approved') {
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

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user?.id) {
        await loadProfileAndAccess(data.session.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!mounted) return;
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
      return { error: 'Supabase is not configured.' };
    }
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return { error: error.message };
    if (data.user) {
      await loadProfileAndAccess(data.user.id);
    }
    return { error: null };
  };

  const signOut = async () => {
    await clearSensitiveLocalData();
    if (isSupabaseConfigured) {
      const supabase = getSupabaseClient();
      await supabase.auth.signOut();
    }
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
        loading,
        permissionOverrides,
        assignments,
        backupActivations,
        hasPermission,
        canSubmitForCouncil,
        signIn,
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
