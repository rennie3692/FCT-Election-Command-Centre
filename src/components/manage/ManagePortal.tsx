import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart2,
  CheckCircle2,
  ClipboardEdit,
  CloudOff,
  Download,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  resetDemoEnvironmentRpc,
  seedDemoPracticeResultsRpc,
  type AdminWorkspaceData,
} from '../../lib/api';
import { calculateContestAggregate, deriveElectionMode, formatVoteNumber } from '../../lib/calculations';
import { getElectionTargetDateWat } from '../../lib/fctGeography';
import { formatUserFriendlyError } from '../../lib/feedback';
import type {
  AppEnvironment,
  ConnectionSyncStatus,
  DashboardSnapshot,
} from '../../types/election';
import { ConfirmDialog } from '../CivicPrimitives';
import { formatCountdownCompact, getCountdownParts } from '../ElectionCountdown';
import { IncidentReportPanel } from '../IncidentReportPanel';
import { PublicDashboard } from '../PublicDashboard';
import { ResultEntryWorkspace } from '../ResultEntryWorkspace';
import { ApproveResultsView } from './ApproveResultsView';
import { ManageSettingsView } from './ManageSettingsView';
import { ManageStaffView } from './ManageStaffView';

type ManageSection =
  | 'home'
  | 'overview'
  | 'enter_results'
  | 'approve_results'
  | 'view_results'
  | 'manage_staff'
  | 'settings';

interface ManagePortalProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData | null;
  environment: AppEnvironment;
  isOnline: boolean;
  syncStatus: ConnectionSyncStatus;
  refreshing: boolean;
  highlightedEventIds: Set<string>;
  cachedTimestamp: string | null;
  onRefresh: () => Promise<void>;
  onDataMutated: () => Promise<void>;
  onSwitchEnvironment: (env: AppEnvironment) => void;
  onOpenReports: () => void;
  onOpenTvMode: () => void;
  onGoToPublicSite: () => void;
}

const ROLE_NAMES: Record<string, string> = {
  super_admin: 'Super Administrator',
  admin: 'Administrator',
  data_entry_officer: 'Data Entry Officer',
  public_viewer: 'Public Viewer',
};

const SYNC_LABELS: Record<ConnectionSyncStatus, string> = {
  online: 'Connected',
  offline: 'Offline — saving locally',
  pending_sync: 'Waiting to send saved results',
  synchronised: 'All saved results sent',
  conflict_detected: 'Saved result needs review',
};

const MODE_LABELS: Record<string, string> = {
  pre_election: 'Pre-Election Mode',
  live: 'Election Day (Live Reporting)',
  final: 'Final Results Mode',
};

