import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  FileText,
  Info,
  Lock,
  MapPin,
  Menu,
  RefreshCw,
  Tv,
  X,
} from 'lucide-react';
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
    isPasswordRecovery,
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [activeBottomTab, setActiveBottomTab] = useState<'overview' | 'councils'>('overview');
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
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const scrollToOverview = useCallback(() => {
    setActiveBottomTab('overview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollToCouncils = useCallback(() => {
    setActiveBottomTab('councils');
    const el = document.getElementById('area-councils');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  // Listen for browser back/forward navigation
  useEffect(() => {
    const onPopState = () => setPathname(getCurrentPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Automatically route Supabase email-confirmation & password-recovery callbacks to /manage
  // while preserving query (?code= / ?token_hash=) and hash (#access_token=) parameters for session hydration.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const params = new URLSearchParams(search);
    const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
    const cbType = params.get('type') || hashParams.get('type') || '';

    const isAuthCallback =
      isPasswordRecovery ||
      params.has('code') ||
      params.has('token_hash') ||
      hashParams.has('access_token') ||
      hashParams.has('error') ||
      params.has('error') ||
      cbType === 'recovery' ||
      cbType === 'signup' ||
      cbType === 'email';

    if (isAuthCallback && pathname !== '/manage') {
      window.history.replaceState({}, '', `/manage${search}${hash}`);
      setPathname('/manage');
    }
  }, [isPasswordRecovery, pathname]);

  // Always enforce the clean light theme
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
        <div className="flex min-h-screen items-center justify-center bg-[#F6F8F7] text-[14px] text-[#64766D]">
          Loading staff portal...
        </div>
      );
    }

    if (!isApprovedStaff || isPasswordRecovery) {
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
        <div className="min-h-screen bg-[#F6F8F7] px-4 py-8">
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="h-12 animate-pulse rounded-[10px] bg-white" />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="h-28 animate-pulse rounded-[10px] bg-white" />
              <div className="h-28 animate-pulse rounded-[10px] bg-white" />
              <div className="h-28 animate-pulse rounded-[10px] bg-white" />
              <div className="h-28 animate-pulse rounded-[10px] bg-white" />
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
  // =========================================================================
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F8F7] text-[#14251F]">
      <header className="sticky top-0 z-30 border-b border-[#DEE7E2] bg-white/95 backdrop-blur-sm no-print">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          {/* Brand */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              scrollToOverview();
            }}
            className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-[#075B43] whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="h-7 w-7 shrink-0 rounded-md" />
            <span className="hidden sm:inline">FCT Election Command Centre</span>
            <span className="sm:hidden">FCT-ECC</span>
          </a>

          {/* Desktop Navigation */}
          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={scrollToOverview}
              className="min-h-[38px] rounded-lg px-3 text-[14px] font-medium text-[#14251F] transition-colors hover:bg-[#F6F8F7] hover:text-[#075B43] whitespace-nowrap"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={scrollToCouncils}
              className="min-h-[38px] rounded-lg px-3 text-[14px] font-medium text-[#14251F] transition-colors hover:bg-[#F6F8F7] hover:text-[#075B43] whitespace-nowrap"
            >
              Councils
            </button>
            <button
              type="button"
              onClick={() => setReportsOpen(true)}
              disabled={!snapshot}
              className="min-h-[38px] rounded-lg px-3 text-[14px] font-medium text-[#14251F] transition-colors hover:bg-[#F6F8F7] hover:text-[#075B43] disabled:opacity-40 whitespace-nowrap"
            >
              Reports
            </button>
            <button
              type="button"
              onClick={() => setTvModeOpen(true)}
              disabled={!snapshot}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-[14px] font-medium text-[#14251F] transition-colors hover:bg-[#F6F8F7] hover:text-[#075B43] disabled:opacity-40 whitespace-nowrap"
            >
              <Tv className="h-4 w-4 text-[#075B43]" aria-hidden="true" />
              <span>TV Mode</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAllData(false)}
              aria-label="Refresh election results"
              title="Refresh"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#DEE7E2] bg-white text-[#14251F] transition-colors hover:bg-[#F6F8F7]"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/manage')}
              className="ml-1 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#075B43] px-3.5 text-[14px] font-medium text-white transition-colors hover:bg-[#054533] whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Staff</span>
            </button>
          </nav>

          {/* Mobile Menu Button ONLY (no duplicated bottom-nav items in mobile header) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#DEE7E2] bg-white text-[#14251F] md:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Dropdown Menu (TV Mode, Refresh data, About) */}
        {mobileMenuOpen && (
          <div className="border-t border-[#DEE7E2] bg-white px-4 py-2.5 md:hidden">
            <div className="flex flex-col gap-1">
              <button
                type="button"
                disabled={!snapshot}
                onClick={() => {
                  setMobileMenuOpen(false);
                  setTvModeOpen(true);
                }}
                className="flex min-h-[42px] items-center gap-2.5 rounded-lg px-3 text-[14px] font-medium text-[#14251F] hover:bg-[#F6F8F7] disabled:opacity-40"
              >
                <Tv className="h-4 w-4 text-[#075B43]" aria-hidden="true" />
                <span>TV Mode</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void loadAllData(false);
                }}
                className="flex min-h-[42px] items-center gap-2.5 rounded-lg px-3 text-[14px] font-medium text-[#14251F] hover:bg-[#F6F8F7]"
              >
                <RefreshCw className={`h-4 w-4 text-[#075B43] ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh data</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAboutOpen(true);
                }}
                className="flex min-h-[42px] items-center gap-2.5 rounded-lg px-3 text-[14px] font-medium text-[#14251F] hover:bg-[#F6F8F7]"
              >
                <Info className="h-4 w-4 text-[#075B43]" aria-hidden="true" />
                <span>About</span>
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-4 pb-24 sm:px-6 md:pt-5 md:pb-10">
        {dataError && (
          <div
            role="alert"
            className="mb-4 flex items-start justify-between gap-3 rounded-[10px] border border-[#DC2626]/30 bg-red-50 px-4 py-3 text-[13px] text-[#DC2626]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dataError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAllData(false)}
              className="shrink-0 font-medium underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}

        {loadingData && !snapshot ? (
          <div className="space-y-3" aria-label="Loading election results">
            <div className="h-14 animate-pulse rounded-[10px] bg-white" />
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <div className="h-24 animate-pulse rounded-[10px] bg-white" />
              <div className="h-24 animate-pulse rounded-[10px] bg-white" />
              <div className="h-24 animate-pulse rounded-[10px] bg-white" />
              <div className="h-24 animate-pulse rounded-[10px] bg-white" />
            </div>
            <div className="h-48 animate-pulse rounded-[10px] bg-white" />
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

      {/* Mobile Bottom Navigation — 4 Clear Destinations */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#DEE7E2] bg-white md:hidden no-print"
      >
        <div className="grid grid-cols-4">
          <button
            type="button"
            onClick={scrollToOverview}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeBottomTab === 'overview' ? 'text-[#075B43]' : 'text-[#64766D]'
            }`}
          >
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            onClick={scrollToCouncils}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeBottomTab === 'councils' ? 'text-[#075B43]' : 'text-[#64766D]'
            }`}
          >
            <MapPin className="h-5 w-5" aria-hidden="true" />
            <span>Councils</span>
          </button>
          <button
            type="button"
            disabled={!snapshot}
            onClick={() => setReportsOpen(true)}
            className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#64766D] disabled:opacity-40"
          >
            <FileText className="h-5 w-5" aria-hidden="true" />
            <span>Reports</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/manage')}
            className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#075B43]"
          >
            <Lock className="h-5 w-5" aria-hidden="true" />
            <span>Staff</span>
          </button>
        </div>
      </nav>

      {/* Compact About Modal (from mobile menu) */}
      {aboutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="about-modal-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#DEE7E2] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="about-modal-title" className="text-[16px] font-semibold text-[#14251F]">
                About FCT-ECC
              </h2>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                aria-label="Close about dialog"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#64766D] hover:bg-[#F6F8F7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-[#64766D]">
              FCT Election Monitoring Dashboard operated by the FCT Election Command Centre monitoring team across Abaji, AMAC, Bwari, Gwagwalada, Kuje, and Kwali.
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-[#14251F]">
              Provisional results are subject to official declaration by INEC.
            </p>
          </div>
        </div>
      )}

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
