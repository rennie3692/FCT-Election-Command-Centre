import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudOff,
  History,
  Lock,
  RefreshCw,
  Save,
  Send,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  activateBackupOfficerRpc,
  submitElectionResultRpc,
  syncOfflineSubmissionQueue,
  type AdminWorkspaceData,
} from '../lib/api';
import { formatPercent, formatVoteNumber, validateResultSubmission } from '../lib/calculations';
import { formatUserFriendlyError } from '../lib/feedback';
import {
  deleteOfflineDraft,
  enqueueOfflineSubmission,
  listOfflineDrafts,
  listQueuedSubmissions,
  removeQueuedSubmission,
  saveOfflineDraft,
  type OfflineDraftRecord,
  type QueuedSubmissionRecord,
} from '../lib/offlineDb';
import type { DashboardSnapshot, ReportingStatus, SubmissionPayload } from '../types/election';
import { PartyLogo } from './CivicPrimitives';

interface ResultEntryWorkspaceProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData | null;
  isOnline: boolean;
  initialView?: 'submit' | 'history';
  onDataMutated: () => Promise<void>;
}

interface EntryFormState {
  registeredVoters: string;
  accreditedVoters: string;
  manualValidVotes: string;
  rejectedBallots: string;
  totalVotesCast: string;
  reportingStatus: Exclude<ReportingStatus, 'officially_declared'>;
  correctionReason: string;
  partyVotes: Record<string, string>;
}

