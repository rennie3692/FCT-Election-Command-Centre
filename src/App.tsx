import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { deriveElectionMode } from './lib/calculations';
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
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [activeNavSection, setActiveNavSection] = useState<'overview' | 'councils'>('overview');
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
    setNavMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const scrollToOverview = useCallback(() => {
    setActiveNavSection('overview');
    setNavMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollToCouncils = useCallback(() => {
    setActiveNavSection('councils');
    setNavMenuOpen(false);
    const el = document.getElementById('area-councils');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  // Close collapsible navigation drawer on Escape key
  useEffect(() => {
    if (!navMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navMenuOpen]);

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

  const headerElectionStatus = useMemo(() => {
    if (!snapshot) return null;
    const mode = deriveElectionMode({
      election: snapshot.election,
      contests: snapshot.contests,
      declarations: snapshot.declarations,
      now: new Date(),
    });
    if (mode === 'final') return { label: 'Officially declared', tone: 'text-[#14532D]' };
    if (mode === 'live') return { label: 'Live reporting', tone: 'text-[#38A9DB]' };
    return { label: 'Pre-election', tone: 'text-[#5C6E66]' };
  }, [snapshot]);

  if (!isSupabaseConfigured) {
    return <SupabaseSetupState />;
  }

  // =========================================================================
  // PRIVATE MANAGEMENT PORTAL (/manage)
  // =========================================================================
  if (isManageRoute) {
    if (authLoading) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F4F6F8] text-[14px] text-[#5C6E66]">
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
        <div className="min-h-screen bg-[#F4F6F8] px-4 py-8">
          <div className="mx-auto max-w-6xl space-y-4">
            <div className="h-12 animate-pulse rounded-lg bg-white" />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="h-28 animate-pulse rounded-lg bg-white" />
              <div className="h-28 animate-pulse rounded-lg bg-white" />
              <div className="h-28 animate-pulse rounded-lg bg-white" />
              <div className="h-28 animate-pulse rounded-lg bg-white" />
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
    <div className="min-h-screen overflow-x-hidden bg-[#F4F6F8] text-[#172B24]">
      <header className="sticky top-0 z-30 border-b border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.03)] no-print">
        <div className="flex min-h-[60px] w-full items-center justify-between gap-2.5 px-3 py-1.5 sm:px-6">
          {/* Top-left Hamburger Menu Trigger + APC Brand Identity */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setNavMenuOpen((v) => !v)}
              aria-label={navMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={navMenuOpen}
              aria-controls="dashboard-nav-drawer"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#E2E8EE] bg-white text-[#172B24] transition-colors hover:border-[#14532D]/40 hover:bg-[#F4F6F8] hover:text-[#14532D]"
            >
              {navMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                scrollToOverview();
              }}
              className="flex min-w-0 items-center gap-2.5"
            >
              <img
                src="/party-logos/apc.jpg"
                alt="APC official logo"
                className="h-9 w-9 shrink-0 rounded-lg border border-[#E2E8EE] bg-white object-contain p-0.5"
              />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[13.5px] font-semibold tracking-tight text-[#172B24] sm:text-[15px]">
                  FCT Election Command Centre
                </div>
                <div className="truncate text-[11px] font-medium text-[#5C6E66]">
                  APC Support Group Initiative
                </div>
              </div>
            </a>
          </div>

          {/* Right Utility Actions */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => void loadAllData(false)}
              aria-label="Refresh election results"
              title="Refresh results"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E2E8EE] bg-white text-[#172B24] transition-colors hover:border-[#14532D]/40 hover:bg-[#F4F6F8]"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/manage')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#14532D] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#0F3F22] sm:px-3.5 whitespace-nowrap"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Staff Access</span>
              <span className="sm:hidden">Staff</span>
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible Top-Left Navigation Drawer (Hidden by default on desktop and mobile) */}
      {navMenuOpen && (
        <div
          className="fixed inset-0 z-50 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Dashboard navigation"
        >
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setNavMenuOpen(false)}
            className="fixed inset-0 bg-[#172B24]/30"
          />
          <aside
            id="dashboard-nav-drawer"
            className="fixed inset-y-0 left-0 z-10 flex w-72 max-w-[85vw] flex-col border-r border-[#E2E8EE] bg-white shadow-xl"
          >
            <div className="flex min-h-[60px] items-center justify-between border-b border-[#E2E8EE] px-4 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/party-logos/apc.jpg"
                  alt=""
                  className="h-7 w-7 shrink-0 rounded-md border border-[#E2E8EE] bg-white object-contain p-0.5"
                />
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[13px] font-semibold text-[#172B24]">
                    Dashboard Menu
                  </div>
                  <div className="truncate text-[11px] text-[#5C6E66]">
                    APC Support Group Initiative
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNavMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-lg text-[#5C6E66] transition-colors hover:bg-[#F4F6F8] hover:text-[#172B24]"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Primary navigation" className="flex flex-1 flex-col gap-1 p-3">
              <button
                type="button"
                onClick={scrollToOverview}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium transition-colors ${
                  activeNavSection === 'overview'
                    ? 'bg-[#14532D]/8 text-[#14532D]'
                    : 'text-[#172B24] hover:bg-[#F4F6F8] hover:text-[#14532D]'
                }`}
              >
                <BarChart3 className="h-4 w-4 shrink-0 text-[#14532D]" aria-hidden="true" />
                <span>Overview</span>
              </button>

              <button
                type="button"
                onClick={scrollToCouncils}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium transition-colors ${
                  activeNavSection === 'councils'
                    ? 'bg-[#14532D]/8 text-[#14532D]'
                    : 'text-[#172B24] hover:bg-[#F4F6F8] hover:text-[#14532D]'
                }`}
              >
                <MapPin className="h-4 w-4 shrink-0 text-[#14532D]" aria-hidden="true" />
                <span>Area Councils</span>
              </button>

              <button
                type="button"
                disabled={!snapshot}
                onClick={() => {
                  setNavMenuOpen(false);
                  setReportsOpen(true);
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium text-[#172B24] transition-colors hover:bg-[#F4F6F8] hover:text-[#14532D] disabled:opacity-40"
              >
                <FileText className="h-4 w-4 shrink-0 text-[#14532D]" aria-hidden="true" />
                <span>Reports</span>
              </button>

              <div className="my-2 border-t border-[#E2E8EE]" />

              <button
                type="button"
                disabled={!snapshot}
                onClick={() => {
                  setNavMenuOpen(false);
                  setTvModeOpen(true);
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium text-[#172B24] transition-colors hover:bg-[#F4F6F8] hover:text-[#14532D] disabled:opacity-40"
              >
                <Tv className="h-4 w-4 shrink-0 text-[#38A9DB]" aria-hidden="true" />
                <span>TV Mode</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setNavMenuOpen(false);
                  void loadAllData(false);
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium text-[#172B24] transition-colors hover:bg-[#F4F6F8] hover:text-[#14532D]"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 text-[#14532D] ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh data</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setNavMenuOpen(false);
                  setAboutOpen(true);
                }}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium text-[#172B24] transition-colors hover:bg-[#F4F6F8] hover:text-[#14532D]"
              >
                <Info className="h-4 w-4 shrink-0 text-[#5C6E66]" aria-hidden="true" />
                <span>About FCT-ECC</span>
              </button>
            </nav>

            {headerElectionStatus && (
              <div className="border-t border-[#E2E8EE] px-4 py-3 text-[12px] text-[#5C6E66]">
                Election status:{' '}
                <span className={`font-semibold ${headerElectionStatus.tone}`}>
                  {headerElectionStatus.label}
                </span>
              </div>
            )}
          </aside>
        </div>
      )}

      <main className="w-full px-3 pt-3 pb-6 sm:px-6 sm:pt-4">
        {dataError && (
          <div
            role="alert"
            className="mb-3.5 flex items-start justify-between gap-3 rounded-xl border border-[#D62828]/30 bg-red-50 px-4 py-3 text-[13px] text-[#D62828]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dataError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAllData(false)}
              className="shrink-0 font-semibold underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        )}

        {loadingData && !snapshot ? (
          <div className="space-y-3.5" aria-label="Loading election results">
            <div className="h-20 animate-pulse rounded-xl bg-[#14532D]/15" />
            <div className="h-12 animate-pulse rounded-xl bg-white" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="h-24 animate-pulse rounded-xl bg-white" />
              <div className="h-24 animate-pulse rounded-xl bg-white" />
              <div className="h-24 animate-pulse rounded-xl bg-white" />
            </div>
            <div className="h-36 animate-pulse rounded-xl bg-white" />
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="h-72 animate-pulse rounded-xl bg-white lg:col-span-6" />
              <div className="h-72 animate-pulse rounded-xl bg-white lg:col-span-6" />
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

      {/* Compact About Modal */}
      {aboutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B24]/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="about-modal-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-[#E2E8EE] bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/party-logos/apc.jpg"
                  alt="APC official logo"
                  className="h-8 w-8 rounded-md border border-[#E2E8EE] bg-white object-contain p-0.5"
                />
                <div>
                  <h2 id="about-modal-title" className="text-[15px] font-semibold text-[#172B24]">
                    FCT Election Command Centre
                  </h2>
                  <p className="text-[11px] text-[#5C6E66]">APC Support Group Initiative</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                aria-label="Close about dialog"
                className="flex min-h-[44px] min-w-[44px] -mr-2 items-center justify-center rounded-lg text-[#5C6E66] hover:bg-[#F4F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-[13px] leading-relaxed text-[#5C6E66]">
              Independent election monitoring platform tracking results across Abaji, Abuja Municipal Area Council (AMAC), Bwari, Gwagwalada, Kuje, and Kwali.
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-[#172B24]">
              This is not an official INEC platform. Provisional results remain subject to official declaration by INEC.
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
