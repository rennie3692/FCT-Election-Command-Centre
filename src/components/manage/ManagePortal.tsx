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
  History,
  LogOut,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Tv,
  Users,
  Vote,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  resetDemoEnvironmentRpc,
  seedDemoPracticeResultsRpc,
  type AdminWorkspaceData,
} from '../../lib/api';
import { calculateContestAggregate, deriveElectionMode } from '../../lib/calculations';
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
import { ManageCandidatesView } from './ManageCandidatesView';
import { ManageSettingsView } from './ManageSettingsView';
import { ManageStaffView } from './ManageStaffView';

type StaffSection = 'home' | 'submit' | 'incident' | 'history' | 'admin';
type AdminSubTab = 'exceptions' | 'candidates' | 'staff' | 'settings' | 'live_view';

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
  online: 'Online',
  offline: 'Offline — saving locally',
  pending_sync: 'Pending sync',
  synchronised: 'Synchronised',
  conflict_detected: 'Sync conflict',
};

const MODE_LABELS: Record<string, string> = {
  pre_election: 'Pre-election',
  live: 'Live reporting',
  final: 'Final results',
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
  const { profile, effectiveRole, isAdmin, canSubmitForCouncil, hasPermission, signOut } = useAuth();
  const assignedCouncils = useMemo(
    () =>
      snapshot.areaCouncils.filter(
        (ac) => ac.is_active && canSubmitForCouncil(environment, ac.id)
      ),
    [snapshot.areaCouncils, canSubmitForCouncil, environment]
  );
  const hasActiveCouncilAssignment = isAdmin || assignedCouncils.length > 0;
  const [section, setSection] = useState<StaffSection>('home');
  const [adminTab, setAdminTab] = useState<AdminSubTab>('exceptions');
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceNotice, setPracticeNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmResetPractice, setConfirmResetPractice] = useState(false);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pendingExceptionsCount = useMemo(() => {
    if (!isAdmin || !adminData) return 0;
    const pendingSubmissions = adminData.submissions.filter((s) => s.status === 'pending_approval').length;
    const corrections = adminData.corrections.filter((c) => c.status === 'pending').length;
    const conflicts = adminData.conflicts.filter((c) => c.status === 'open').length;
    const flagged = adminData.submissions.filter((s) => s.status === 'flagged_inconsistent').length;
    return pendingSubmissions + corrections + conflicts + flagged;
  }, [isAdmin, adminData]);

  const canEnterResults = hasPermission('submit_results');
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

  const leadOverview = useMemo(() => {
    const pres =
      snapshot.contests.find((c) => c.category === 'presidential' && c.is_enabled) ??
      snapshot.contests.find((c) => c.is_enabled);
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

  const staffTasks = useMemo(() => {
    const tasks: Array<{
      id: StaffSection;
      title: string;
      subtitle: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: number;
    }> = [];

    if (canEnterResults) {
      tasks.push({
        id: 'submit',
        title: 'Submit results',
        subtitle: 'Enter or update cumulative Area Council figures.',
        icon: ClipboardEdit,
      });
    }

    tasks.push({
      id: 'incident',
      title: 'Report incident',
      subtitle: 'Log accreditation issues, delays, or disruptions.',
      icon: AlertCircle,
    });

    tasks.push({
      id: 'history',
      title: 'Submission history',
      subtitle: 'Review submitted records, statuses, and offline sync.',
      icon: History,
    });

    if (isAdmin) {
      tasks.push({
        id: 'admin',
        title: 'Administration',
        subtitle: 'Exceptions, official declarations, candidates, staff, and settings.',
        icon: ShieldCheck,
        badge: pendingExceptionsCount,
      });
    }

    return tasks;
  }, [canEnterResults, isAdmin, pendingExceptionsCount]);

  const handleLoadFictionalPractice = async () => {
    setPracticeBusy(true);
    setPracticeNotice(null);
    try {
      const res = await seedDemoPracticeResultsRpc();
      await onDataMutated();
      setPracticeNotice({
        type: 'success',
        text: `Loaded sample practice results (${res.seeded_results} council records).`,
      });
    } catch (err) {
      setPracticeNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not load sample practice results.'),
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
        text: 'Practice Mode data reset. Live election records were not affected.',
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
    <div className="min-h-screen overflow-x-hidden bg-[#F4F6F8] text-[#172B24]">
      {/* Compact Practice Mode Bar */}
      {environment === 'demo' && (
        <div className="border-b border-[#B45309]/30 bg-amber-50 px-4 py-2 text-amber-950 no-print">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-[12px] sm:text-[13px]">
            <div className="flex items-center gap-2 font-medium">
              <FlaskConical className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
              <span>Practice Mode — Fictional training data</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    disabled={practiceBusy}
                    onClick={() => void handleLoadFictionalPractice()}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#14532D] px-3 text-[12px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Load sample</span>
                  </button>
                  <button
                    type="button"
                    disabled={practiceBusy}
                    onClick={() => setConfirmResetPractice(true)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#B45309]/35 bg-white px-3 text-[12px] font-medium text-amber-950 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onSwitchEnvironment('production')}
                className="min-h-[36px] rounded-lg bg-amber-900 px-3 text-[12px] font-medium text-white hover:bg-amber-950 whitespace-nowrap"
              >
                Switch to Live
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Staff Header */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.03)] no-print">
        <div className="mx-auto flex min-h-[60px] max-w-6xl items-center justify-between gap-2 px-3 py-1.5 sm:px-6">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex min-w-0 items-center gap-2.5 text-left"
          >
            <img
              src="/party-logos/apc.jpg"
              alt="APC official logo"
              className="h-9 w-9 shrink-0 rounded-lg border border-[#E2E8EE] bg-white object-contain p-0.5"
            />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[14px] font-semibold tracking-tight text-[#172B24] sm:text-[15px]">
                FCT-ECC Staff
              </div>
              <div className="truncate text-[11px] text-[#5C6E66]">APC Support Group Initiative</div>
            </div>
          </button>

          {(!isOnline || syncStatus === 'pending_sync' || syncStatus === 'conflict_detected') && (
            <div className="hidden items-center gap-1.5 text-[12px] font-medium text-[#B45309] lg:flex">
              <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{SYNC_LABELS[syncStatus]}</span>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onGoToPublicSite}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-white px-2.5 text-[13px] font-medium text-[#172B24] hover:border-[#14532D] hover:text-[#14532D] sm:px-3 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
              <span className="hidden sm:inline">Public dashboard</span>
              <span className="sm:hidden">Public</span>
            </button>

            {canUsePracticeMode && environment !== 'demo' && (
              <button
                type="button"
                onClick={() => onSwitchEnvironment('demo')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-white px-2.5 text-[13px] font-medium text-[#172B24] hover:border-[#B45309] whitespace-nowrap"
              >
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
                <span className="hidden md:inline">Practice</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onRefresh()}
              aria-label="Refresh data"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E2E8EE] bg-white text-[#172B24] hover:bg-[#F4F6F8]"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8EE] bg-white px-2.5 text-[13px] font-medium text-[#172B24] hover:bg-[#F4F6F8] whitespace-nowrap"
            >
              <LogOut className="h-4 w-4 text-[#5C6E66]" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
        {practiceNotice && (
          <div
            role="status"
            className={`mb-4 rounded-lg border px-3.5 py-2.5 text-[13px] font-medium ${
              practiceNotice.type === 'error'
                ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
                : 'border-[#247A52]/30 bg-white text-[#123C2D]'
            }`}
          >
            {practiceNotice.text}
          </div>
        )}

        {/* Back to Staff Home when inside a task */}
        {section !== 'home' && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSection('home')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#123C2D]" />
              <span>Staff home</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenReports}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
              >
                <Download className="h-3.5 w-3.5 text-[#123C2D]" />
                <span>Reports</span>
              </button>
              <button
                type="button"
                onClick={onOpenTvMode}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
              >
                <Tv className="h-3.5 w-3.5 text-[#123C2D]" />
                <span>TV Mode</span>
              </button>
            </div>
          </div>
        )}

        {/* STAFF HOME */}
        {section === 'home' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-[12px] font-medium text-[#123C2D]">
                  {ROLE_NAMES[effectiveRole] ?? effectiveRole} ·{' '}
                  {environment === 'demo' ? 'Practice Mode' : 'Live 2027 Election'}
                </div>
                <h1 className="mt-0.5 text-[20px] font-semibold tracking-tight text-[#202B26] sm:text-[22px]">
                  {profile?.full_name}
                </h1>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenReports}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
                >
                  <Download className="h-3.5 w-3.5 text-[#123C2D]" />
                  <span>Reports</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTvMode}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
                >
                  <Tv className="h-3.5 w-3.5 text-[#123C2D]" />
                  <span>TV Mode</span>
                </button>
              </div>
            </div>

            {/* Officer Assigned Area Council Banner */}
            {!isAdmin && hasActiveCouncilAssignment && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#247A52]/30 bg-white px-4 py-2.5 text-[13px]">
                <span className="text-[#66736D]">
                  Assigned Area Council:{' '}
                  <strong className="font-semibold text-[#123C2D]">
                    {assignedCouncils.map((c) => c.name).join(', ')}
                  </strong>
                </span>
                <span className="text-[12px] font-medium text-[#247A52]">Authorised for result submission</span>
              </div>
            )}

            {!hasActiveCouncilAssignment && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-[#B45309]/35 bg-amber-50 px-3.5 py-2.5 text-[13px] font-medium text-amber-950"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                <span>
                  No Area Council assigned yet. An administrator must assign your council before you can submit results.
                </span>
              </div>
            )}

            {/* Compact 2×2 / 4-col Operational KPI Row */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-[#E2E8E4] bg-white p-3.5">
                <div className="text-[12px] text-[#66736D]">Election status</div>
                <div className="mt-1 text-[16px] font-semibold text-[#202B26]">
                  {MODE_LABELS[electionMode] ?? electionMode}
                </div>
                {countdownParts && !countdownParts.isComplete ? (
                  <div className="font-data mt-0.5 text-[11px] font-medium text-[#123C2D]">
                    {formatCountdownCompact(countdownParts)}
                  </div>
                ) : !targetDate && isAdmin ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminTab('settings');
                      setSection('admin');
                    }}
                    className="mt-0.5 text-[11px] font-medium text-[#123C2D] hover:underline"
                  >
                    Set election date
                  </button>
                ) : null}
              </div>

              <div className="rounded-lg border border-[#E2E8E4] bg-white p-3.5">
                <div className="text-[12px] text-[#66736D]">Area Councils reporting</div>
                <div className="font-data mt-1 text-[22px] font-semibold leading-tight text-[#123C2D]">
                  {leadOverview
                    ? `${leadOverview.reportedCouncilCount}/${leadOverview.applicableCouncilCount}`
                    : '0/6'}
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E8E4] bg-white p-3.5">
                <div className="text-[12px] text-[#66736D]">Exceptions / review</div>
                <div className="font-data mt-1 text-[22px] font-semibold leading-tight text-[#202B26]">
                  {pendingExceptionsCount}
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E8E4] bg-white p-3.5">
                <div className="text-[12px] text-[#66736D]">Declared contests</div>
                <div className="font-data mt-1 text-[22px] font-semibold leading-tight text-[#202B26]">
                  {snapshot.declarations.length}/{snapshot.contests.filter((c) => c.is_enabled).length}
                </div>
              </div>
            </div>

            {/* Clean Task Cards */}
            <div className="grid gap-3 sm:grid-cols-2">
              {staffTasks.map((task) => {
                const Icon = task.icon;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => setSection(task.id)}
                    className="group flex items-start gap-3.5 rounded-lg border border-[#E2E8E4] bg-white p-4 text-left transition-colors hover:border-[#123C2D]"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#F5F7F6] text-[#123C2D] transition-colors group-hover:bg-[#123C2D] group-hover:text-white">
                      <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-[15px] font-semibold text-[#202B26]">{task.title}</h2>
                        {task.badge && task.badge > 0 ? (
                          <span className="font-data rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            {task.badge}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#66736D]">{task.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TASK 1: SUBMIT RESULTS */}
        {section === 'submit' && canEnterResults && (
          <ResultEntryWorkspace
            snapshot={snapshot}
            adminData={adminData}
            isOnline={isOnline}
            initialView="submit"
            onDataMutated={onDataMutated}
          />
        )}

        {/* TASK 2: REPORT INCIDENT */}
        {section === 'incident' && (
          <IncidentReportPanel snapshot={snapshot} onDataMutated={onDataMutated} />
        )}

        {/* TASK 3: SUBMISSION HISTORY */}
        {section === 'history' && (
          <ResultEntryWorkspace
            snapshot={snapshot}
            adminData={adminData}
            isOnline={isOnline}
            initialView="history"
            onDataMutated={onDataMutated}
          />
        )}

        {/* TASK 4: ADMINISTRATION (Admins & Super Admins Only) */}
        {section === 'admin' && isAdmin && adminData && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8E4] pb-3">
              {(
                [
                  {
                    id: 'exceptions' as const,
                    label:
                      pendingExceptionsCount > 0
                        ? `Exceptions & Declarations (${pendingExceptionsCount})`
                        : 'Exceptions & Declarations',
                    icon: CheckCircle2,
                  },
                  { id: 'candidates' as const, label: 'Manage Candidates', icon: Vote },
                  { id: 'staff' as const, label: 'Staff & Assignments', icon: Users },
                  { id: 'settings' as const, label: 'Election Settings', icon: Settings },
                  { id: 'live_view' as const, label: 'Live View', icon: BarChart2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = adminTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAdminTab(tab.id)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#123C2D] bg-[#123C2D] text-white'
                        : 'border-[#E2E8E4] bg-white text-[#202B26] hover:border-[#123C2D]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {adminTab === 'exceptions' && (
              <ApproveResultsView
                snapshot={snapshot}
                adminData={adminData}
                onRefresh={onRefresh}
              />
            )}

            {adminTab === 'candidates' && (
              <ManageCandidatesView
                snapshot={snapshot}
                adminData={adminData}
                onRefresh={onRefresh}
              />
            )}

            {adminTab === 'staff' && (
              <ManageStaffView
                snapshot={snapshot}
                adminData={adminData}
                onRefresh={onRefresh}
                onSwitchEnvironment={onSwitchEnvironment}
              />
            )}

            {adminTab === 'settings' && (
              <ManageSettingsView
                snapshot={snapshot}
                adminData={adminData}
                onRefresh={onRefresh}
                onSwitchEnvironment={onSwitchEnvironment}
              />
            )}

            {adminTab === 'live_view' && (
              <PublicDashboard
                snapshot={snapshot}
                highlightedEventIds={highlightedEventIds}
                cachedTimestamp={cachedTimestamp}
                isOnline={isOnline}
              />
            )}
          </div>
        )}
      </main>

      <ConfirmDialog
        isOpen={confirmResetPractice}
        title="Reset Practice Mode data?"
        description="This removes all fictional practice results, declarations, and incidents in Practice Mode. Live election records are never affected."
        confirmLabel="Reset Practice Data"
        tone="danger"
        busy={practiceBusy}
        onCancel={() => setConfirmResetPractice(false)}
        onConfirm={() => void handleResetPracticeData()}
      />
    </div>
  );
};