function sanitizeDigits(val: string): string {
  const digits = val.replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

function parseNonNegInt(val: string): number {
  const cleaned = val.replace(/[^0-9]/g, '');
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function friendlySubmissionStatus(status: string): { label: string; cls: string } {
  switch (status) {
    case 'accepted':
      return { label: 'Published', cls: 'text-[#247A52]' };
    case 'superseded':
      return { label: 'Superseded', cls: 'text-[#66736D]' };
    case 'pending_correction_approval':
      return { label: 'Correction pending', cls: 'text-[#B45309]' };
    case 'conflict_pending':
      return { label: 'Conflict review', cls: 'text-[#B45309]' };
    case 'pending_approval':
      return { label: 'Pending review', cls: 'text-[#B45309]' };
    case 'returned_for_correction':
      return { label: 'Returned', cls: 'text-[#B45309]' };
    case 'flagged_inconsistent':
      return { label: 'Flagged inconsistent', cls: 'text-[#DC2626]' };
    case 'rejected':
      return { label: 'Rejected', cls: 'text-[#DC2626]' };
    default:
      return { label: status, cls: 'text-[#66736D]' };
  }
}

export const ResultEntryWorkspace: React.FC<ResultEntryWorkspaceProps> = ({
  snapshot,
  adminData,
  isOnline,
  initialView = 'submit',
  onDataMutated,
}) => {
  const { profile, canSubmitForCouncil, hasPermission, isAdmin, assignments } = useAuth();
  const env = snapshot.environment;

  const [activeView, setActiveView] = useState<'submit' | 'history'>(initialView);

  useEffect(() => {
    setActiveView(initialView);
  }, [initialView]);

  const authorisedCouncils = useMemo(
    () =>
      snapshot.areaCouncils
        .filter((ac) => ac.is_active && canSubmitForCouncil(env, ac.id))
        .sort((a, b) => a.short_name.localeCompare(b.short_name)),
    [snapshot.areaCouncils, canSubmitForCouncil, env]
  );

  const availableContests = useMemo(() => {
    const authIds = new Set(authorisedCouncils.map((c) => c.id));
    const allowedContestIds = new Set(
      snapshot.contestGeoAssignments
        .filter((g) => authIds.has(g.area_council_id))
        .map((g) => g.contest_id)
    );
    return snapshot.contests
      .filter((c) => c.is_enabled && allowedContestIds.has(c.id))
      .sort((a, b) => a.display_order - b.display_order);
  }, [authorisedCouncils, snapshot.contestGeoAssignments, snapshot.contests]);

  const [selectedContestId, setSelectedContestId] = useState<string>('');
  const [selectedCouncilId, setSelectedCouncilId] = useState<string>('');
  const [form, setForm] = useState<EntryFormState | null>(null);
  const [preloadNote, setPreloadNote] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<OfflineDraftRecord[]>([]);
  const [queue, setQueue] = useState<QueuedSubmissionRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const [showBackupPanel, setShowBackupPanel] = useState(false);
  const [backupUserId, setBackupUserId] = useState('');
  const [backupReason, setBackupReason] = useState('');
  const [activatingBackup, setActivatingBackup] = useState(false);

  const canEditRegVoters = isAdmin || hasPermission('edit_registered_voters');
  const canSubmit = hasPermission('submit_results');

  const councilsForSelectedContest = useMemo(() => {
    if (!selectedContestId) return authorisedCouncils;
    const allowedIds = new Set(
      snapshot.contestGeoAssignments
        .filter((g) => g.contest_id === selectedContestId)
        .map((g) => g.area_council_id)
    );
    return authorisedCouncils.filter((ac) => allowedIds.has(ac.id));
  }, [selectedContestId, authorisedCouncils, snapshot.contestGeoAssignments]);

  const refreshLocalStores = async () => {
    const [d, q] = await Promise.all([listOfflineDrafts(env), listQueuedSubmissions(env)]);
    setDrafts(d);
    setQueue(q);
  };

  useEffect(() => {
    void refreshLocalStores();
  }, [env]);

  // Default to first available contest (Presidential first)
  useEffect(() => {
    if (availableContests.length === 0) return;
    if (!selectedContestId || !availableContests.some((c) => c.id === selectedContestId)) {
      const pres = availableContests.find((c) => c.category === 'presidential');
      setSelectedContestId(pres?.id ?? availableContests[0].id);
    }
  }, [availableContests, selectedContestId]);

  // Auto-select council when contest changes or only 1 council is authorised
  useEffect(() => {
    if (councilsForSelectedContest.length === 0) {
      setSelectedCouncilId('');
      return;
    }
    if (!selectedCouncilId || !councilsForSelectedContest.some((c) => c.id === selectedCouncilId)) {
      setSelectedCouncilId(councilsForSelectedContest[0].id);
    }
  }, [councilsForSelectedContest, selectedCouncilId]);

  const buildPreloadedForm = (
    contestId: string,
    councilId: string,
    existingDraft?: OfflineDraftRecord
  ): { state: EntryFormState; note: string | null } => {
    const current = snapshot.currentResults.find(
      (r) => r.contest_id === contestId && r.area_council_id === councilId
    );
    const regStat = snapshot.registeredVoters.find((rv) => rv.area_council_id === councilId);
    const contestCandidates = snapshot.candidates.filter(
      (c) => c.contest_id === contestId && c.is_active && c.is_eligible
    );

    if (existingDraft) {
      const voteMap: Record<string, string> = {};
      for (const cand of contestCandidates) {
        const match = existingDraft.payload.partyVotes.find((pv) => pv.candidate_id === cand.id);
        voteMap[cand.id] = match !== undefined ? String(match.votes) : '0';
      }
      return {
        state: {
          registeredVoters: String(existingDraft.payload.registeredVoters),
          accreditedVoters: String(existingDraft.payload.accreditedVoters),
          manualValidVotes: String(existingDraft.payload.manualValidVotes),
          rejectedBallots: String(existingDraft.payload.rejectedBallots),
          totalVotesCast: String(existingDraft.payload.totalVotesCast),
          reportingStatus: existingDraft.payload.reportingStatus,
          correctionReason: existingDraft.payload.correctionReason ?? '',
          partyVotes: voteMap,
        },
        note: `Draft loaded (${new Date(existingDraft.savedAt).toLocaleString('en-NG')}).`,
      };
    }

    const voteMap: Record<string, string> = {};
    for (const cand of contestCandidates) {
      const existingVote = current?.party_votes.find((pv) => pv.candidate_id === cand.id)?.votes;
      voteMap[cand.id] = existingVote !== undefined ? String(existingVote) : '';
    }

    if (current) {
      return {
        state: {
          registeredVoters: String(current.registered_voters),
          accreditedVoters: String(current.accredited_voters),
          manualValidVotes: String(current.valid_votes),
          rejectedBallots: String(current.rejected_ballots),
          totalVotesCast: String(current.total_votes_cast),
          reportingStatus:
            current.reporting_status !== 'officially_declared' ? current.reporting_status : 'partial',
          correctionReason: '',
          partyVotes: voteMap,
        },
        note: `Current figures preloaded (v${current.current_version}). Update cumulative totals as needed.`,
      };
    }

    return {
      state: {
        registeredVoters: String(regStat?.registered_voters ?? 0),
        accreditedVoters: '',
        manualValidVotes: '',
        rejectedBallots: '',
        totalVotesCast: '',
        reportingStatus: 'partial',
        correctionReason: '',
        partyVotes: voteMap,
      },
      note: null,
    };
  };

  // Preload form whenever contest or council selection changes
  useEffect(() => {
    if (!selectedContestId || !selectedCouncilId) {
      setForm(null);
      setPreloadNote(null);
      return;
    }
    const existingDraft = drafts.find(
      (d) => d.contestId === selectedContestId && d.areaCouncilId === selectedCouncilId && d.environment === env
    );
    const { state, note } = buildPreloadedForm(selectedContestId, selectedCouncilId, existingDraft);
    setForm(state);
    setPreloadNote(note);
  }, [selectedContestId, selectedCouncilId, snapshot.currentResults, snapshot.registeredVoters, env]);

  const selectedContest = useMemo(
    () => snapshot.contests.find((c) => c.id === selectedContestId) ?? null,
    [snapshot.contests, selectedContestId]
  );

  const selectedCouncil = useMemo(
    () => snapshot.areaCouncils.find((c) => c.id === selectedCouncilId) ?? null,
    [snapshot.areaCouncils, selectedCouncilId]
  );

  const prevAccepted = useMemo(
    () =>
      selectedContestId && selectedCouncilId
        ? snapshot.currentResults.find(
            (r) => r.contest_id === selectedContestId && r.area_council_id === selectedCouncilId
          ) ?? null
        : null,
    [snapshot.currentResults, selectedContestId, selectedCouncilId]
  );

  const contestCandidates = useMemo(() => {
    if (!selectedContestId) return [];
    const partyById = new Map(snapshot.parties.map((p) => [p.id, p]));
    return snapshot.candidates
      .filter((c) => c.contest_id === selectedContestId && c.is_active && c.is_eligible)
      .map((c) => ({ candidate: c, party: partyById.get(c.party_id) }))
      .filter((x): x is { candidate: typeof x.candidate; party: NonNullable<typeof x.party> } => Boolean(x.party))
      .sort((a, b) => a.party.ballot_order - b.party.ballot_order);
  }, [selectedContestId, snapshot.candidates, snapshot.parties]);

  const unresolvedCourtOrderCount = useMemo(() => {
    if (!selectedContestId) return 0;
    return snapshot.candidates.filter(
      (c) =>
        c.contest_id === selectedContestId &&
        c.is_active &&
        !c.is_eligible &&
        c.candidate_status === 'court_order_pending'
    ).length;
  }, [selectedContestId, snapshot.candidates]);

  const validation = useMemo(() => {
    if (!form) return null;
    return validateResultSubmission({
      registeredVoters: parseNonNegInt(form.registeredVoters),
      accreditedVoters: parseNonNegInt(form.accreditedVoters),
      manualValidVotes: parseNonNegInt(form.manualValidVotes),
      rejectedBallots: parseNonNegInt(form.rejectedBallots),
      totalVotesCast: parseNonNegInt(form.totalVotesCast),
      partyVotes: contestCandidates.map((x) => ({
        candidate_id: x.candidate.id,
        votes: parseNonNegInt(form.partyVotes[x.candidate.id] ?? '0'),
      })),
      previousAccepted: prevAccepted,
    });
  }, [form, contestCandidates, prevAccepted]);

  const buildPayload = (): SubmissionPayload | null => {
    if (!form || !selectedContestId || !selectedCouncilId) return null;
    return {
      environment: env,
      clientSubmissionId: crypto.randomUUID(),
      contestId: selectedContestId,
      areaCouncilId: selectedCouncilId,
      baseVersion: prevAccepted?.current_version ?? 0,
      reportingStatus: form.reportingStatus,
      registeredVoters: parseNonNegInt(form.registeredVoters),
      accreditedVoters: parseNonNegInt(form.accreditedVoters),
      manualValidVotes: parseNonNegInt(form.manualValidVotes),
      rejectedBallots: parseNonNegInt(form.rejectedBallots),
      totalVotesCast: parseNonNegInt(form.totalVotesCast),
      partyVotes: contestCandidates.map((x) => ({
        candidate_id: x.candidate.id,
        party_id: x.candidate.party_id,
        votes: parseNonNegInt(form.partyVotes[x.candidate.id] ?? '0'),
      })),
      correctionReason: form.correctionReason.trim() || undefined,
    };
  };

  const handleSaveDraft = async () => {
    const payload = buildPayload();
    if (!payload || !selectedContest || !selectedCouncil) return;
    const { clientSubmissionId: _ignore, ...rest } = payload;
    await saveOfflineDraft({
      key: `${env}:${selectedContest.id}:${selectedCouncil.id}`,
      environment: env,
      contestId: selectedContest.id,
      areaCouncilId: selectedCouncil.id,
      contestTitle: selectedContest.title,
      areaCouncilName: selectedCouncil.short_name,
      payload: rest,
      savedAt: new Date().toISOString(),
    });
    await refreshLocalStores();
    setFeedback({ type: 'success', text: `Draft saved for ${selectedCouncil.short_name}.` });
  };

  const handleResumeDraft = (draft: OfflineDraftRecord) => {
    setSelectedContestId(draft.contestId);
    setSelectedCouncilId(draft.areaCouncilId);
    const { state, note } = buildPreloadedForm(draft.contestId, draft.areaCouncilId, draft);
    setForm(state);
    setPreloadNote(note);
    setFeedback(null);
    setActiveView('submit');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = buildPayload();
    if (!payload || !selectedContest || !selectedCouncil || !validation) return;
    setFeedback(null);

    if (prevAccepted?.is_locked) {
      setFeedback({
        type: 'error',
        text: 'This council is officially declared and locked. Only a Super Administrator can reopen it.',
      });
      return;
    }

    if (validation.isValid && validation.isDownwardCorrection && !form?.correctionReason.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter a correction reason because one or more figures are lower than the previous submission.',
      });
      return;
    }

    setSubmitting(true);
    try {
      if (!isOnline) {
        await enqueueOfflineSubmission({
          clientSubmissionId: payload.clientSubmissionId,
          environment: env,
          contestTitle: selectedContest.title,
          areaCouncilName: selectedCouncil.short_name,
          payload,
          syncState: 'pending',
          serverMessage: 'Queued offline — will sync automatically when online.',
          queuedAt: new Date().toISOString(),
          syncedAt: null,
        });
        await deleteOfflineDraft(`${env}:${selectedContest.id}:${selectedCouncil.id}`);
        await refreshLocalStores();
        setFeedback({
          type: 'warning',
          text: `Saved offline for ${selectedCouncil.short_name}. Will sync automatically when online.`,
        });
        return;
      }

      const res = await submitElectionResultRpc(payload);
      await deleteOfflineDraft(`${env}:${selectedContest.id}:${selectedCouncil.id}`);
      await refreshLocalStores();
      await onDataMutated();

      if (res.duplicate) {
        setFeedback({ type: 'warning', text: 'Duplicate submission prevented.' });
      } else if (res.status === 'accepted') {
        setFeedback({
          type: 'success',
          text: `Results published for ${selectedCouncil.short_name} (${selectedContest.title}).`,
        });
      } else if (res.status === 'pending_correction_approval') {
        setFeedback({
          type: 'warning',
          text: `Downward correction recorded for ${selectedCouncil.short_name}. Requires administrator approval before updating published figures.`,
        });
      } else if (res.status === 'conflict_pending') {
        setFeedback({
          type: 'warning',
          text: `Concurrent update conflict detected. Previous accepted figures remain published until an administrator resolves it.`,
        });
      } else if (res.status === 'flagged_inconsistent') {
        setFeedback({
          type: 'warning',
          text: `Submission flagged as numerically inconsistent and excluded from published totals.`,
        });
      } else {
        setFeedback({ type: 'success', text: 'Results recorded.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not submit results. Save a draft and try again.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncNow = async () => {
    if (!isOnline) return;
    setSyncing(true);
    setFeedback(null);
    try {
      const result = await syncOfflineSubmissionQueue();
      await refreshLocalStores();
      await onDataMutated();
      if (result.conflictCount > 0) {
        setFeedback({
          type: 'warning',
          text: 'Queued items synced; one or more items require administrator review.',
        });
      } else if (result.failedCount > 0) {
        setFeedback({
          type: 'warning',
          text: 'Some queued submissions could not sync yet. Check your connection and retry.',
        });
      } else {
        setFeedback({ type: 'success', text: 'Offline submissions synchronised.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not synchronise offline submissions.'),
      });
    } finally {
      setSyncing(false);
    }
  };

  const isPrimaryForSelected = assignments.some(
    (a) =>
      a.environment === env &&
      a.area_council_id === (selectedCouncilId || authorisedCouncils[0]?.id) &&
      a.assignment_type === 'primary' &&
      a.is_active
  );

  const handleActivateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCouncil = selectedCouncilId || authorisedCouncils[0]?.id;
    if (!backupUserId.trim() || !targetCouncil) return;
    setActivatingBackup(true);
    try {
      await activateBackupOfficerRpc({
        environment: env,
        backupOfficerId: backupUserId.trim(),
        areaCouncilId: targetCouncil,
        reason: backupReason.trim() || 'Backup coverage activated',
      });
      setBackupReason('');
      setBackupUserId('');
      setShowBackupPanel(false);
      await onDataMutated();
      setFeedback({ type: 'success', text: 'Backup officer activated.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not activate backup officer.'),
      });
    } finally {
      setActivatingBackup(false);
    }
  };

  const historySubmissions = useMemo(() => {
    const all = adminData?.submissions ?? [];
    const list = isAdmin ? all : all.filter((s) => s.submitted_by === profile?.id);
    return list.slice(0, 30);
  }, [adminData, isAdmin, profile]);

  const pendingQueueCount = queue.filter((q) => q.syncState === 'pending' || q.syncState === 'failed').length;

  const contestTitleById = useMemo(
    () => new Map(snapshot.contests.map((c) => [c.id, c.title])),
    [snapshot.contests]
  );
  const councilNameById = useMemo(
    () => new Map(snapshot.areaCouncils.map((c) => [c.id, c.short_name])),
    [snapshot.areaCouncils]
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Compact Mode Toggle: Submit vs History */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-[#E2E8EE] bg-white p-1 text-[13px]">
          {canSubmit && (
            <button
              type="button"
              onClick={() => setActiveView('submit')}
              className={`min-h-[44px] rounded-lg px-3.5 font-medium transition-colors ${
                activeView === 'submit'
                  ? 'bg-[#14532D] text-white'
                  : 'text-[#5C6E66] hover:text-[#172B24]'
              }`}
            >
              Submit results
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveView('history')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 font-medium transition-colors ${
              activeView === 'history'
                ? 'bg-[#14532D] text-white'
                : 'text-[#5C6E66] hover:text-[#172B24]'
            }`}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>History</span>
            {(pendingQueueCount > 0 || drafts.length > 0) && (
              <span className="font-data rounded bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-900">
                {pendingQueueCount + drafts.length}
              </span>
            )}
          </button>
        </div>

        {pendingQueueCount > 0 && isOnline && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncNow()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#14532D] bg-white px-3.5 text-[12px] font-medium text-[#14532D] hover:bg-[#F4F6F8] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync {pendingQueueCount} queued</span>
          </button>
        )}
      </div>

      {!isOnline && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-[#B45309]/40 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-950"
        >
          <CloudOff className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>Offline — submissions are queued locally and sync automatically when online.</span>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] font-medium ${
            feedback.type === 'error'
              ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
              : feedback.type === 'warning'
                ? 'border-[#B45309]/40 bg-amber-50 text-amber-950'
                : 'border-[#247A52]/35 bg-white text-[#123C2D]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#247A52]" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBMIT RESULTS FORM (AREA COUNCIL LEVEL)                          */}
      {/* ================================================================= */}
      {activeView === 'submit' && (
        authorisedCouncils.length === 0 ? (
          <div className="rounded-lg border border-[#B45309]/40 bg-white p-5 text-[14px] text-[#66736D]">
            No Area Council assigned to your account yet. Ask an administrator to assign your council.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* 1. Election & Area Council */}
            <section className="rounded-lg border border-[#E2E8E4] bg-white p-4">
              <h1 className="text-[17px] font-semibold text-[#202B26]">Submit Area Council results</h1>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="entry-contest" className="block text-[12px] font-medium text-[#66736D]">
                    Election
                  </label>
                  <select
                    id="entry-contest"
                    value={selectedContestId}
                    onChange={(e) => {
                      setSelectedContestId(e.target.value);
                      setFeedback(null);
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-medium text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  >
                    {availableContests.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="entry-council" className="block text-[12px] font-medium text-[#66736D]">
                    Area council
                  </label>
                  <select
                    id="entry-council"
                    value={selectedCouncilId}
                    onChange={(e) => {
                      setSelectedCouncilId(e.target.value);
                      setFeedback(null);
                    }}
                    disabled={councilsForSelectedContest.length <= 1}
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-medium text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                  >
                    {councilsForSelectedContest.map((ac) => (
                      <option key={ac.id} value={ac.id}>
                        {ac.short_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {preloadNote && (
                <p className="mt-2.5 text-[12px] text-[#66736D]">{preloadNote}</p>
              )}

              {prevAccepted?.is_locked && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]">
                  <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Officially declared and locked. Only a Super Administrator can reopen.</span>
                </div>
              )}
            </section>

            {form && validation && (
              <>
                {/* 2. Party Vote Counts */}
                <section className="rounded-lg border border-[#E2E8E4] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-[#202B26]">Party votes</h2>
                    <span className="font-data text-[12px] font-medium text-[#123C2D]">
                      Sum: {formatVoteNumber(validation.calculatedValidVotes)}
                    </span>
                  </div>

                  {contestCandidates.length === 0 ? (
                    <p className="mt-3 text-[13px] text-[#66736D]">
                      No candidates configured for this election yet.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-[#E2E8E4] rounded-lg border border-[#E2E8E4]">
                      {contestCandidates.map(({ candidate, party }) => {
                        const votesNum = parseNonNegInt(form.partyVotes[candidate.id] ?? '0');
                        const pct =
                          validation.calculatedValidVotes > 0
                            ? (votesNum / validation.calculatedValidVotes) * 100
                            : null;
                        return (
                          <div
                            key={candidate.id}
                            className="flex items-center justify-between gap-3 px-3 py-2.5"
                          >
                            <label
                              htmlFor={`pv-${candidate.id}`}
                              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5"
                            >
                              <PartyLogo
                                abbreviation={party.abbreviation}
                                name={party.name}
                                logoUrl={party.logo_url}
                                colorHex={party.color_hex}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex items-baseline gap-1.5">
                                  <span className="text-[13px] font-semibold text-[#123C2D]">
                                    {party.abbreviation}
                                  </span>
                                  <span className="truncate text-[13px] font-medium text-[#202B26]">
                                    {candidate.full_name}
                                  </span>
                                </div>
                                {candidate.running_mate_name && (
                                  <div className="truncate text-[11px] text-[#66736D]">
                                    Running mate: {candidate.running_mate_name}
                                  </div>
                                )}
                                {pct !== null && (
                                  <div className="font-data text-[11px] text-[#66736D]">
                                    {formatPercent(pct)}
                                  </div>
                                )}
                              </div>
                            </label>
                            <input
                              id={`pv-${candidate.id}`}
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              disabled={Boolean(prevAccepted?.is_locked)}
                              placeholder="0"
                              value={form.partyVotes[candidate.id] ?? ''}
                              onChange={(e) => {
                                const cleaned = sanitizeDigits(e.target.value);
                                setForm((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        partyVotes: { ...prev.partyVotes, [candidate.id]: cleaned },
                                      }
                                    : prev
                                );
                              }}
                              className="font-data min-h-[44px] w-24 shrink-0 rounded-lg border border-[#E2E8EE] bg-white px-2.5 text-right text-[14px] font-semibold text-[#172B24] focus:border-[#14532D] focus:outline-none disabled:bg-[#F4F6F8] sm:w-28"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {unresolvedCourtOrderCount > 0 && (
                    <p className="mt-2.5 text-[12px] text-[#66736D]">
                      Note: {unresolvedCourtOrderCount} party {unresolvedCourtOrderCount === 1 ? 'entry is' : 'entries are'} withheld under an INEC court order and excluded from vote entry until resolved.
                    </p>
                  )}
                </section>

                {/* 3. Election Statistics */}
                <section className="rounded-lg border border-[#E2E8E4] bg-white p-4">
                  <h2 className="text-[15px] font-semibold text-[#202B26]">Election statistics</h2>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="stat-reg" className="block text-[12px] font-medium text-[#66736D]">
                        Registered voters
                      </label>
                      <input
                        id="stat-reg"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        disabled={!canEditRegVoters || Boolean(prevAccepted?.is_locked)}
                        value={form.registeredVoters}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, registeredVoters: sanitizeDigits(e.target.value) } : p))
                        }
                        className="font-data mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-semibold text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6] disabled:text-[#66736D]"
                      />
                    </div>

                    <div>
                      <label htmlFor="stat-acc" className="block text-[12px] font-medium text-[#66736D]">
                        Accredited voters
                      </label>
                      <input
                        id="stat-acc"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        disabled={Boolean(prevAccepted?.is_locked)}
                        value={form.accreditedVoters}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, accreditedVoters: sanitizeDigits(e.target.value) } : p))
                        }
                        className="font-data mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-semibold text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <label htmlFor="stat-valid" className="text-[12px] font-medium text-[#66736D]">
                          Valid votes
                        </label>
                        {validation.calculatedValidVotes > 0 &&
                          parseNonNegInt(form.manualValidVotes) !== validation.calculatedValidVotes && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((p) =>
                                  p
                                    ? { ...p, manualValidVotes: String(validation.calculatedValidVotes) }
                                    : p
                                )
                              }
                              className="text-[11px] font-medium text-[#123C2D] hover:underline"
                            >
                              Use sum
                            </button>
                          )}
                      </div>
                      <input
                        id="stat-valid"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        disabled={Boolean(prevAccepted?.is_locked)}
                        value={form.manualValidVotes}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, manualValidVotes: sanitizeDigits(e.target.value) } : p))
                        }
                        className="font-data mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-semibold text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                      />
                    </div>

                    <div>
                      <label htmlFor="stat-rej" className="block text-[12px] font-medium text-[#66736D]">
                        Rejected ballots
                      </label>
                      <input
                        id="stat-rej"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        disabled={Boolean(prevAccepted?.is_locked)}
                        value={form.rejectedBallots}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, rejectedBallots: sanitizeDigits(e.target.value) } : p))
                        }
                        className="font-data mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-semibold text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-2">
                      <div className="flex items-center justify-between gap-1">
                        <label htmlFor="stat-cast" className="text-[12px] font-medium text-[#66736D]">
                          Total votes cast
                        </label>
                        {parseNonNegInt(form.manualValidVotes) + parseNonNegInt(form.rejectedBallots) > 0 &&
                          parseNonNegInt(form.totalVotesCast) !==
                            parseNonNegInt(form.manualValidVotes) + parseNonNegInt(form.rejectedBallots) && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((p) =>
                                  p
                                    ? {
                                        ...p,
                                        totalVotesCast: String(
                                          parseNonNegInt(p.manualValidVotes) +
                                            parseNonNegInt(p.rejectedBallots)
                                        ),
                                      }
                                    : p
                                )
                              }
                              className="text-[11px] font-medium text-[#123C2D] hover:underline"
                            >
                              Auto-sum
                            </button>
                          )}
                      </div>
                      <input
                        id="stat-cast"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        disabled={Boolean(prevAccepted?.is_locked)}
                        value={form.totalVotesCast}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, totalVotesCast: sanitizeDigits(e.target.value) } : p))
                        }
                        className="font-data mt-1 min-h-[44px] w-full rounded-lg border border-[#E2E8E4] bg-white px-3 text-[14px] font-semibold text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                      />
                    </div>
                  </div>

                  {/* Reporting status */}
                  <div className="mt-4 border-t border-[#E2E8E4] pt-3.5">
                    <span className="block text-[12px] font-medium text-[#66736D]">Reporting status</span>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'partial', label: 'Partial' },
                          { id: 'complete', label: 'Complete' },
                          { id: 'disputed', label: 'Disputed' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(prevAccepted?.is_locked)}
                          onClick={() =>
                            setForm((p) => (p ? { ...p, reportingStatus: opt.id } : p))
                          }
                          className={`min-h-[44px] rounded-lg border text-[13px] font-medium transition-colors ${
                            form.reportingStatus === opt.id
                              ? opt.id === 'disputed'
                                ? 'border-[#D62828] bg-red-50 text-[#D62828]'
                                : 'border-[#14532D] bg-[#14532D] text-white'
                              : 'border-[#E2E8EE] bg-white text-[#172B24] hover:border-[#14532D]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mandatory downward correction reason */}
                  {validation.isDownwardCorrection && (
                    <div className="mt-3.5 rounded-lg border border-[#B45309]/40 bg-amber-50 p-3">
                      <label htmlFor="correction-reason" className="block text-[12px] font-semibold text-amber-950">
                        Reason for downward correction (required — sent for administrator approval)
                      </label>
                      <textarea
                        id="correction-reason"
                        rows={2}
                        required
                        value={form.correctionReason}
                        onChange={(e) =>
                          setForm((p) => (p ? { ...p, correctionReason: e.target.value } : p))
                        }
                        placeholder="Explain why figures decreased from the previous accepted report..."
                        className="mt-1.5 w-full rounded-lg border border-[#B45309]/40 bg-white px-3 py-2 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Real-time Discrepancy Warnings */}
                  {!validation.isValid && validation.discrepancies.length > 0 && (
                    <div
                      role="alert"
                      className="mt-3.5 rounded-lg border border-[#DC2626]/30 bg-red-50 p-3 text-[12px] text-[#DC2626]"
                    >
                      <div className="font-semibold">Numerical discrepancy detected (will be flagged &amp; excluded if submitted):</div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {validation.discrepancies.map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* 4. Action Buttons */}
                <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    disabled={submitting || Boolean(prevAccepted?.is_locked)}
                    onClick={() => void handleSaveDraft()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#E2E8EE] bg-white px-4 text-[14px] font-medium text-[#172B24] hover:border-[#14532D] disabled:opacity-50 sm:w-auto"
                  >
                    <Save className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
                    <span>Save draft</span>
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || Boolean(prevAccepted?.is_locked) || contestCandidates.length === 0}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#14532D] px-5 text-[14px] font-medium text-white hover:bg-[#0F3F22] disabled:opacity-50 sm:w-auto"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>{submitting ? 'Submitting...' : 'Submit results'}</span>
                  </button>
                </div>
              </>
            )}

            {/* Primary Officer Backup Activation (progressive disclosure) */}
            {isPrimaryForSelected && (
              <div className="rounded-lg border border-[#E2E8E4] bg-white">
                <button
                  type="button"
                  onClick={() => setShowBackupPanel((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-[13px] font-medium text-[#202B26]"
                >
                  <span className="inline-flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-[#123C2D]" aria-hidden="true" />
                    <span>Activate backup officer</span>
                  </span>
                  {showBackupPanel ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showBackupPanel && (
                  <div className="border-t border-[#E2E8E4] p-4 space-y-2.5">
                    <input
                      type="text"
                      value={backupUserId}
                      onChange={(e) => setBackupUserId(e.target.value)}
                      placeholder="Backup officer user ID"
                      className="min-h-[40px] w-full rounded-lg border border-[#E2E8E4] px-3 text-[13px]"
                    />
                    <input
                      type="text"
                      value={backupReason}
                      onChange={(e) => setBackupReason(e.target.value)}
                      placeholder="Reason for activation"
                      className="min-h-[40px] w-full rounded-lg border border-[#E2E8E4] px-3 text-[13px]"
                    />
                    <button
                      type="button"
                      disabled={activatingBackup || !backupUserId.trim()}
                      onClick={(e) => void handleActivateBackup(e)}
                      className="min-h-[38px] rounded-lg bg-[#123C2D] px-3.5 text-[13px] font-medium text-white hover:bg-[#0D2C21] disabled:opacity-50"
                    >
                      {activatingBackup ? 'Activating...' : 'Activate backup'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </form>
        )
      )}

      {/* ================================================================= */}
      {/* SUBMISSION HISTORY & OFFLINE QUEUE                                */}
      {/* ================================================================= */}
      {activeView === 'history' && (
        <div className="space-y-4">
          {/* Saved Drafts & Offline Queue */}
          {(drafts.length > 0 || queue.length > 0) && (
            <section className="rounded-lg border border-[#E2E8E4] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#202B26]">Local drafts &amp; offline queue</h2>
                {pendingQueueCount > 0 && isOnline && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void handleSyncNow()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#123C2D] px-3 text-[12px] font-medium text-white hover:bg-[#0D2C21] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span>Sync now</span>
                  </button>
                )}
              </div>

              {drafts.length > 0 && (
                <div className="divide-y divide-[#E2E8E4] rounded-lg border border-[#E2E8E4]">
                  {drafts.map((d) => (
                    <div key={d.key} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#202B26]">
                          {d.areaCouncilName} · {d.contestTitle}
                        </div>
                        <div className="text-[12px] text-[#66736D]">
                          Draft saved {new Date(d.savedAt).toLocaleString('en-NG')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleResumeDraft(d)}
                          className="min-h-[34px] rounded-lg border border-[#123C2D] px-2.5 text-[12px] font-medium text-[#123C2D]"
                        >
                          Resume
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteOfflineDraft(d.key);
                            await refreshLocalStores();
                          }}
                          aria-label="Delete draft"
                          className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#66736D] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {queue.length > 0 && (
                <div className="divide-y divide-[#E2E8E4] rounded-lg border border-[#E2E8E4]">
                  {queue.map((q) => (
                    <div key={q.clientSubmissionId} className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#202B26]">
                          {q.areaCouncilName} · {q.contestTitle}
                        </div>
                        <div className="text-[12px] text-[#66736D]">
                          {q.syncState} · {q.serverMessage}
                        </div>
                      </div>
                      {q.syncState === 'synchronised' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await removeQueuedSubmission(q.clientSubmissionId);
                            await refreshLocalStores();
                          }}
                          className="text-[12px] text-[#66736D] hover:text-[#202B26]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Recorded Submissions */}
          <section className="rounded-lg border border-[#E2E8E4] bg-white p-4">
            <h2 className="text-[15px] font-semibold text-[#202B26]">Submission history</h2>
            {historySubmissions.length === 0 ? (
              <p className="mt-3 text-[13px] text-[#66736D]">No submissions recorded yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-[#E2E8E4]">
                {historySubmissions.map((sub) => {
                  const st = friendlySubmissionStatus(sub.status);
                  return (
                    <div key={sub.id} className="py-3 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-medium text-[#202B26]">
                          {councilNameById.get(sub.area_council_id) ?? 'Council'} ·{' '}
                          {contestTitleById.get(sub.contest_id) ?? 'Contest'}
                          <span className="font-data ml-1.5 text-[12px] font-normal text-[#66736D]">
                            v{sub.submission_version}
                          </span>
                        </div>
                        <span className={`text-[12px] font-semibold ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#66736D]">
                        <span className="font-data">
                          Valid: <strong className="text-[#202B26]">{formatVoteNumber(sub.calculated_valid_votes)}</strong>
                        </span>
                        <span className="font-data">
                          Cast: <strong className="text-[#202B26]">{formatVoteNumber(sub.total_votes_cast)}</strong>
                        </span>
                        <span>{new Date(sub.submitted_at || sub.created_at).toLocaleString('en-NG')}</span>
                      </div>
                      {sub.review_note && (
                        <p className="mt-1 text-[12px] text-[#B45309]">Note: {sub.review_note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