export const ManagePortal: React.FC<ManagePortalProps> = ({
  snapshot,
  adminData,
  environment,
  isOnline,
  syncStatus,
  refreshing,
  highlightedEventIds,
  cachedTimestamp,
  onRefresh,
  onDataMutated,
  onSwitchEnvironment,
  onOpenReports,
  onOpenTvMode,
  onGoToPublicSite,
}) => {
  const { profile, effectiveRole, isAdmin, hasPermission, signOut } = useAuth();
  const [section, setSection] = useState<ManageSection>('home');
  const [viewResultsTab, setViewResultsTab] = useState<'results' | 'incidents'>('results');
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceNotice, setPracticeNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmResetPractice, setConfirmResetPractice] = useState(false);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pendingApprovalsCount = useMemo(() => {
    if (!isAdmin || !adminData) return 0;
    const pendingSubmissions = adminData.submissions.filter((s) => s.status === 'pending_approval').length;
    const corrections = adminData.corrections.filter((c) => c.status === 'pending').length;
    const conflicts = adminData.conflicts.filter((c) => c.status === 'open').length;
    const flagged = adminData.submissions.filter((s) => s.status === 'flagged_inconsistent').length;
    return pendingSubmissions + corrections + conflicts + flagged;
  }, [isAdmin, adminData]);

  const canEnterResults = hasPermission('submit_results');
  const canApproveResults = isAdmin;
  const canManageStaff = isAdmin;
  const canManageSettings = isAdmin;
  const canUsePracticeMode = hasPermission('access_demo_mode');

  const electionMode = useMemo(
    () =>
      deriveElectionMode({
        election: snapshot.election,
        contests: snapshot.contests,
        declarations: snapshot.declarations,
        now: nowTick,
      }),
    [snapshot.election, snapshot.contests, snapshot.declarations, nowTick]
  );

  const targetDate = useMemo(() => getElectionTargetDateWat(snapshot.election), [snapshot.election]);
  const countdownParts = useMemo(
    () => (targetDate ? getCountdownParts(targetDate, nowTick) : null),
    [targetDate, nowTick]
  );

  const presidentialOverview = useMemo(() => {
    const pres = snapshot.contests.find((c) => c.category === 'presidential' && c.is_enabled) ?? snapshot.contests[0];
    if (!pres) return null;
    return calculateContestAggregate({
      contest: pres,
      areaCouncils: snapshot.areaCouncils,
      contestGeoAssignments: snapshot.contestGeoAssignments,
      parties: snapshot.parties,
      candidates: snapshot.candidates,
      registeredVoters: snapshot.registeredVoters,
      currentResults: snapshot.currentResults,
      declarations: snapshot.declarations,
    });
  }, [snapshot]);

  const primaryActions = useMemo(() => {
    const list: Array<{
      id: ManageSection;
      title: string;
      description: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: number;
    }> = [
      {
        id: 'overview',
        title: 'Overview',
        description: 'See election status, reporting progress, and Practice Mode controls at a glance.',
        icon: LayoutDashboard,
      },
    ];

    if (canEnterResults) {
      list.push({
        id: 'enter_results',
        title: 'Enter Results',
        description: 'Submit or update election results step by step with automatic calculations.',
        icon: ClipboardEdit,
      });
    }

    if (canApproveResults) {
      list.push({
        id: 'approve_results',
        title: 'Approve Results',
        description: 'Approve pending submissions, return entries for correction, verify totals, and record official declarations.',
        icon: CheckCircle2,
        badge: pendingApprovalsCount,
      });
    }

    list.push({
      id: 'view_results',
      title: 'View Results',
      description: 'View published standings, export Excel/CSV/PDF reports, open TV mode, or report an incident.',
      icon: BarChart2,
    });

    if (canManageStaff) {
      list.push({
        id: 'manage_staff',
        title: 'Manage Staff',
        description: 'Create staff accounts, assign Area Councils, reset passwords, and manage permissions.',
        icon: Users,
      });
    }

    if (canManageSettings) {
      list.push({
        id: 'settings',
        title: 'Settings',
        description: 'Configure election date, political parties, candidates, voters, audit logs, and backups.',
        icon: Settings,
      });
    }

    return list;
  }, [canEnterResults, canApproveResults, canManageStaff, canManageSettings, pendingApprovalsCount]);

  const handleLoadFictionalPractice = async () => {
    setPracticeBusy(true);
    setPracticeNotice(null);
    try {
      const res = await seedDemoPracticeResultsRpc();
      await onDataMutated();
      setPracticeNotice({
        type: 'success',
        text: `Loaded fictional practice results (${res.seeded_results} Area Council records). Kwali was left awaiting so you can practise submitting live results.`,
      });
    } catch (err) {
      setPracticeNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not load fictional practice results.'),
      });
    } finally {
      setPracticeBusy(false);
    }
  };

  const handleResetPracticeData = async () => {
    setConfirmResetPractice(false);
    setPracticeBusy(true);
    setPracticeNotice(null);
    try {
      await resetDemoEnvironmentRpc();
      await onDataMutated();
      setPracticeNotice({
        type: 'success',
        text: 'All Practice Mode results and incidents have been reset. Live election data was not affected.',
      });
    } catch (err) {
      setPracticeNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not reset Practice Mode data.'),
      });
    } finally {
      setPracticeBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#11211C]">
      {/* Single Clear Practice Mode Bar whenever in Practice Mode */}
      {environment === 'demo' && (
        <div className="border-b border-amber-400 bg-amber-100 px-4 py-2.5 text-amber-950 no-print">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-semibold">
              <FlaskConical className="h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
              <span>PRACTICE MODE — Fictional training data (separate from live results)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    disabled={practiceBusy}
                    onClick={() => void handleLoadFictionalPractice()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#007A4D] px-3 text-xs font-medium text-white hover:bg-[#064E3B] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Load Fictional Results</span>
                  </button>
                  <button
                    type="button"
                    disabled={practiceBusy}
                    onClick={() => setConfirmResetPractice(true)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 text-xs font-medium text-amber-950 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onSwitchEnvironment('production')}
                className="min-h-[34px] rounded-lg bg-amber-900 px-3 text-xs font-medium text-white hover:bg-amber-950 whitespace-nowrap"
              >
                Switch to Live Election
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean Management Header */}
      <header className="sticky top-0 z-30 border-b border-[#E2EAE5] bg-white/95 backdrop-blur-md no-print">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex items-center gap-2.5 text-left text-base font-semibold tracking-tight text-[#064E3B] whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="h-8 w-8 shrink-0 rounded-lg" />
            <span className="hidden sm:inline">FCT-ECC Management</span>
            <span className="sm:hidden">Management</span>
          </button>

          {(!isOnline || syncStatus === 'pending_sync' || syncStatus === 'conflict_detected') && (
            <div className="hidden items-center gap-1.5 text-xs font-medium text-amber-800 lg:flex">
              <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{SYNC_LABELS[syncStatus]}</span>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToPublicSite}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] bg-white px-3 text-xs font-medium text-[#2B423B] hover:border-[#007A4D] hover:text-[#007A4D] sm:text-sm whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4 text-[#007A4D]" aria-hidden="true" />
              <span className="hidden md:inline">Return to Public Dashboard</span>
              <span className="md:hidden">Public</span>
            </button>

            {canUsePracticeMode && environment !== 'demo' && (
              <button
                type="button"
                onClick={() => onSwitchEnvironment('demo')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] bg-[#F7FAF8] px-3 text-xs font-medium text-[#2B423B] transition-colors hover:border-amber-400 hover:bg-amber-50 sm:text-sm whitespace-nowrap"
              >
                <FlaskConical className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span className="hidden sm:inline">Practice Mode</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onRefresh()}
              aria-label="Refresh data"
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#DCE6E1] text-[#2B423B] hover:bg-[#F7FAF8]"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] px-3 text-xs font-medium text-[#11211C] hover:bg-[#F7FAF8] sm:text-sm whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {practiceNotice && (
          <div
            role="status"
            className={`mb-6 rounded-xl border px-4 py-3 text-sm font-medium ${
              practiceNotice.type === 'error'
                ? 'border-red-300 bg-red-50 text-red-900'
                : 'border-[#007A4D]/30 bg-[#F4FAF6] text-[#064E3B]'
            }`}
          >
            {practiceNotice.text}
          </div>
        )}

        {/* Back to Management Home navigation when inside any sub-section */}
        {section !== 'home' && (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => setSection('home')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-4 text-sm font-medium text-[#11211C] hover:border-[#007A4D] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4 text-[#007A4D]" />
              <span>Back to Management Dashboard</span>
            </button>
          </div>
        )}

        {/* MANAGEMENT HOME — LIVE ELECTION STATUS + SIX CLEARLY LABELLED SECTIONS */}
        {section === 'home' && (
          <div className="space-y-8">
            <div>
              <p className="text-sm font-medium text-[#007A4D]">
                {ROLE_NAMES[effectiveRole] ?? effectiveRole} · {environment === 'demo' ? 'Practice Mode' : 'Live 2027 Election'}
              </p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#11211C]">
                Welcome, {profile?.full_name}
              </h1>
              <p className="mt-1.5 text-base text-[#4C635B]">
                Monitor reporting progress, submit results, and manage approvals across the six FCT Area Councils.
              </p>
            </div>

            {/* Clean At-a-Glance Election Strip */}
            <div className="grid gap-6 border-y border-[#E2EAE5] py-5 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-[#E2EAE5]">
              <div>
                <div className="text-xs font-medium text-[#4C635B]">Election phase</div>
                <div className="mt-1 text-base font-semibold text-[#11211C]">
                  {MODE_LABELS[electionMode] ?? electionMode}
                </div>
                {countdownParts && !countdownParts.isComplete ? (
                  <div className="font-data mt-1 text-xs font-medium text-[#007A4D]">
                    Countdown: {formatCountdownCompact(countdownParts)}
                  </div>
                ) : !targetDate && canManageSettings ? (
                  <button
                    type="button"
                    onClick={() => setSection('settings')}
                    className="mt-1 text-xs font-medium text-[#007A4D] underline underline-offset-2 hover:text-[#064E3B]"
                  >
                    Set election date in Settings
                  </button>
                ) : null}
              </div>
              <div className="lg:pl-6">
                <div className="text-xs font-medium text-[#4C635B]">Area councils reported</div>
                <div className="font-data mt-1 text-xl font-bold text-[#007A4D]">
                  {presidentialOverview
                    ? `${presidentialOverview.reportedCouncilCount} of ${presidentialOverview.applicableCouncilCount}`
                    : '0 of 6'}
                </div>
              </div>
              <div className="lg:pl-6">
                <div className="text-xs font-medium text-[#4C635B]">Pending approvals</div>
                <div className="font-data mt-1 text-xl font-bold text-[#11211C]">
                  {pendingApprovalsCount}
                </div>
              </div>
              <div className="lg:pl-6">
                <div className="text-xs font-medium text-[#4C635B]">Official declarations</div>
                <div className="font-data mt-1 text-xl font-bold text-[#11211C]">
                  {snapshot.declarations.length} of {snapshot.contests.filter((c) => c.is_enabled).length}
                </div>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {primaryActions.map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => setSection(action.id)}
                    className="group flex min-h-[164px] flex-col justify-between rounded-2xl border border-[#DCE6E1] bg-white p-6 text-left transition-colors hover:border-[#007A4D] hover:bg-[#F7FAF8]"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2F8F5] text-[#007A4D] transition-colors group-hover:bg-[#007A4D] group-hover:text-white">
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </div>
                      {action.badge && action.badge > 0 ? (
                        <span className="font-data rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950">
                          {action.badge} pending
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-5">
                      <h2 className="text-lg font-semibold tracking-tight text-[#11211C]">
                        {action.title}
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">{action.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION 1: OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#11211C]">Overview</h1>
              <p className="mt-1 text-sm text-[#4C635B]">
                Live operational summary for the {environment === 'demo' ? 'Practice Mode simulation' : '2027 FCT Election Monitoring platform'}.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-[#DCE6E1] bg-white p-5">
                <div className="text-xs font-medium text-[#4C635B]">Current Phase</div>
                <div className="mt-1.5 text-lg font-semibold text-[#11211C]">
                  {MODE_LABELS[electionMode] ?? electionMode}
                </div>
                <div className="mt-1 text-xs text-[#4C635B]">
                  {snapshot.election?.election_date
                    ? `Scheduled: ${snapshot.election.election_date}`
                    : 'Election date to be announced'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#DCE6E1] bg-white p-5">
                <div className="text-xs font-medium text-[#4C635B]">Councils Reported (Lead Contest)</div>
                <div className="font-data mt-1.5 text-2xl font-bold text-[#007A4D]">
                  {presidentialOverview
                    ? `${presidentialOverview.reportedCouncilCount} / ${presidentialOverview.applicableCouncilCount}`
                    : '0 / 6'}
                </div>
                <div className="mt-1 text-xs text-[#4C635B]">
                  {presidentialOverview
                    ? `${formatVoteNumber(presidentialOverview.totalValidVotes)} valid votes published`
                    : 'No enabled contests'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#DCE6E1] bg-white p-5">
                <div className="text-xs font-medium text-[#4C635B]">Awaiting Review</div>
                <div className="font-data mt-1.5 text-2xl font-bold text-[#11211C]">
                  {pendingApprovalsCount}
                </div>
                <div className="mt-1 text-xs text-[#4C635B]">
                  {isAdmin ? 'Pending submissions, corrections & conflicts' : 'Reviewed by administrators'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#DCE6E1] bg-white p-5">
                <div className="text-xs font-medium text-[#4C635B]">Official Declarations</div>
                <div className="font-data mt-1.5 text-2xl font-bold text-[#11211C]">
                  {snapshot.declarations.length} / {snapshot.contests.filter((c) => c.is_enabled).length}
                </div>
                <div className="mt-1 text-xs text-[#4C635B]">Enabled contests declared</div>
              </div>
            </div>

            {/* Quick Practice Mode Switch — shown only when in Live Mode to avoid duplicating the top Practice bar */}
            {canUsePracticeMode && environment !== 'demo' && (
              <section className="rounded-2xl border border-[#DCE6E1] bg-[#FAFCFB] p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#11211C]">
                      <FlaskConical className="h-4 w-4 text-amber-700" aria-hidden="true" />
                      <span>Practice Mode (Training &amp; Testing)</span>
                    </div>
                    <p className="mt-1 text-sm text-[#4C635B]">
                      Test result entry, approvals, and exports safely with fictional data isolated from live records.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchEnvironment('demo')}
                    className="min-h-[44px] rounded-xl border border-[#DCE6E1] bg-white px-4 text-sm font-medium text-[#11211C] hover:border-amber-400 hover:bg-amber-50"
                  >
                    Enter Practice Mode
                  </button>
                </div>
              </section>
            )}

            {/* Quick Jump Buttons */}
            <div className="flex flex-wrap gap-3">
              {canEnterResults && (
                <button
                  type="button"
                  onClick={() => setSection('enter_results')}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#007A4D] px-5 text-sm font-medium text-white hover:bg-[#064E3B]"
                >
                  <ClipboardEdit className="h-4 w-4" />
                  <span>Enter Results</span>
                </button>
              )}
              {canApproveResults && (
                <button
                  type="button"
                  onClick={() => setSection('approve_results')}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-5 text-sm font-medium text-[#11211C] hover:border-[#007A4D]"
                >
                  <CheckCircle2 className="h-4 w-4 text-[#007A4D]" />
                  <span>Approve Results ({pendingApprovalsCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-5 text-sm font-medium text-[#11211C] hover:border-[#007A4D]"
              >
                <Download className="h-4 w-4 text-[#007A4D]" />
                <span>Export Reports</span>
              </button>
              <button
                type="button"
                onClick={onOpenTvMode}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-5 text-sm font-medium text-[#11211C] hover:border-[#007A4D]"
              >
                <Tv className="h-4 w-4 text-[#007A4D]" />
                <span>Open TV Mode</span>
              </button>
            </div>
          </div>
        )}

        {/* SECTION 2: ENTER RESULTS */}
        {section === 'enter_results' && canEnterResults && (
          <ResultEntryWorkspace
            snapshot={snapshot}
            adminData={adminData}
            isOnline={isOnline}
            onDataMutated={onDataMutated}
          />
        )}

        {/* SECTION 3: APPROVE RESULTS */}
        {section === 'approve_results' && canApproveResults && adminData && (
          <ApproveResultsView
            snapshot={snapshot}
            adminData={adminData}
            onRefresh={onRefresh}
          />
        )}

        {/* SECTION 4: VIEW RESULTS */}
        {section === 'view_results' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2EAE5] pb-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setViewResultsTab('results')}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-sm font-medium ${
                    viewResultsTab === 'results'
                      ? 'border-[#007A4D] bg-[#007A4D] text-white'
                      : 'border-[#DCE6E1] bg-white text-[#2B423B] hover:bg-[#F7FAF8]'
                  }`}
                >
                  <BarChart2 className="h-4 w-4" />
                  <span>Published results</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewResultsTab('incidents')}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-sm font-medium ${
                    viewResultsTab === 'incidents'
                      ? 'border-[#007A4D] bg-[#007A4D] text-white'
                      : 'border-[#DCE6E1] bg-white text-[#2B423B] hover:bg-[#F7FAF8]'
                  }`}
                >
                  <AlertCircle className="h-4 w-4" />
                  <span>Report incident</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenReports}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-4 text-sm font-medium text-[#11211C] hover:border-[#007A4D]"
                >
                  <Download className="h-4 w-4 text-[#007A4D]" />
                  <span>Export reports</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTvMode}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-4 text-sm font-medium text-[#11211C] hover:border-[#007A4D]"
                >
                  <Tv className="h-4 w-4 text-[#007A4D]" />
                  <span>TV mode</span>
                </button>
              </div>
            </div>

            {viewResultsTab === 'results' ? (
              <PublicDashboard
                snapshot={snapshot}
                highlightedEventIds={highlightedEventIds}
                cachedTimestamp={cachedTimestamp}
                isOnline={isOnline}
              />
            ) : (
              <IncidentReportPanel snapshot={snapshot} onDataMutated={onDataMutated} />
            )}
          </div>
        )}

        {/* SECTION 5: MANAGE STAFF */}
        {section === 'manage_staff' && canManageStaff && adminData && (
          <ManageStaffView
            snapshot={snapshot}
            adminData={adminData}
            onRefresh={onRefresh}
            onSwitchEnvironment={onSwitchEnvironment}
          />
        )}

        {/* SECTION 6: SETTINGS */}
        {section === 'settings' && canManageSettings && adminData && (
          <ManageSettingsView
            snapshot={snapshot}
            adminData={adminData}
            onRefresh={onRefresh}
            onSwitchEnvironment={onSwitchEnvironment}
          />
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmResetPractice}
        title="Reset all Practice Mode data?"
        description="This will erase all fictional practice submissions, declarations, and incidents in Practice Mode. Live 2027 election data will never be touched."
        confirmLabel="Yes, Reset Practice Data"
        tone="danger"
        busy={practiceBusy}
        onCancel={() => setConfirmResetPractice(false)}
        onConfirm={() => void handleResetPracticeData()}
      />
    </div>
  );
};
