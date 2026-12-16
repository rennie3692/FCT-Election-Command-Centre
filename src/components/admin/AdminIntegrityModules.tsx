import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  FileWarning,
  GitCompareArrows,
  LockOpen,
  ShieldCheck,
  Trash2,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  deleteDemoSubmissionRpc,
  dismissFlaggedSubmissionRpc,
  recordOfficialDeclarationRpc,
  reopenOfficialDeclarationRpc,
  resolveResultConflictRpc,
  reviewCorrectionRequestRpc,
  reviewPendingSubmissionRpc,
  verifyCurrentResultRpc,
  type AdminWorkspaceData,
} from '../../lib/api';
import { formatPercent, formatVoteNumber, isVerifiedResult } from '../../lib/calculations';
import { formatUserFriendlyError } from '../../lib/feedback';
import type { DashboardSnapshot } from '../../types/election';
import { ConfirmDialog, StatusLabel } from '../CivicPrimitives';

interface IntegrityProps {
  moduleId: string;
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onRefresh: () => Promise<void>;
  onNotice: (type: 'success' | 'error', text: string) => void;
  onNavigateModule?: (moduleId: string) => void;
}

export const AdminIntegrityModules: React.FC<IntegrityProps> = ({
  moduleId,
  snapshot,
  adminData,
  onRefresh,
  onNotice,
  onNavigateModule,
}) => {
  const { isSuperAdmin } = useAuth();
  const env = snapshot.environment;
  const [busy, setBusy] = useState(false);

  // Official Declaration form
  const [declContestId, setDeclContestId] = useState(snapshot.contests[0]?.id ?? '');
  const [declWinnerId, setDeclWinnerId] = useState('');
  const [declTime, setDeclTime] = useState(() => new Date().toISOString().slice(0, 16));
  const [declSource, setDeclSource] = useState('');
  const [declNotes, setDeclNotes] = useState('');
  const [reopenReasons, setReopenReasons] = useState<Record<string, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const pageSize = 20;

  // Confirmation prompts for critical actions
  const [confirmDeclareOpen, setConfirmDeclareOpen] = useState(false);
  const [reopenTarget, setReopenTarget] = useState<{ id: string; contestName: string; reason: string } | null>(null);

  const runAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      onNotice('success', okMsg);
    } catch (err) {
      onNotice('error', formatUserFriendlyError(err, 'Unable to complete this action. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const councilName = (id: string) => snapshot.areaCouncils.find((c) => c.id === id)?.short_name ?? id;
  const contestTitle = (id: string) => snapshot.contests.find((c) => c.id === id)?.title ?? id;
  const staffName = (id: string | null | undefined) => {
    if (!id) return 'Staff member';
    return adminData.staffProfiles.find((u) => u.id === id)?.full_name ?? 'Staff member';
  };

  if (moduleId === 'pending_approval') {
    const pendingSubs = adminData.submissions.filter((s) => s.status === 'pending_approval');
    return (
      <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6">
        <h2 className="text-lg font-semibold text-[#11211C]">
          Pending Approval ({pendingSubs.length})
        </h2>
        <p className="mt-1 text-sm text-[#4C635B]">
          Submissions from Data Entry Officers wait here until an administrator approves and publishes them, or returns them for correction with a clear reason. Approved figures appear as independent provisional monitoring results — never as official INEC declarations.
        </p>

        {pendingSubs.length === 0 ? (
          <p className="mt-6 text-sm text-[#4C635B]">
            No officer submissions are waiting for approval right now.
          </p>
        ) : (
          <div className="mt-5 space-y-5">
            {pendingSubs.map((sub) => {
              const voteRows = adminData.submissionPartyVotes.filter((v) => v.submission_id === sub.id);
              const noteVal = reviewNotes[sub.id] ?? '';
              return (
                <div key={sub.id} className="rounded-2xl border border-amber-300 bg-amber-50/40 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-base font-semibold text-[#11211C]">
                        {contestTitle(sub.contest_id)} · {councilName(sub.area_council_id)}
                      </div>
                      <div className="mt-0.5 text-xs text-[#4C635B]">
                        Submitted by <strong className="text-[#11211C]">{staffName(sub.submitted_by)}</strong> on{' '}
                        <span className="font-data">{new Date(sub.created_at).toLocaleString('en-NG')}</span>
                        {sub.ward_name ? ` · Ward: ${sub.ward_name}` : ''}
                        {sub.polling_unit ? ` · Unit: ${sub.polling_unit}` : ''}
                      </div>
                      {sub.evidence_path && (
                        <div className="mt-1 text-xs font-medium text-[#007A4D]">
                          Evidence file attached: {sub.evidence_path.split('/').pop()}
                        </div>
                      )}
                    </div>
                    <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950">
                      Pending Approval
                    </span>
                  </div>

                  {/* Vote Totals Summary */}
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#DCE6E1] bg-white p-3.5 text-xs sm:grid-cols-5">
                    <div>
                      <div className="text-[#4C635B]">Registered</div>
                      <div className="font-data mt-0.5 text-sm font-bold text-[#11211C]">
                        {formatVoteNumber(sub.registered_voters)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#4C635B]">Accredited</div>
                      <div className="font-data mt-0.5 text-sm font-bold text-[#11211C]">
                        {formatVoteNumber(sub.accredited_voters)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#4C635B]">Valid votes</div>
                      <div className="font-data mt-0.5 text-sm font-bold text-[#007A4D]">
                        {formatVoteNumber(sub.manual_valid_votes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#4C635B]">Rejected</div>
                      <div className="font-data mt-0.5 text-sm font-bold text-[#11211C]">
                        {formatVoteNumber(sub.rejected_ballots)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#4C635B]">Total cast</div>
                      <div className="font-data mt-0.5 text-sm font-bold text-[#11211C]">
                        {formatVoteNumber(sub.total_votes_cast)}
                      </div>
                    </div>
                  </div>

                  {/* Candidate-by-candidate breakdown */}
                  {voteRows.length > 0 && (
                    <div className="divide-y divide-[#E8EFEA] rounded-xl border border-[#DCE6E1] bg-white">
                      {voteRows.map((vr) => {
                        const cand = snapshot.candidates.find((c) => c.id === vr.candidate_id);
                        const party = snapshot.parties.find((p) => p.id === vr.party_id);
                        const share = sub.manual_valid_votes > 0 ? (vr.votes / sub.manual_valid_votes) * 100 : null;
                        return (
                          <div key={vr.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
                            <span className="font-medium text-[#11211C]">
                              {party?.abbreviation ?? 'Party'} · {cand?.full_name ?? 'Candidate'}
                            </span>
                            <span className="font-data font-bold text-[#11211C]">
                              {formatVoteNumber(vr.votes)}{' '}
                              {share !== null && (
                                <span className="text-xs font-normal text-[#4C635B]">({formatPercent(share)})</span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Review note & Actions */}
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={noteVal}
                      onChange={(e) => setReviewNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                      placeholder="Review note (required if returning for correction or rejecting)"
                      className="min-h-[44px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
                    />
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () => reviewPendingSubmissionRpc(sub.id, 'approve', noteVal.trim() || 'Approved by administrator'),
                            `Approved and published provisional results for ${councilName(sub.area_council_id)}.`
                          )
                        }
                        className="min-h-[44px] rounded-xl bg-[#007A4D] px-5 text-sm font-medium text-white hover:bg-[#064E3B] disabled:opacity-50"
                      >
                        Approve &amp; Publish
                      </button>

                      <button
                        type="button"
                        disabled={busy || !noteVal.trim()}
                        onClick={() =>
                          void runAction(
                            () => reviewPendingSubmissionRpc(sub.id, 'return_for_correction', noteVal.trim()),
                            `Returned ${councilName(sub.area_council_id)} submission for correction.`
                          )
                        }
                        className="min-h-[44px] rounded-xl border border-amber-400 bg-white px-4 text-sm font-medium text-amber-950 hover:bg-amber-50 disabled:opacity-50"
                      >
                        Return for Correction
                      </button>

                      <button
                        type="button"
                        disabled={busy || !noteVal.trim()}
                        onClick={() =>
                          void runAction(
                            () => reviewPendingSubmissionRpc(sub.id, 'reject', noteVal.trim()),
                            `Rejected submission for ${councilName(sub.area_council_id)}.`
                          )
                        }
                        className="min-h-[44px] rounded-xl border border-red-300 bg-white px-4 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  if (moduleId === 'overview') {
    const pendingStaff = adminData.staffProfiles.filter((u) => u.approval_status === 'pending').length;
    const inconsistent = adminData.submissions.filter((s) => s.status === 'flagged_inconsistent').length;
    const pendingCorrections = adminData.corrections.filter((c) => c.status === 'pending').length;
    const openConflicts = adminData.conflicts.filter((c) => c.status === 'open').length;
    const totalAttention = pendingStaff + inconsistent + pendingCorrections + openConflicts;
    const declaredContests = new Set(snapshot.declarations.filter((d) => d.is_active).map((d) => d.contest_id)).size;
    const enabledContests = snapshot.contests.filter((c) => c.is_enabled).length;

    const attentionItems = [
      {
        id: 'corrections',
        label: 'Correction Approvals',
        description: 'Submitted figure decreases awaiting approval',
        count: pendingCorrections,
        icon: AlertTriangle,
      },
      {
        id: 'conflicts',
        label: 'Conflicting Results',
        description: 'Submissions that need a manual decision',
        count: openConflicts,
        icon: GitCompareArrows,
      },
      {
        id: 'inconsistent',
        label: 'Flagged Entries',
        description: 'Submissions with mismatched vote totals',
        count: inconsistent,
        icon: FileWarning,
      },
      {
        id: 'staff',
        label: 'Staff Approvals',
        description: 'New officer accounts waiting to be approved',
        count: pendingStaff,
        icon: UserCog,
      },
    ];

    return (
      <div className="space-y-6">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                Needs Your Attention
              </h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                {totalAttention > 0
                  ? `${totalAttention} ${totalAttention === 1 ? 'item requires' : 'items require'} administrator review.`
                  : 'All queues are clear right now.'}
              </p>
            </div>
            {totalAttention === 0 && (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#008753] dark:text-[#34D399]">
                <CheckCircle2 className="h-4 w-4" />
                Everything up to date
              </span>
            )}
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {attentionItems.map((item) => {
              const Icon = item.icon;
              const needsAction = item.count > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigateModule?.(item.id)}
                  className={`flex min-h-[76px] items-center justify-between gap-4 rounded-xl border p-4 text-left transition-colors ${
                    needsAction
                      ? 'border-amber-300 bg-amber-50/60 hover:bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/25 dark:hover:bg-amber-950/40'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-page)]/50 hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Icon
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        needsAction ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--text-primary)]">{item.label}</div>
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">{item.description}</div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`font-data text-2xl font-bold ${
                        needsAction ? 'text-amber-800 dark:text-amber-300' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {item.count}
                    </span>
                    <ArrowRight className="h-4 w-4 text-[var(--text-muted)]" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="text-base font-bold text-[var(--text-primary)]">Election Progress Summary</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="border-b border-[var(--border-subtle)] pb-3 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-4">
              <div className="text-xs font-medium text-[var(--text-muted)]">Accepted Council Results</div>
              <div className="font-data mt-1 text-2xl font-bold text-[var(--text-primary)]">
                {snapshot.currentResults.length}
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule?.('submissions')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#008753] hover:underline dark:text-[#34D399]"
              >
                View submitted results
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="border-b border-[var(--border-subtle)] pb-3 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-4">
              <div className="text-xs font-medium text-[var(--text-muted)]">Officially Declared Races</div>
              <div className="font-data mt-1 text-2xl font-bold text-[var(--text-primary)]">
                {declaredContests} / {enabledContests}
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule?.('declarations')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#008753] hover:underline dark:text-[#34D399]"
              >
                Manage declarations
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div>
              <div className="text-xs font-medium text-[var(--text-muted)]">Published Incidents</div>
              <div className="font-data mt-1 text-2xl font-bold text-[var(--text-primary)]">
                {snapshot.incidents.length}
              </div>
              <button
                type="button"
                onClick={() => onNavigateModule?.('incidents_admin')}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#008753] hover:underline dark:text-[#34D399]"
              >
                Review incidents
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (moduleId === 'submissions') {
    const paginatedRevs = adminData.revisions.slice(page * pageSize, (page + 1) * pageSize);
    return (
      <div className="space-y-6">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Approved &amp; Verified Monitoring Results</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Published Area Council monitoring results. Verification confirms internal review of the exact version shown and is strictly separate from official INEC declarations.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3">Election</th>
                  <th className="py-2.5 pr-3">Area Council</th>
                  <th className="py-2.5 pr-3">Version</th>
                  <th className="py-2.5 pr-3 text-right">Valid Votes</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {snapshot.currentResults.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-sm text-[var(--text-muted)]">
                      No results have been submitted yet.
                    </td>
                  </tr>
                ) : (
                  snapshot.currentResults.map((res) => {
                    const verified = isVerifiedResult(res);
                    return (
                      <tr key={res.id}>
                        <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">
                          {contestTitle(res.contest_id)}
                        </td>
                        <td className="py-3 pr-3 text-[var(--text-secondary)]">
                          {councilName(res.area_council_id)}
                        </td>
                        <td className="font-data py-3 pr-3 text-xs text-[var(--text-muted)]">
                          v{res.current_version}
                        </td>
                        <td className="font-data py-3 pr-3 text-right font-bold text-[var(--text-primary)]">
                          {formatVoteNumber(res.valid_votes)}
                        </td>
                        <td className="py-3 pr-3">
                          <StatusLabel
                            status={res.reporting_status}
                            verificationLabel={verified ? 'Verified' : 'Provisional'}
                          />
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {isSuperAdmin && !verified && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    () => verifyCurrentResultRpc(res.id, 'Super Admin verified version'),
                                    `Result verified for ${councilName(res.area_council_id)}.`
                                  )
                                }
                                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#008753] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Verify
                              </button>
                            )}
                            {env === 'demo' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    () => deleteDemoSubmissionRpc(res.submission_id),
                                    'Practice submission removed.'
                                  )
                                }
                                className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-red-300 px-2.5 text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                                title="Delete Practice Record"
                                aria-label="Delete Practice Record"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Submission History</h3>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Every submitted version is kept for record-keeping. Only the latest version counts toward totals.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2 pr-3">Date &amp; Time</th>
                  <th className="py-2 pr-3">Election</th>
                  <th className="py-2 pr-3">Area Council</th>
                  <th className="py-2 pr-3">Version</th>
                  <th className="py-2 pr-3">Update Type</th>
                  <th className="py-2 text-right">Valid Votes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {paginatedRevs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-sm text-[var(--text-muted)]">
                      No submission history recorded yet.
                    </td>
                  </tr>
                ) : (
                  paginatedRevs.map((rev) => (
                    <tr key={rev.id}>
                      <td className="font-data py-2.5 pr-3 text-xs text-[var(--text-muted)]">
                        {new Date(rev.recorded_at).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-primary)]">{contestTitle(rev.contest_id)}</td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        {councilName(rev.area_council_id)}
                      </td>
                      <td className="font-data py-2.5 pr-3 text-xs">v{rev.version_number}</td>
                      <td className="py-2.5 pr-3 text-xs capitalize text-[var(--text-secondary)]">
                        {rev.change_type.replace(/_/g, ' ')}
                      </td>
                      <td className="font-data py-2.5 text-right font-semibold text-[var(--text-primary)]">
                        {formatVoteNumber(rev.valid_votes)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {adminData.revisions.length > pageSize && (
            <div className="mt-4 flex items-center justify-end gap-2 text-sm">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="min-h-[40px] rounded-lg border border-[var(--border-strong)] px-3.5 text-xs font-semibold disabled:opacity-50"
              >
                Previous
              </button>
              <span className="font-data px-2 text-xs text-[var(--text-muted)]">Page {page + 1}</span>
              <button
                type="button"
                disabled={(page + 1) * pageSize >= adminData.revisions.length}
                onClick={() => setPage((p) => p + 1)}
                className="min-h-[40px] rounded-lg border border-[var(--border-strong)] px-3.5 text-xs font-semibold disabled:opacity-50"
              >
                Next
              </button>
            </div>
          )}
        </section>
      </div>
    );
  }

  if (moduleId === 'inconsistent') {
    const flagged = adminData.submissions.filter((s) => s.status === 'flagged_inconsistent');
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Flagged Entries ({flagged.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          These submissions have mismatched vote totals and are excluded from public counts until corrected.
        </p>
        {flagged.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--text-muted)]">No flagged entries waiting for review.</p>
        ) : (
          <div className="mt-5 space-y-4">
            {flagged.map((sub) => (
              <div
                key={sub.id}
                className="rounded-xl border border-red-200 bg-red-50/50 p-4 text-sm dark:border-red-900/50 dark:bg-red-950/20"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-[var(--text-primary)]">
                    {contestTitle(sub.contest_id)} · {councilName(sub.area_council_id)}
                  </div>
                  <div className="font-data text-xs text-[var(--text-muted)]">
                    {new Date(sub.created_at).toLocaleString('en-NG')}
                  </div>
                </div>
                <div className="font-data mt-2 text-xs text-[var(--text-secondary)]">
                  Entered Valid: {formatVoteNumber(sub.manual_valid_votes)} · Party Total:{' '}
                  {formatVoteNumber(sub.calculated_valid_votes)} · Rejected: {formatVoteNumber(sub.rejected_ballots)} ·
                  Cast: {formatVoteNumber(sub.total_votes_cast)} · Accredited:{' '}
                  {formatVoteNumber(sub.accredited_voters)}
                </div>
                <ul className="mt-2.5 list-disc space-y-1 pl-5 text-xs text-red-800 dark:text-red-300">
                  {(sub.discrepancy_messages ?? []).map((m, idx) => (
                    <li key={idx}>{m}</li>
                  ))}
                </ul>
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => dismissFlaggedSubmissionRpc(sub.id, 'Dismissed by administrator after discrepancy review'),
                        'Flagged entry dismissed and logged.'
                      )
                    }
                    className="min-h-[44px] rounded-xl border border-red-300 bg-white px-4 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Dismiss Entry
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (moduleId === 'corrections') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Correction Approvals ({adminData.corrections.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          When an officer reduces a previously entered vote figure, it waits here until you approve or reject it.
        </p>
        {adminData.corrections.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--text-muted)]">No correction requests recorded.</p>
        ) : (
          <div className="mt-5 space-y-4">
            {adminData.corrections.map((req) => (
              <div
                key={req.id}
                className="rounded-xl border border-[var(--border-subtle)] p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {contestTitle(req.contest_id)} · {councilName(req.area_council_id)}
                  </span>
                  <span className="text-xs font-medium capitalize text-[var(--text-muted)]">
                    {req.status}
                  </span>
                </div>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">Reason given:</strong> {req.reason}
                </p>
                {req.status === 'pending' && (
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => reviewCorrectionRequestRpc(req.id, true, 'Approved by Administrator'),
                          'Correction approved and published.'
                        )
                      }
                      className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
                    >
                      Approve &amp; Publish
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => reviewCorrectionRequestRpc(req.id, false, 'Rejected by Administrator'),
                          'Correction request rejected.'
                        )
                      }
                      className="min-h-[44px] rounded-xl border border-red-300 px-4 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  if (moduleId === 'conflicts') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Conflicting Results ({adminData.conflicts.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          When two submissions arrive out of order, existing results stay protected until you choose which version to keep.
        </p>
        {adminData.conflicts.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--text-muted)]">No conflicting results detected.</p>
        ) : (
          <div className="mt-5 space-y-4">
            {adminData.conflicts.map((conf) => (
              <div key={conf.id} className="rounded-xl border border-[var(--border-subtle)] p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {contestTitle(conf.contest_id)} · {councilName(conf.area_council_id)}
                  </span>
                  <span className="text-xs font-medium capitalize text-[var(--text-muted)]">
                    {conf.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{conf.conflict_reason}</p>
                {conf.status === 'open' && (
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () =>
                            resolveResultConflictRpc(
                              conf.id,
                              'retain_existing',
                              'Administrator verified existing accepted version.'
                            ),
                          'Conflict resolved. Existing published result kept.'
                        )
                      }
                      className="min-h-[44px] rounded-xl border border-[var(--border-strong)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                    >
                      Keep Existing Result
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () =>
                            resolveResultConflictRpc(
                              conf.id,
                              'accept_incoming',
                              'Administrator accepted incoming submission as authoritative.'
                            ),
                          'Conflict resolved. New submission published.'
                        )
                      }
                      className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
                    >
                      Publish Incoming Result
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  // Official Declarations & Super Admin Reopening
  const selectedDeclContestId = declContestId || snapshot.contests[0]?.id || '';
  const selectedDeclContestName = contestTitle(selectedDeclContestId);
  const declCandidates = snapshot.candidates.filter((c) => c.contest_id === selectedDeclContestId);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Record Official Declaration</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Recording an official declaration locks the election&apos;s results and marks them as Officially Declared on the public dashboard.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-[var(--text-primary)]">Election</label>
            <select
              value={selectedDeclContestId}
              onChange={(e) => setDeclContestId(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
            >
              {snapshot.contests
                .filter((c) => c.is_enabled)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--text-primary)]">
              Officially Declared Winner (optional)
            </label>
            <select
              value={declWinnerId}
              onChange={(e) => setDeclWinnerId(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
            >
              <option value="">Select declared candidate</option>
              {declCandidates.map((c) => {
                const p = snapshot.parties.find((pt) => pt.id === c.party_id);
                return (
                  <option key={c.id} value={c.id}>
                    {p?.abbreviation} — {c.full_name}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--text-primary)]">
              Declaration Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={declTime}
              onChange={(e) => setDeclTime(e.target.value)}
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[var(--text-primary)]">
              Official Source Reference
            </label>
            <input
              type="text"
              value={declSource}
              onChange={(e) => setDeclSource(e.target.value)}
              placeholder="e.g., INEC Returning Officer Declaration Sheet Ref..."
              className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-[var(--text-primary)]">
              Remarks (optional)
            </label>
            <textarea
              rows={2}
              value={declNotes}
              onChange={(e) => setDeclNotes(e.target.value)}
              placeholder="Summary of officially declared figures..."
              className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={busy || !declSource.trim() || !snapshot.contests.length}
          onClick={() => setConfirmDeclareOpen(true)}
          className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#064E3B] px-5 text-sm font-semibold text-white hover:bg-[#008753] disabled:opacity-50"
        >
          <Award className="h-4 w-4" />
          Record Official Declaration &amp; Lock Results
        </button>
      </section>

      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h3 className="text-base font-bold text-[var(--text-primary)]">
          Recorded Declarations ({adminData.allDeclarations.length})
        </h3>
        {adminData.allDeclarations.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--text-muted)]">No official declarations recorded yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {adminData.allDeclarations.map((d) => (
              <div key={d.id} className="rounded-xl border border-[var(--border-subtle)] p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-primary)]">{contestTitle(d.contest_id)}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      d.is_active ? 'text-[#008753] dark:text-[#34D399]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {d.is_active ? 'Officially Declared & Locked' : 'Reopened'}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-[var(--text-muted)]">
                  Declared: {new Date(d.declaration_time).toLocaleString('en-NG')} · Source: {d.source_reference}
                </div>
                {d.reopen_reason && (
                  <div className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
                    Reopened reason: {d.reopen_reason}
                  </div>
                )}
                {d.is_active && isSuperAdmin && (
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <input
                      type="text"
                      value={reopenReasons[d.id] ?? ''}
                      onChange={(e) => setReopenReasons((r) => ({ ...r, [d.id]: e.target.value }))}
                      placeholder="Reason to reopen this declared election..."
                      className="min-h-[44px] flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !(reopenReasons[d.id] ?? '').trim()}
                      onClick={() =>
                        setReopenTarget({
                          id: d.id,
                          contestName: contestTitle(d.contest_id),
                          reason: (reopenReasons[d.id] ?? '').trim(),
                        })
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-300 px-4 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                    >
                      <LockOpen className="h-4 w-4" />
                      Reopen Result
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={confirmDeclareOpen}
        title="Lock and declare official results?"
        description={`This will mark ${selectedDeclContestName} as Officially Declared and lock all Area Council results for this race. Only a Super Administrator can reopen it later.`}
        confirmLabel="Yes, Lock & Declare"
        busy={busy}
        onCancel={() => setConfirmDeclareOpen(false)}
        onConfirm={() => {
          setConfirmDeclareOpen(false);
          void runAction(async () => {
            await recordOfficialDeclarationRpc({
              environment: env,
              contestId: selectedDeclContestId,
              declaredWinnerCandidateId: declWinnerId || null,
              declaredFigures: { remarks: declNotes.trim() },
              declarationTime: new Date(declTime).toISOString(),
              sourceReference: declSource.trim(),
            });
            setDeclSource('');
            setDeclNotes('');
          }, 'Official declaration recorded and results locked.');
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(reopenTarget)}
        title="Reopen officially declared results?"
        description={
          reopenTarget
            ? `This will unlock ${reopenTarget.contestName} so results can be updated again. Your reason ("${reopenTarget.reason}") will be permanently recorded.`
            : ''
        }
        confirmLabel="Yes, Reopen Results"
        tone="danger"
        busy={busy}
        onCancel={() => setReopenTarget(null)}
        onConfirm={() => {
          if (!reopenTarget) return;
          const target = reopenTarget;
          setReopenTarget(null);
          void runAction(
            () => reopenOfficialDeclarationRpc(target.id, target.reason),
            'Official declaration reopened.'
          );
        }}
      />
    </div>
  );
};
