import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, Lock, RefreshCw, Tv } from 'lucide-react';
import { PublicDashboard } from './components/PublicDashboard';
import { ReportsExportModal } from './components/ReportsExportModal';
import { SupabaseSetupState } from './components/SupabaseSetupState';
import { TVPresentationMode } from './components/TVPresentationMode';
import { ManagePortal } from './components/manage/ManagePortal';
import { ManageSignIn } from './components/manage/ManageSignIn';
import { useAuth } from './context/AuthContext';
import { useInactivityTimeout } from './hooks/useInactivityTimeout';
import {
  fetchAdminWorkspaceData,
  fetchDashboardSnapshot,
  syncOfflineSubmissionQueue,
  type AdminWorkspaceData,
} from './lib/api';
import {
  DEFAULT_INACTIVITY_TIMEOUT_MINUTES,
  DEFAULT_STAFF_ENVIRONMENT,
} from './lib/appConfig';
import { formatUserFriendlyError } from './lib/feedback';
import { listQueuedSubmissions, loadCachedPublicSnapshot } from './lib/offlineDb';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase';
import type { AppEnvironment, ConnectionSyncStatus, DashboardSnapshot } from './types/election';

function getCurrentPath(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname || '/';
}

export default function App() {
  const {
    profile,
    effectiveRole,
    isApprovedStaff,
    loading: authLoading,
    signOut,
  } = useAuth();

  const [pathname, setPathname] = useState<string>(getCurrentPath);
  const [environment, setEnvironment] = useState<AppEnvironment>(DEFAULT_STAFF_ENVIRONMENT);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [adminData, setAdminData] = useState<AdminWorkspaceData | null>(null);
  const [loadingData, setLoadingData] = useState<boolean>(isSupabaseConfigured);
  const [dataError, setDataError] = useState<string | null>(null);
  const [cachedTimestamp, setCachedTimestamp] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<ConnectionSyncStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online'
  );
  const [highlightedEventIds, setHighlightedEventIds] = useState<Set<string>>(new Set());
  const [reportsOpen, setReportsOpen] = useState(false);
  const [tvModeOpen, setTvModeOpen] = useState(false);
  const [timeoutNotice, setTimeoutNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'offline' | 'error'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const prevFeedIdsRef = useRef<Set<string>>(new Set());

  const isManageRoute = pathname === '/manage' || pathname.startsWith('/manage/');
  // Public route (/) is ALWAYS locked to live production data
  const effectiveEnv: AppEnvironment = isManageRoute && isApprovedStaff ? environment : 'production';

  const navigate = useCallback((to: '/' | '/manage') => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
    }
    setPathname(to);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Listen for browser back/forward navigation
  useEffect(() => {
    const onPopState = () => setPathname(getCurrentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Always enforce the clean predominantly white theme
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    try {
      localStorage.removeItem('fct_ecc_theme');
    } catch {
      // ignore storage restrictions
    }
  }, []);

  // Reset staff portal environment to built-in default (Practice Mode) when signed out
  useEffect(() => {
    if (!isApprovedStaff && environment !== DEFAULT_STAFF_ENVIRONMENT) {
      setEnvironment(DEFAULT_STAFF_ENVIRONMENT);
    }
  }, [isApprovedStaff, environment]);

  // Staff inactivity timeout (defaults to 30 minutes; adjustable in Settings)
  const effectiveTimeout =
    snapshot?.settings.inactivity_timeout_minutes ?? DEFAULT_INACTIVITY_TIMEOUT_MINUTES;

  useInactivityTimeout({
    enabled: Boolean(profile && isSupabaseConfigured && isManageRoute),
    timeoutMinutes: effectiveTimeout,
    onTimeout: () => {
      void signOut();
      setEnvironment(DEFAULT_STAFF_ENVIRONMENT);
      setTimeoutNotice(
        `You were signed out after ${effectiveTimeout} minutes of inactivity to keep election records secure.`
      );
    },
  });

  const refreshQueueStatus = useCallback(async () => {
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    const items = await listQueuedSubmissions();
    if (items.some((q) => q.syncState === 'conflict_detected')) {
      setSyncStatus('conflict_detected');
    } else if (items.some((q) => q.syncState === 'pending' || q.syncState === 'failed')) {
      setSyncStatus('pending_sync');
    } else if (items.some((q) => q.syncState === 'synchronised')) {
      setSyncStatus('synchronised');
    } else {
      setSyncStatus('online');
    }
  }, []);

  const loadAllData = useCallback(
    async (highlightDiff = false) => {
      if (!isSupabaseConfigured) return;
      setDataError(null);
      setRefreshing(true);

      try {
        const nextSnap = await fetchDashboardSnapshot(effectiveEnv);
        setCachedTimestamp(null);

        const nextIds = new Set(nextSnap.activityFeed.map((e) => e.id));
        if (highlightDiff && prevFeedIdsRef.current.size > 0) {
          const freshIds = nextSnap.activityFeed
            .filter((e) => !prevFeedIdsRef.current.has(e.id))
            .map((e) => e.id);
          if (freshIds.length > 0) {
            setHighlightedEventIds(new Set(freshIds));
            window.setTimeout(() => setHighlightedEventIds(new Set()), 6000);
          }
        }
        prevFeedIdsRef.current = nextIds;

        setSnapshot(nextSnap);

        if (isManageRoute && isApprovedStaff && profile) {
          const nextAdmin = await fetchAdminWorkspaceData(effectiveEnv, profile.id, effectiveRole);
          setAdminData(nextAdmin);
        } else {
          setAdminData(null);
        }
      } catch (err) {
        if (effectiveEnv === 'production') {
          const cached = await loadCachedPublicSnapshot();
          if (cached) {
            setSnapshot(cached.snapshot);
            setCachedTimestamp(cached.cachedAt);
          }
        }
        setDataError(
          formatUserFriendlyError(
            err,
            'Could not load the latest election data. Please check your internet connection and try again.'
          )
        );
      } finally {
        setLoadingData(false);
        setRefreshing(false);
        await refreshQueueStatus();
      }
    },
    [effectiveEnv, isManageRoute, isApprovedStaff, profile, effectiveRole, refreshQueueStatus]
  );

  // Initial, route-change, and environment-switch fetch
  useEffect(() => {
    if (!isSupabaseConfigured || authLoading) return;
    setLoadingData(true);
    void loadAllData(false);
  }, [effectiveEnv, isManageRoute, isApprovedStaff, authLoading]);

  // Online/offline listeners + automatic reconnect sync for staff offline queue
  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (isSupabaseConfigured && isApprovedStaff) {
        try {
          await syncOfflineSubmissionQueue();
        } catch {
          // Queued items remain safely in IndexedDB for retry
        }
      }
      await loadAllData(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [isApprovedStaff, loadAllData]);

  // Supabase Realtime Subscription (Published Safe Tables + Staff Review Tables when authenticated)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!isOnline) {
      setRealtimeStatus('offline');
      return;
    }
    const supabase = getSupabaseClient();
    setRealtimeStatus('connecting');

    let channel = supabase
      .channel(`fct-ecc-realtime-${effectiveEnv}-${isManageRoute && isApprovedStaff ? 'staff' : 'public'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'current_accepted_results', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'official_declarations', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'incident_reports', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(true)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'electoral_contests', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'elections', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'political_parties', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'candidates', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'registered_voter_statistics', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'application_settings' },
        () => void loadAllData(false)
      );

    if (isManageRoute && isApprovedStaff) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'result_submissions', filter: `environment=eq.${effectiveEnv}` },
        () => void loadAllData(false)
      );
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        setRealtimeStatus('connected');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setRealtimeStatus('error');
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [effectiveEnv, isOnline, isManageRoute, isApprovedStaff, loadAllData]);

  if (!isSupabaseConfigured) {
    return <SupabaseSetupState />;
  }

  // =========================================================================
  // PRIVATE MANAGEMENT PORTAL (/manage)
  // =========================================================================
  if (isManageRoute) {
    if (authLoading) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-white text-sm text-[#4C635B]">
          Loading management portal...
        </div>
      );
    }

    if (!isApprovedStaff) {
      return (
        <ManageSignIn
          onBackToPublic={() => navigate('/')}
          timeoutNotice={timeoutNotice}
          onDismissTimeout={() => setTimeoutNotice(null)}
        />
      );
    }

    if ((loadingData && !snapshot) || !snapshot) {
      return (
        <div className="min-h-screen bg-white px-4 py-12">
          <div className="mx-auto max-w-5xl space-y-6">
            <div className="h-12 animate-pulse rounded-xl bg-[#F2F6F4]" />
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="h-40 animate-pulse rounded-2xl bg-[#F2F6F4]" />
              <div className="h-40 animate-pulse rounded-2xl bg-[#F2F6F4]" />
              <div className="h-40 animate-pulse rounded-2xl bg-[#F2F6F4]" />
              <div className="h-40 animate-pulse rounded-2xl bg-[#F2F6F4]" />
            </div>
          </div>
        </div>
      );
    }

    return (
      <>
        <ManagePortal
          snapshot={snapshot}
          adminData={adminData}
          environment={effectiveEnv}
          isOnline={isOnline}
          syncStatus={syncStatus}
          refreshing={refreshing}
          highlightedEventIds={highlightedEventIds}
          cachedTimestamp={cachedTimestamp}
          onRefresh={() => loadAllData(false)}
          onDataMutated={() => loadAllData(true)}
          onSwitchEnvironment={(env) => setEnvironment(env)}
          onOpenReports={() => setReportsOpen(true)}
          onOpenTvMode={() => setTvModeOpen(true)}
          onGoToPublicSite={() => navigate('/')}
        />

        <ReportsExportModal
          isOpen={reportsOpen}
          snapshot={snapshot}
          onClose={() => setReportsOpen(false)}
        />
        {tvModeOpen && (
          <TVPresentationMode
            snapshot={snapshot}
            isOnline={isOnline}
            realtimeStatus={realtimeStatus}
            onClose={() => setTvModeOpen(false)}
          />
        )}
      </>
    );
  }

  // =========================================================================
  // PUBLIC ELECTION RESULTS DASHBOARD (/)
  // Open to all visitors without sign-in; Staff Access links directly to /manage
  // =========================================================================
  return (
    <div className="min-h-screen bg-white text-[#11211C]">
      <header className="sticky top-0 z-30 border-b border-[#E2EAE5] bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-[#064E3B] whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="h-8 w-8 shrink-0 rounded-lg" />
            <span className="hidden sm:inline">FCT Election Command Centre</span>
            <span className="sm:hidden">FCT-ECC</span>
          </a>

          {/* Public Utilities: Public reports, TV mode, Refresh, Staff Access */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setReportsOpen(true)}
              disabled={!snapshot}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-sm font-medium text-[#2B423B] transition-colors hover:bg-[#F2F6F4] hover:text-[#007A4D] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0 text-[#007A4D]" aria-hidden="true" />
              <span className="hidden md:inline">Public reports</span>
              <span className="md:hidden">Reports</span>
            </button>

            <button
              type="button"
              onClick={() => setTvModeOpen(true)}
              disabled={!snapshot}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-sm font-medium text-[#2B423B] transition-colors hover:bg-[#F2F6F4] hover:text-[#007A4D] disabled:opacity-40 whitespace-nowrap"
            >
              <Tv className="h-4 w-4 shrink-0 text-[#007A4D]" aria-hidden="true" />
              <span className="hidden sm:inline">TV mode</span>
              <span className="sm:hidden">TV</span>
            </button>

            <button
              type="button"
              onClick={() => void loadAllData(false)}
              aria-label="Refresh election results"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] bg-white px-2.5 sm:px-3 text-sm font-medium text-[#11211C] transition-colors hover:bg-[#F7FAF8] whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 shrink-0 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/manage')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#007A4D] px-3 sm:px-3.5 text-sm font-medium text-white transition-colors hover:bg-[#064E3B] whitespace-nowrap"
            >
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Staff Access</span>
              <span className="sm:hidden">Staff</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10 pb-16">
        {dataError && (
          <div
            role="alert"
            className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-900"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{dataError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAllData(false)}
              className="shrink-0 font-semibold underline underline-offset-4"
            >
              Try again
            </button>
          </div>
        )}

        {loadingData && !snapshot ? (
          <div className="space-y-6" aria-label="Loading election results">
            <div className="mx-auto h-10 w-64 animate-pulse rounded-xl bg-[#F2F6F4]" />
            <div className="h-40 animate-pulse rounded-2xl bg-[#F2F6F4]" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="h-36 animate-pulse rounded-2xl bg-[#F2F6F4]" />
              <div className="h-36 animate-pulse rounded-2xl bg-[#F2F6F4]" />
              <div className="h-36 animate-pulse rounded-2xl bg-[#F2F6F4]" />
            </div>
          </div>
        ) : snapshot ? (
          <PublicDashboard
            snapshot={snapshot}
            highlightedEventIds={highlightedEventIds}
            cachedTimestamp={cachedTimestamp}
            isOnline={isOnline}
            realtimeStatus={realtimeStatus}
          />
        ) : null}
      </main>

      {snapshot && (
        <>
          <ReportsExportModal
            isOpen={reportsOpen}
            snapshot={snapshot}
            onClose={() => setReportsOpen(false)}
          />
          {tvModeOpen && (
            <TVPresentationMode
              snapshot={snapshot}
              isOnline={isOnline}
              realtimeStatus={realtimeStatus}
              onClose={() => setTvModeOpen(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
