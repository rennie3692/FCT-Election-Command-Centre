import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudOff,
  FileImage,
  FileText,
  Lock,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  activateBackupOfficerRpc,
  submitElectionResultRpc,
  syncOfflineSubmissionQueue,
  uploadResultEvidence,
  type AdminWorkspaceData,
} from '../lib/api';
import { formatPercent, formatVoteNumber, validateResultSubmission } from '../lib/calculations';
import { getWardsForCouncil } from '../lib/fctGeography';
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

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const STEP_LABELS: Array<{ step: WizardStep; title: string; shortTitle: string }> = [
  { step: 1, title: 'Election type', shortTitle: 'Election' },
  { step: 2, title: 'Area council', shortTitle: 'Council' },
  { step: 3, title: 'Ward', shortTitle: 'Ward' },
  { step: 4, title: 'Polling unit', shortTitle: 'Unit' },
  { step: 5, title: 'Enter results', shortTitle: 'Results' },
  { step: 6, title: 'Evidence', shortTitle: 'Evidence' },
  { step: 7, title: 'Review and submit', shortTitle: 'Submit' },
];

const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_EVIDENCE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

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

export const ResultEntryWorkspace: React.FC<ResultEntryWorkspaceProps> = ({
  snapshot,
  adminData,
  isOnline,
  onDataMutated,
}) => {
  const { profile, canSubmitForCouncil, hasPermission, isAdmin, assignments } = useAuth();
  const env = snapshot.environment;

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

  const [step, setStep] = useState<WizardStep>(1);
  const [selectedContestId, setSelectedContestId] = useState<string>('');
  const [selectedCouncilId, setSelectedCouncilId] = useState<string>('');
  const [selectedWard, setSelectedWard] = useState<string>('All Wards (Area Council Collation)');
  const [pollingUnit, setPollingUnit] = useState<string>('Area Council Collation Centre');
  const [customPollingUnit, setCustomPollingUnit] = useState<string>('');
  const [form, setForm] = useState<EntryFormState | null>(null);
  const [preloadNote, setPreloadNote] = useState<string | null>(null);

  // Supporting evidence state (Step 6)
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [evidenceFileName, setEvidenceFileName] = useState<string>('');
  const [evidenceFileSize, setEvidenceFileSize] = useState<number>(0);
  const [evidencePreviewUrl, setEvidencePreviewUrl] = useState<string | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<OfflineDraftRecord[]>([]);
  const [queue, setQueue] = useState<QueuedSubmissionRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [showBackupDrawer, setShowBackupDrawer] = useState(false);

  // Backup officer activation (for primary officers)
  const [backupUserId, setBackupUserId] = useState('');
  const [backupReason, setBackupReason] = useState('');
  const [activatingBackup, setActivatingBackup] = useState(false);

  const canEditRegVoters = isAdmin || hasPermission('edit_registered_voters');

  const councilsForSelectedContest = useMemo(() => {
    if (!selectedContestId) return authorisedCouncils;
    const allowedIds = new Set(
      snapshot.contestGeoAssignments
        .filter((g) => g.contest_id === selectedContestId)
        .map((g) => g.area_council_id)
    );
    return authorisedCouncils.filter((ac) => allowedIds.has(ac.id));
  }, [selectedContestId, authorisedCouncils, snapshot.contestGeoAssignments]);

  useEffect(() => {
    if (authorisedCouncils.length === 1 && !selectedCouncilId) {
      setSelectedCouncilId(authorisedCouncils[0].id);
    }
  }, [authorisedCouncils, selectedCouncilId]);

  // Clean up object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (evidencePreviewUrl) {
        URL.revokeObjectURL(evidencePreviewUrl);
      }
    };
  }, [evidencePreviewUrl]);

  const refreshLocalStores = async () => {
    const [d, q] = await Promise.all([listOfflineDrafts(env), listQueuedSubmissions(env)]);
    setDrafts(d);
    setQueue(q);
    if (d.length > 0 || q.some((item) => item.syncState !== 'synchronised')) {
      setShowSavedDrawer(true);
    }
  };

  useEffect(() => {
    void refreshLocalStores();
  }, [env]);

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
        note: `Loaded your saved draft from ${new Date(existingDraft.savedAt).toLocaleString('en-NG')}.`,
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
        note: `Existing figures loaded (Update #${current.current_version}). Update any figure to the latest total.`,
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

  const prepareFormForCouncil = (contestId: string, councilId: string) => {
    const existingDraft = drafts.find(
      (d) => d.contestId === contestId && d.areaCouncilId === councilId && d.environment === env
    );
    const { state, note } = buildPreloadedForm(contestId, councilId, existingDraft);
    setSelectedContestId(contestId);
    setSelectedCouncilId(councilId);
    setForm(state);
    setPreloadNote(note);
    if (existingDraft?.payload.wardName) {
      setSelectedWard(existingDraft.payload.wardName);
    } else {
      setSelectedWard('All Wards (Area Council Collation)');
    }
    if (existingDraft?.payload.pollingUnit) {
      setPollingUnit(existingDraft.payload.pollingUnit);
    } else {
      setPollingUnit('Area Council Collation Centre');
    }
    setCustomPollingUnit('');
    setEvidenceFile(null);
    setEvidenceFileName(existingDraft?.payload.evidenceFileName ?? '');
    setEvidenceFileSize(0);
    if (evidencePreviewUrl) {
      URL.revokeObjectURL(evidencePreviewUrl);
      setEvidencePreviewUrl(null);
    }
    setEvidenceError(null);
    setFeedback(null);
  };

  const handleSelectContest = (contestId: string) => {
    setSelectedContestId(contestId);
    setFeedback(null);

    const allowedIds = new Set(
      snapshot.contestGeoAssignments
        .filter((g) => g.contest_id === contestId)
        .map((g) => g.area_council_id)
    );
    const eligibleCouncils = authorisedCouncils.filter((ac) => allowedIds.has(ac.id));

    if (eligibleCouncils.length === 1) {
      prepareFormForCouncil(contestId, eligibleCouncils[0].id);
      setStep(3);
      return;
    }

    if (!eligibleCouncils.some((c) => c.id === selectedCouncilId)) {
      setSelectedCouncilId(eligibleCouncils[0]?.id ?? '');
    }
    setStep(2);
  };

  const handleSelectCouncil = (councilId: string) => {
    prepareFormForCouncil(selectedContestId, councilId);
    setStep(3);
  };

  const selectedContest = useMemo(
    () => snapshot.contests.find((c) => c.id === selectedContestId) ?? null,
    [snapshot.contests, selectedContestId]
  );

  const selectedCouncil = useMemo(
    () => snapshot.areaCouncils.find((c) => c.id === selectedCouncilId) ?? null,
    [snapshot.areaCouncils, selectedCouncilId]
  );

  const councilWards = useMemo(
    () => getWardsForCouncil(selectedCouncil?.code),
    [selectedCouncil]
  );

  const effectivePollingUnit = customPollingUnit.trim() || pollingUnit;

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

  const fieldErrors = useMemo(() => {
    if (!form || !validation) return {};
    const reg = parseNonNegInt(form.registeredVoters);
    const acc = parseNonNegInt(form.accreditedVoters);
    const valid = parseNonNegInt(form.manualValidVotes);
    const rej = parseNonNegInt(form.rejectedBallots);
    const cast = parseNonNegInt(form.totalVotesCast);
    const calcValid = validation.calculatedValidVotes;

    const errs: {
      accredited?: string;
      validVotes?: string;
      totalCast?: string;
      correctionReason?: string;
    } = {};

    if (acc > reg) {
      errs.accredited = `Accredited voters (${formatVoteNumber(acc)}) cannot be more than registered voters (${formatVoteNumber(reg)}).`;
    }
    if (calcValid !== valid && (form.manualValidVotes !== '' || calcValid > 0)) {
      errs.validVotes = `The total party votes (${formatVoteNumber(calcValid)}) do not match the valid votes entered (${formatVoteNumber(valid)}).`;
    }
    if (valid + rej !== cast && (form.totalVotesCast !== '' || valid + rej > 0)) {
      errs.totalCast = `Valid votes plus rejected ballots equal ${formatVoteNumber(valid + rej)}, which does not match total votes cast (${formatVoteNumber(cast)}).`;
    } else if (cast > acc && form.totalVotesCast !== '') {
      errs.totalCast = `Total votes cast (${formatVoteNumber(cast)}) cannot be more than accredited voters (${formatVoteNumber(acc)}).`;
    }
    if (validation.isValid && validation.isDownwardCorrection && !form.correctionReason.trim()) {
      errs.correctionReason = 'Please explain why the numbers are lower than the previous report.';
    }

    return errs;
  }, [form, validation]);

  const evidenceRequired = Boolean(
    validation?.isDownwardCorrection || form?.reportingStatus === 'disputed'
  );

  const handleEvidenceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEvidenceError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_EVIDENCE_TYPES.has(file.type)) {
      setEvidenceError('Please upload a JPG, PNG, WebP image, or PDF document.');
      return;
    }
    if (file.size > MAX_EVIDENCE_BYTES) {
      setEvidenceError('File is too large. Maximum size is 5 MB.');
      return;
    }

    if (evidencePreviewUrl) {
      URL.revokeObjectURL(evidencePreviewUrl);
    }
    setEvidenceFile(file);
    setEvidenceFileName(file.name);
    setEvidenceFileSize(file.size);
    if (file.type.startsWith('image/')) {
      setEvidencePreviewUrl(URL.createObjectURL(file));
    } else {
      setEvidencePreviewUrl(null);
    }
  };

  const clearEvidence = () => {
    if (evidencePreviewUrl) {
      URL.revokeObjectURL(evidencePreviewUrl);
    }
    setEvidenceFile(null);
    setEvidenceFileName('');
    setEvidenceFileSize(0);
    setEvidencePreviewUrl(null);
    setEvidenceError(null);
  };

  const buildPayload = (uploadedEvidencePath?: string | null): SubmissionPayload | null => {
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
      wardName: selectedWard,
      pollingUnit: effectivePollingUnit,
      evidenceFileName: evidenceFileName || undefined,
      evidencePath: uploadedEvidencePath ?? undefined,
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
      areaCouncilName: selectedCouncil.name,
      payload: rest,
      savedAt: new Date().toISOString(),
    });
    await refreshLocalStores();
    setFeedback({ type: 'success', text: 'Draft saved.' });
  };

  const handleResumeDraft = (draft: OfflineDraftRecord) => {
    const { state, note } = buildPreloadedForm(draft.contestId, draft.areaCouncilId, draft);
    setSelectedContestId(draft.contestId);
    setSelectedCouncilId(draft.areaCouncilId);
    setSelectedWard(draft.payload.wardName ?? 'All Wards (Area Council Collation)');
    setPollingUnit(draft.payload.pollingUnit ?? 'Area Council Collation Centre');
    setCustomPollingUnit('');
    setEvidenceFileName(draft.payload.evidenceFileName ?? '');
    setForm(state);
    setPreloadNote(note);
    setFeedback(null);
    setStep(5);
  };

  const handleSubmitFinal = async () => {
    const payload = buildPayload();
    if (!payload || !selectedContest || !selectedCouncil || !validation) return;
    setFeedback(null);

    if (prevAccepted?.is_locked) {
      setFeedback({
        type: 'error',
        text: 'These results have been officially declared and locked. Only a Super Administrator can reopen them.',
      });
      return;
    }

    if (validation.isValid && validation.isDownwardCorrection && !form?.correctionReason.trim()) {
      setFeedback({
        type: 'error',
        text: 'Please go back to Step 5 and explain why the numbers are lower than the previous report.',
      });
      setStep(5);
      return;
    }

    setSubmitting(true);
    try {
      if (!isOnline) {
        await enqueueOfflineSubmission({
          clientSubmissionId: payload.clientSubmissionId,
          environment: env,
          contestTitle: selectedContest.title,
          areaCouncilName: selectedCouncil.name,
          payload,
          syncState: 'pending',
          serverMessage: 'Saved on this device. Will send automatically when online.',
          queuedAt: new Date().toISOString(),
          syncedAt: null,
        });
        await deleteOfflineDraft(`${env}:${selectedContest.id}:${selectedCouncil.id}`);
        await refreshLocalStores();
        setFeedback({
          type: 'warning',
          text: 'No internet connection. Your submission has been saved and will be sent automatically when you reconnect.',
        });
        setStep(1);
        return;
      }

      let evidenceWarning: string | null = null;
      let finalPayload = payload;
      if (evidenceFile) {
        const uploaded = await uploadResultEvidence({
          environment: env,
          contestId: selectedContest.id,
          areaCouncilId: selectedCouncil.id,
          file: evidenceFile,
        });
        if (uploaded.path) {
          finalPayload = { ...payload, evidencePath: uploaded.path };
        }
        evidenceWarning = uploaded.warning;
      }

      const res = await submitElectionResultRpc(finalPayload);
      await deleteOfflineDraft(`${env}:${selectedContest.id}:${selectedCouncil.id}`);
      clearEvidence();
      await refreshLocalStores();
      await onDataMutated();

      const suffix = evidenceWarning ? ` Note: ${evidenceWarning}` : '';
      if (res.duplicate) {
        setFeedback({ type: 'warning', text: 'These results have already been submitted (duplicate prevented).' });
      } else if (res.status === 'pending_approval') {
        setFeedback({
          type: 'success',
          text: `Results submitted for administrator approval (${selectedCouncil.name} — ${selectedContest.title}). They will appear on the public dashboard once approved.${suffix}`,
        });
      } else if (res.status === 'accepted') {
        setFeedback({
          type: 'success',
          text: `Results approved and published for ${selectedCouncil.name} (${selectedContest.title}).${suffix}`,
        });
      } else if (res.status === 'pending_correction_approval' || res.status === 'conflict_pending') {
        setFeedback({ type: 'warning', text: `Results recorded and sent for administrator approval.${suffix}` });
      } else if (res.status === 'flagged_inconsistent') {
        setFeedback({
          type: 'warning',
          text: `Results were flagged for review because the vote totals did not match. Published figures remain unchanged.${suffix}`,
        });
      } else {
        setFeedback({ type: 'success', text: `Results submitted successfully.${suffix}` });
      }
      setStep(1);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not submit results right now. Please save a draft and try again.'),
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
          text: 'Saved results were sent, and one or more items require administrator approval.',
        });
      } else if (result.failedCount > 0) {
        setFeedback({
          type: 'warning',
          text: 'Some saved results could not be sent yet. Please check your connection and try again.',
        });
      } else {
        setFeedback({ type: 'success', text: 'All saved results synchronised successfully.' });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not synchronise saved results right now. Please try again.'),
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
        reason: backupReason.trim() || 'Backup coverage activated by primary officer',
      });
      setBackupReason('');
      setBackupUserId('');
      await onDataMutated();
      setFeedback({ type: 'success', text: 'Backup officer access has been activated.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not activate the backup officer. Please check their details.'),
      });
    } finally {
      setActivatingBackup(false);
    }
  };

  const mySubmissions = useMemo(
    () => (adminData?.submissions ?? []).filter((s) => s.submitted_by === profile?.id).slice(0, 12),
    [adminData, profile]
  );

  const pendingQueueCount = queue.filter((q) => q.syncState === 'pending' || q.syncState === 'failed').length;

  const friendlySubmissionStatus = (status: string): string => {
    switch (status) {
      case 'pending_approval':
        return 'Pending Administrator Approval';
      case 'returned_for_correction':
        return 'Returned for Correction';
      case 'accepted':
        return 'Approved & Published';
      case 'superseded':
        return 'Replaced by newer update';
      case 'pending_correction_approval':
        return 'Waiting for correction approval';
      case 'conflict_pending':
        return 'Waiting for admin review';
      case 'flagged_inconsistent':
        return 'Flagged — numbers did not match';
      case 'rejected':
        return 'Rejected';
      default:
        return status;
    }
  };

  if (authorisedCouncils.length === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-white p-8">
        <h1 className="text-xl font-semibold text-[#11211C]">No area council assigned yet</h1>
        <p className="mt-2 text-base leading-relaxed text-[#4C635B]">
          Your account does not have an active area council assignment right now. Please ask an administrator to assign your council before entering results.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {!isOnline && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-950"
        >
          <CloudOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <strong>You are offline.</strong> You can still enter and submit results. They will be saved safely on this device and sent automatically when you reconnect.
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-3 rounded-2xl border px-5 py-4 text-sm font-medium ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : feedback.type === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-[#007A4D]/35 bg-[#F4FAF6] text-[#064E3B]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 7-Step Compact Progress Indicator */}
      <nav aria-label="Result submission steps" className="rounded-2xl border border-[#DCE6E1] bg-white p-4">
        <div className="flex items-center justify-between text-xs font-medium text-[#4C635B] sm:hidden mb-2">
          <span>
            Step {step} of 7 · <strong className="text-[#064E3B]">{STEP_LABELS[step - 1].title}</strong>
          </span>
          <span className="font-data">{Math.round((step / 7) * 100)}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8EFEA] sm:hidden">
          <div
            className="h-full rounded-full bg-[#007A4D] transition-all duration-300"
            style={{ width: `${(step / 7) * 100}%` }}
          />
        </div>

        <ol className="hidden grid-cols-7 gap-1 sm:grid">
          {STEP_LABELS.map((item) => {
            const isCurrent = step === item.step;
            const isCompleted = step > item.step;
            const canClick =
              item.step === 1 ||
              (item.step === 2 && Boolean(selectedContestId)) ||
              (item.step >= 3 && Boolean(selectedContestId && selectedCouncilId && form));

            return (
              <li key={item.step}>
                <button
                  type="button"
                  disabled={!canClick}
                  onClick={() => canClick && setStep(item.step)}
                  className={`flex w-full flex-col items-center gap-1.5 rounded-xl px-1.5 py-2 text-center transition-colors disabled:opacity-40 ${
                    isCurrent
                      ? 'bg-[#F4FAF6] text-[#064E3B]'
                      : 'text-[#4C635B] hover:bg-[#F7FAF8]'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                      isCompleted
                        ? 'bg-[#007A4D] text-white'
                        : isCurrent
                          ? 'border-2 border-[#007A4D] text-[#007A4D]'
                          : 'border border-[#DCE6E1] text-[#627870]'
                    }`}
                  >
                    {isCompleted ? <Check className="h-4 w-4" /> : item.step}
                  </span>
                  <span className="text-[11px] font-semibold leading-tight">{item.shortTitle}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* STEP 1: Select Election Type */}
      {step === 1 && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-[#11211C]">1. Select election type</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            {authorisedCouncils.length === 1
              ? `Assigned area council: ${authorisedCouncils[0].name}. Choose the election below.`
              : 'Choose the election you are reporting results for.'}
          </p>

          {availableContests.length === 0 ? (
            <p className="mt-6 text-sm text-[#4C635B]">
              No active elections are available for your assigned area council yet.
            </p>
          ) : (
            <div className="mt-6 space-y-3">
              {availableContests.map((contest) => {
                const existingForSingle =
                  authorisedCouncils.length === 1
                    ? snapshot.currentResults.find(
                        (r) => r.contest_id === contest.id && r.area_council_id === authorisedCouncils[0].id
                      )
                    : null;

                return (
                  <button
                    key={contest.id}
                    type="button"
                    onClick={() => handleSelectContest(contest.id)}
                    className="flex min-h-[68px] w-full items-center justify-between gap-4 rounded-2xl border border-[#DCE6E1] bg-white px-5 py-4 text-left transition-colors hover:border-[#007A4D] hover:bg-[#F7FAF8]"
                  >
                    <div>
                      <div className="text-base font-semibold text-[#11211C]">{contest.title}</div>
                      <div className="mt-0.5 text-xs text-[#4C635B]">
                        {existingForSingle
                          ? existingForSingle.is_locked
                            ? 'Officially declared (locked)'
                            : `Latest published total: ${formatVoteNumber(existingForSingle.valid_votes)} valid votes`
                          : 'Tap to begin entering results'}
                      </div>
                    </div>
                    <ArrowRight className="h-5 w-5 shrink-0 text-[#007A4D]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* STEP 2: Select Area Council */}
      {step === 2 && selectedContest && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <p className="text-xs font-medium text-[#007A4D]">{selectedContest.title}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#11211C]">2. Select area council</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            Choose the FCT area council you are reporting for.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {councilsForSelectedContest.map((ac) => {
              const existing = snapshot.currentResults.find(
                (r) => r.contest_id === selectedContest.id && r.area_council_id === ac.id
              );
              return (
                <button
                  key={ac.id}
                  type="button"
                  onClick={() => handleSelectCouncil(ac.id)}
                  className="flex min-h-[76px] items-center justify-between gap-3 rounded-2xl border border-[#DCE6E1] bg-white p-5 text-left transition-colors hover:border-[#007A4D] hover:bg-[#F7FAF8]"
                >
                  <div>
                    <div className="text-base font-semibold text-[#11211C]">{ac.name}</div>
                    <div className="mt-1 text-xs text-[#4C635B]">
                      {existing
                        ? existing.is_locked
                          ? 'Officially declared (locked)'
                          : `Submitted: ${formatVoteNumber(existing.valid_votes)} valid votes`
                        : 'No results submitted yet'}
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-[#007A4D]" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div className="mt-6 border-t border-[#E8EFEA] pt-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: Select Ward */}
      {step === 3 && selectedContest && selectedCouncil && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <p className="text-xs font-medium text-[#007A4D]">
            {selectedContest.title} · {selectedCouncil.name}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#11211C]">3. Select ward</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            Choose the ward you are reporting from, or select all wards for an area council collation summary.
          </p>

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => {
                setSelectedWard('All Wards (Area Council Collation)');
                setStep(4);
              }}
              className={`flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-left transition-colors ${
                selectedWard === 'All Wards (Area Council Collation)'
                  ? 'border-[#007A4D] bg-[#F4FAF6]'
                  : 'border-[#DCE6E1] bg-white hover:border-[#007A4D]'
              }`}
            >
              <div>
                <div className="text-base font-semibold text-[#11211C]">All wards (Area council collation)</div>
                <div className="text-xs text-[#4C635B]">
                  Recommended for cumulative {selectedCouncil.short_name} results
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0 text-[#007A4D]" aria-hidden="true" />
            </button>

            <div className="grid gap-2.5 pt-2 sm:grid-cols-2">
              {councilWards.map((ward) => (
                <button
                  key={ward}
                  type="button"
                  onClick={() => {
                    setSelectedWard(ward);
                    setStep(4);
                  }}
                  className={`flex min-h-[52px] items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                    selectedWard === ward
                      ? 'border-[#007A4D] bg-[#F4FAF6] text-[#064E3B]'
                      : 'border-[#DCE6E1] bg-white text-[#11211C] hover:border-[#007A4D] hover:bg-[#F7FAF8]'
                  }`}
                >
                  <span>{ward}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#9CB2A8]" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 border-t border-[#E8EFEA] pt-4">
            <button
              type="button"
              onClick={() => setStep(councilsForSelectedContest.length === 1 ? 1 : 2)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: Select Polling Unit */}
      {step === 4 && selectedContest && selectedCouncil && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <p className="text-xs font-medium text-[#007A4D]">
            {selectedContest.title} · {selectedCouncil.short_name} · {selectedWard}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#11211C]">4. Select polling unit</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            Choose a collation centre or enter the polling unit code and name.
          </p>

          <div className="mt-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {['Area Council Collation Centre', 'Ward Collation Centre'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setPollingUnit(preset);
                    setCustomPollingUnit('');
                    setStep(5);
                  }}
                  className={`flex min-h-[58px] items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors ${
                    !customPollingUnit && pollingUnit === preset
                      ? 'border-[#007A4D] bg-[#F4FAF6] text-[#064E3B]'
                      : 'border-[#DCE6E1] bg-white text-[#11211C] hover:border-[#007A4D]'
                  }`}
                >
                  <span>{preset}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#007A4D]" aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-[#DCE6E1] bg-[#FAFCFB] p-5">
              <label htmlFor="pu-input" className="block text-sm font-medium text-[#11211C]">
                Or enter a specific polling unit (code and name)
              </label>
              <input
                id="pu-input"
                type="text"
                value={customPollingUnit}
                onChange={(e) => setCustomPollingUnit(e.target.value)}
                placeholder="e.g., PU 004 — LEA Primary School"
                className="mt-2 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EFEA] pt-5">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#007A4D] px-6 text-sm font-medium text-white hover:bg-[#064E3B]"
            >
              <span>Continue to enter results</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 5: Enter Results */}
      {step === 5 && selectedContest && selectedCouncil && form && validation && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E8EFEA] pb-5">
            <div>
              <p className="text-xs font-medium text-[#007A4D]">
                {selectedContest.title} · {selectedCouncil.short_name} · {selectedWard}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#11211C]">5. Enter results</h1>
              <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">
                Enter the cumulative figures counted so far for {selectedCouncil.short_name}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <Save className="h-4 w-4 text-[#007A4D]" />
              <span>Save draft</span>
            </button>
          </div>

          {preloadNote && (
            <div className="mt-4 rounded-xl bg-[#F7FAF8] px-4 py-3 text-xs text-[#4C635B]">{preloadNote}</div>
          )}

          {prevAccepted?.is_locked && (
            <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>
                These results have been officially declared and locked. Only a Super Administrator can reopen them.
              </span>
            </div>
          )}

          {/* Party Votes */}
          <div className="mt-6">
            <h2 className="text-base font-semibold text-[#11211C]">Votes by political party</h2>
            <p className="mt-0.5 text-xs text-[#4C635B]">Official ballot order</p>

            {contestCandidates.length === 0 ? (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                No candidates have been configured for this election yet. Add candidates in Settings first.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#E8EFEA] rounded-2xl border border-[#DCE6E1]">
                {contestCandidates.map(({ candidate, party }) => {
                  const candidateVotes = parseNonNegInt(form.partyVotes[candidate.id] ?? '0');
                  const sharePct =
                    validation.calculatedValidVotes > 0
                      ? (candidateVotes / validation.calculatedValidVotes) * 100
                      : null;
                  return (
                    <div key={candidate.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                      <label
                        htmlFor={`vote-${candidate.id}`}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                      >
                        <PartyLogo
                          abbreviation={party.abbreviation}
                          name={party.name}
                          logoUrl={party.logo_url}
                          colorHex={party.color_hex}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[#11211C]">
                            {party.abbreviation} · {candidate.full_name}
                          </div>
                          <div className="truncate text-xs text-[#4C635B]">
                            Ballot #{party.ballot_order} · {party.name}
                            {sharePct !== null ? ` · ${formatPercent(sharePct)}` : ''}
                          </div>
                        </div>
                      </label>
                      <input
                        id={`vote-${candidate.id}`}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        disabled={Boolean(prevAccepted?.is_locked)}
                        placeholder="0"
                        value={form.partyVotes[candidate.id] ?? ''}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  partyVotes: {
                                    ...prev.partyVotes,
                                    [candidate.id]: sanitizeDigits(e.target.value),
                                  },
                                }
                              : prev
                          )
                        }
                        className="font-data min-h-[48px] w-28 shrink-0 rounded-xl border border-[#C2D4CB] bg-white px-3.5 py-2.5 text-right text-base font-bold text-[#11211C] focus:border-[#007A4D] focus:outline-none sm:w-36"
                      />
                    </div>
                  );
                })}
                <div className="flex items-center justify-between bg-[#F7FAF8] px-4 py-3 text-sm">
                  <span className="font-medium text-[#4C635B]">Total party votes counted above</span>
                  <span className="font-data text-base font-bold text-[#11211C]">
                    {formatVoteNumber(validation.calculatedValidVotes)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Voter & Ballot Summary */}
          <div className="mt-8 space-y-5">
            <h2 className="text-base font-semibold text-[#11211C]">Voter and ballot totals</h2>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="field-reg" className="block text-sm font-medium text-[#11211C]">
                  Registered Voters{' '}
                  {!canEditRegVoters && <span className="text-xs font-normal text-[#4C635B]">(Preloaded)</span>}
                </label>
                <input
                  id="field-reg"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  readOnly={!canEditRegVoters}
                  disabled={Boolean(prevAccepted?.is_locked)}
                  value={form.registeredVoters}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, registeredVoters: sanitizeDigits(e.target.value) } : prev))
                  }
                  className={`font-data mt-1.5 min-h-[48px] w-full rounded-xl border px-4 py-3 text-base font-semibold focus:outline-none ${
                    !canEditRegVoters
                      ? 'border-[#E8EFEA] bg-[#F7FAF8] text-[#4C635B]'
                      : 'border-[#C2D4CB] bg-white text-[#11211C] focus:border-[#007A4D]'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="field-acc" className="block text-sm font-medium text-[#11211C]">
                  Accredited Voters
                </label>
                <input
                  id="field-acc"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  disabled={Boolean(prevAccepted?.is_locked)}
                  aria-invalid={Boolean(fieldErrors.accredited)}
                  value={form.accreditedVoters}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, accreditedVoters: sanitizeDigits(e.target.value) } : prev))
                  }
                  className={`font-data mt-1.5 min-h-[48px] w-full rounded-xl border bg-white px-4 py-3 text-base font-semibold text-[#11211C] focus:outline-none ${
                    fieldErrors.accredited ? 'border-red-500' : 'border-[#C2D4CB] focus:border-[#007A4D]'
                  }`}
                />
                {fieldErrors.accredited && (
                  <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
                    {fieldErrors.accredited}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="field-valid" className="block text-sm font-medium text-[#11211C]">
                  Valid Votes (from result sheet)
                </label>
                <input
                  id="field-valid"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  disabled={Boolean(prevAccepted?.is_locked)}
                  aria-invalid={Boolean(fieldErrors.validVotes)}
                  value={form.manualValidVotes}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, manualValidVotes: sanitizeDigits(e.target.value) } : prev))
                  }
                  className={`font-data mt-1.5 min-h-[48px] w-full rounded-xl border bg-white px-4 py-3 text-base font-semibold text-[#11211C] focus:outline-none ${
                    fieldErrors.validVotes ? 'border-red-500' : 'border-[#C2D4CB] focus:border-[#007A4D]'
                  }`}
                />
                {fieldErrors.validVotes ? (
                  <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
                    {fieldErrors.validVotes}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-[#4C635B]">
                    Should match party votes total ({formatVoteNumber(validation.calculatedValidVotes)}).
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="field-rejected" className="block text-sm font-medium text-[#11211C]">
                  Rejected Ballots
                </label>
                <input
                  id="field-rejected"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  disabled={Boolean(prevAccepted?.is_locked)}
                  value={form.rejectedBallots}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, rejectedBallots: sanitizeDigits(e.target.value) } : prev))
                  }
                  className="font-data mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 py-3 text-base font-semibold text-[#11211C] focus:border-[#007A4D] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="field-cast" className="block text-sm font-medium text-[#11211C]">
                  Total Votes Cast
                </label>
                <input
                  id="field-cast"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  disabled={Boolean(prevAccepted?.is_locked)}
                  aria-invalid={Boolean(fieldErrors.totalCast)}
                  value={form.totalVotesCast}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, totalVotesCast: sanitizeDigits(e.target.value) } : prev))
                  }
                  className={`font-data mt-1.5 min-h-[48px] w-full rounded-xl border bg-white px-4 py-3 text-base font-semibold text-[#11211C] focus:outline-none ${
                    fieldErrors.totalCast ? 'border-red-500' : 'border-[#C2D4CB] focus:border-[#007A4D]'
                  }`}
                />
                {fieldErrors.totalCast ? (
                  <p role="alert" className="mt-1.5 text-xs font-medium text-red-700">
                    {fieldErrors.totalCast}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-[#4C635B]">
                    Valid + rejected ={' '}
                    <strong className="font-data">
                      {formatVoteNumber(parseNonNegInt(form.manualValidVotes) + parseNonNegInt(form.rejectedBallots))}
                    </strong>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="field-status" className="block text-sm font-medium text-[#11211C]">
                  Reporting Stage
                </label>
                <select
                  id="field-status"
                  disabled={Boolean(prevAccepted?.is_locked)}
                  value={form.reportingStatus}
                  onChange={(e) =>
                    setForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            reportingStatus: e.target.value as Exclude<ReportingStatus, 'officially_declared'>,
                          }
                        : prev
                    )
                  }
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C] focus:border-[#007A4D] focus:outline-none"
                >
                  <option value="partial">Partial (more results still coming)</option>
                  <option value="complete">Complete (all results counted)</option>
                  <option value="disputed">Disputed (hold from overall totals)</option>
                </select>
              </div>
            </div>

            {validation.isValid && validation.isDownwardCorrection && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
                <label htmlFor="field-reason" className="block text-sm font-bold text-amber-950">
                  Reason for Lower Numbers (Required for Administrator Approval)
                </label>
                <p className="mt-1 text-xs text-amber-900">
                  One or more figures are lower than the previous submission. Explain why so an administrator can approve this update.
                </p>
                <textarea
                  id="field-reason"
                  rows={2}
                  value={form.correctionReason}
                  onChange={(e) =>
                    setForm((prev) => (prev ? { ...prev, correctionReason: e.target.value } : prev))
                  }
                  placeholder="e.g., Recount confirmed a typo on the previous tally sheet"
                  className="mt-2 w-full rounded-xl border border-amber-400 bg-white px-3.5 py-2.5 text-sm text-[#11211C]"
                />
                {fieldErrors.correctionReason && (
                  <p role="alert" className="mt-1.5 text-xs font-semibold text-red-700">
                    {fieldErrors.correctionReason}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EFEA] pt-5">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>

            <button
              type="button"
              disabled={Boolean(prevAccepted?.is_locked)}
              onClick={() => setStep(6)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#007A4D] px-6 text-sm font-medium text-white hover:bg-[#064E3B] disabled:opacity-50"
            >
              <span>Continue to supporting evidence</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 6: Upload Supporting Evidence */}
      {step === 6 && selectedContest && selectedCouncil && form && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8">
          <p className="text-xs font-medium text-[#007A4D]">
            {selectedContest.title} · {selectedCouncil.short_name} · {selectedWard}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#11211C]">
            6. Upload supporting evidence
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4C635B]">
            {evidenceRequired
              ? 'Please attach a clear photo or PDF of the signed result sheet (Form EC8A / EC8C) for administrator review.'
              : 'Optional: attach a photo or PDF of the signed result sheet (Form EC8A / EC8C) if available.'}
          </p>

          <div className="mt-6">
            {evidenceFileName ? (
              <div className="rounded-2xl border border-[#DCE6E1] bg-[#F7FAF8] p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#007A4D] border border-[#DCE6E1]">
                      {evidencePreviewUrl ? <FileImage className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#11211C]">{evidenceFileName}</div>
                      {evidenceFileSize > 0 && (
                        <div className="font-data text-xs text-[#4C635B]">
                          {(evidenceFileSize / 1024).toFixed(0)} KB · Attached
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearEvidence}
                    aria-label="Remove attached evidence"
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DCE6E1] bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <X className="h-4 w-4" />
                    <span>Remove</span>
                  </button>
                </div>

                {evidencePreviewUrl && (
                  <img
                    src={evidencePreviewUrl}
                    alt="Uploaded result sheet preview"
                    className="max-h-72 w-full rounded-xl border border-[#DCE6E1] bg-white object-contain"
                  />
                )}
              </div>
            ) : (
              <label className="flex min-h-[168px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#C2D4CB] bg-[#FAFCFB] p-6 text-center transition-colors hover:border-[#007A4D] hover:bg-[#F4FAF6]">
                <Upload className="h-8 w-8 text-[#007A4D]" aria-hidden="true" />
                <span className="mt-3 text-base font-semibold text-[#11211C]">
                  Tap to upload result sheet photo or PDF
                </span>
                <span className="mt-1 text-xs text-[#4C635B]">JPG, PNG, WebP, or PDF · Maximum 5 MB</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={handleEvidenceFileChange}
                  className="sr-only"
                />
              </label>
            )}

            {evidenceError && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                {evidenceError}
              </p>
            )}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8EFEA] pt-5">
            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to results</span>
            </button>

            <button
              type="button"
              onClick={() => setStep(7)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#007A4D] px-6 text-sm font-medium text-white hover:bg-[#064E3B]"
            >
              <span>{evidenceFileName ? 'Review and submit' : 'Skip and review'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 7: Review and Submit */}
      {step === 7 && selectedContest && selectedCouncil && form && validation && (
        <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 sm:p-8 space-y-6">
          <div className="border-b border-[#E8EFEA] pb-5">
            <h1 className="text-2xl font-semibold tracking-tight text-[#11211C]">7. Review and submit</h1>
            <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">
              Check your figures carefully before submitting.
            </p>
          </div>

          {/* Location & Election Summary */}
          <dl className="grid gap-4 rounded-2xl bg-[#F7FAF8] p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[#4C635B]">Election type</dt>
              <dd className="mt-0.5 font-semibold text-[#11211C]">{selectedContest.title}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#4C635B]">Area council</dt>
              <dd className="mt-0.5 font-semibold text-[#11211C]">{selectedCouncil.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#4C635B]">Ward</dt>
              <dd className="mt-0.5 font-medium text-[#11211C]">{selectedWard}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#4C635B]">Polling unit</dt>
              <dd className="mt-0.5 font-medium text-[#11211C]">{effectivePollingUnit}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#4C635B]">Reporting stage</dt>
              <dd className="mt-0.5 font-medium capitalize text-[#11211C]">{form.reportingStatus}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#4C635B]">Supporting evidence</dt>
              <dd className="mt-0.5 font-medium text-[#11211C]">
                {evidenceFileName || 'None attached'}
              </dd>
            </div>
          </dl>

          {!validation.isValid && (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="font-semibold">Please check your totals before submitting:</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs">
                {validation.discrepancies.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Party Votes Review */}
          <div className="divide-y divide-[#E8EFEA] rounded-2xl border border-[#DCE6E1]">
            {contestCandidates.map(({ candidate, party }) => {
              const candVotes = parseNonNegInt(form.partyVotes[candidate.id] ?? '0');
              const sharePct =
                validation.calculatedValidVotes > 0
                  ? (candVotes / validation.calculatedValidVotes) * 100
                  : null;
              return (
                <div key={candidate.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="flex items-center gap-2.5">
                    <PartyLogo
                      abbreviation={party.abbreviation}
                      name={party.name}
                      logoUrl={party.logo_url}
                      colorHex={party.color_hex}
                      size="sm"
                    />
                    <span className="font-medium text-[#11211C]">
                      {party.abbreviation} · {candidate.full_name}
                    </span>
                  </div>
                  <div className="font-data text-right">
                    <span className="font-bold text-[#11211C]">{formatVoteNumber(candVotes)}</span>
                    {sharePct !== null && (
                      <span className="ml-2 text-xs text-[#4C635B]">({formatPercent(sharePct)})</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Ballot Totals Review */}
          <div className="grid grid-cols-2 gap-4 border-y border-[#E8EFEA] py-5 text-sm sm:grid-cols-5">
            <div>
              <div className="text-xs text-[#4C635B]">Registered</div>
              <div className="font-data mt-1 font-bold text-[#11211C]">
                {formatVoteNumber(parseNonNegInt(form.registeredVoters))}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#4C635B]">Accredited</div>
              <div className="font-data mt-1 font-bold text-[#11211C]">
                {formatVoteNumber(parseNonNegInt(form.accreditedVoters))}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#4C635B]">Valid votes</div>
              <div className="font-data mt-1 font-bold text-[#007A4D]">
                {formatVoteNumber(parseNonNegInt(form.manualValidVotes))}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#4C635B]">Rejected</div>
              <div className="font-data mt-1 font-bold text-[#11211C]">
                {formatVoteNumber(parseNonNegInt(form.rejectedBallots))}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#4C635B]">Total cast</div>
              <div className="font-data mt-1 font-bold text-[#11211C]">
                {formatVoteNumber(parseNonNegInt(form.totalVotesCast))}
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={() => setStep(6)}
              className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-[#DCE6E1] px-5 text-sm font-medium text-[#11211C] hover:bg-[#F7FAF8]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Edit details</span>
            </button>

            <button
              type="button"
              disabled={submitting || Boolean(prevAccepted?.is_locked)}
              onClick={() => void handleSubmitFinal()}
              className="inline-flex min-h-[54px] items-center justify-center gap-2.5 rounded-xl bg-[#007A4D] px-8 text-base font-medium text-white transition-colors hover:bg-[#064E3B] disabled:opacity-50"
            >
              <Send className="h-5 w-5" />
              <span>
                {submitting
                  ? 'Submitting...'
                  : !isOnline
                    ? 'Save offline to submit later'
                    : 'Submit results'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* Quiet Collapsible Drawers: Saved Drafts & Offline Queue · Recent Submissions · Backup Officer */}
      <div className="space-y-3 pt-2">
        {/* Saved Drafts & Offline Queue */}
        <div className="rounded-2xl border border-[#DCE6E1] bg-white">
          <button
            type="button"
            onClick={() => setShowSavedDrawer((v) => !v)}
            aria-expanded={showSavedDrawer}
            className="flex min-h-[52px] w-full items-center justify-between px-5 py-3 text-left text-sm font-semibold text-[#11211C]"
          >
            <span>
              Saved Drafts ({drafts.length}) &amp; Offline Queue ({pendingQueueCount} pending)
            </span>
            {showSavedDrawer ? <ChevronUp className="h-4 w-4 text-[#4C635B]" /> : <ChevronDown className="h-4 w-4 text-[#4C635B]" />}
          </button>

          {showSavedDrawer && (
            <div className="space-y-4 border-t border-[#E8EFEA] p-5 text-sm">
              {pendingQueueCount > 0 && isOnline && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleSyncNow()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#007A4D] px-4 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Sending saved results...' : `Send ${pendingQueueCount} Saved Results Now`}</span>
                </button>
              )}

              {drafts.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#4C635B]">Saved Drafts</div>
                  {drafts.map((d) => (
                    <div
                      key={d.key}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8EFEA] p-3.5"
                    >
                      <div>
                        <div className="font-semibold text-[#11211C]">
                          {d.contestTitle} · {d.areaCouncilName}
                        </div>
                        <div className="font-data text-xs text-[#4C635B]">
                          Saved {new Date(d.savedAt).toLocaleString('en-NG')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleResumeDraft(d)}
                          className="min-h-[38px] rounded-lg bg-[#007A4D] px-3.5 text-xs font-semibold text-white"
                        >
                          Continue
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteOfflineDraft(d.key).then(refreshLocalStores)}
                          aria-label="Delete saved draft"
                          className="min-h-[38px] rounded-lg border border-[#DCE6E1] px-2.5 text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {queue.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#4C635B]">Offline Queue</div>
                  {queue.map((q) => (
                    <div
                      key={q.clientSubmissionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8EFEA] p-3.5"
                    >
                      <div>
                        <div className="font-semibold text-[#11211C]">
                          {q.contestTitle} · {q.areaCouncilName}
                        </div>
                        <div className="text-xs text-[#4C635B]">{q.serverMessage ?? q.syncState}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold capitalize text-[#007A4D]">
                          {q.syncState.replace(/_/g, ' ')}
                        </span>
                        {q.syncState === 'synchronised' && (
                          <button
                            type="button"
                            onClick={() =>
                              void removeQueuedSubmission(q.clientSubmissionId).then(refreshLocalStores)
                            }
                            aria-label="Clear synced item"
                            className="rounded-lg p-1.5 text-[#4C635B] hover:bg-[#F7FAF8]"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {drafts.length === 0 && queue.length === 0 && (
                <p className="text-xs text-[#4C635B]">No saved drafts or offline submissions.</p>
              )}
            </div>
          )}
        </div>

        {/* My Recent Submissions */}
        {mySubmissions.length > 0 && (
          <div className="rounded-2xl border border-[#DCE6E1] bg-white">
            <button
              type="button"
              onClick={() => setShowHistoryDrawer((v) => !v)}
              aria-expanded={showHistoryDrawer}
              className="flex min-h-[52px] w-full items-center justify-between px-5 py-3 text-left text-sm font-semibold text-[#11211C]"
            >
              <span>My Recent Submissions ({mySubmissions.length})</span>
              {showHistoryDrawer ? <ChevronUp className="h-4 w-4 text-[#4C635B]" /> : <ChevronDown className="h-4 w-4 text-[#4C635B]" />}
            </button>
            {showHistoryDrawer && (
              <div className="divide-y divide-[#E8EFEA] border-t border-[#E8EFEA] px-5 text-sm">
                {mySubmissions.map((sub) => {
                  const ct = snapshot.contests.find((c) => c.id === sub.contest_id);
                  const ac = snapshot.areaCouncils.find((a) => a.id === sub.area_council_id);
                  const isReturned = sub.status === 'returned_for_correction';
                  return (
                    <div key={sub.id} className="space-y-2 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#11211C]">
                            {ct?.title ?? 'Election'} · {ac?.short_name ?? 'Area Council'}
                          </div>
                          <div className="font-data text-xs text-[#4C635B]">
                            {new Date(sub.created_at).toLocaleString('en-NG')} · {formatVoteNumber(sub.manual_valid_votes)} valid votes
                            {sub.ward_name ? ` · ${sub.ward_name}` : ''}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            isReturned
                              ? 'text-amber-700'
                              : sub.status === 'rejected' || sub.status === 'flagged_inconsistent'
                                ? 'text-red-700'
                                : 'text-[#007A4D]'
                          }`}
                        >
                          {friendlySubmissionStatus(sub.status)}
                        </span>
                      </div>
                      {sub.review_note && (
                        <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-950">
                          <strong>Administrator note:</strong> {sub.review_note}
                        </div>
                      )}
                      {isReturned && (
                        <button
                          type="button"
                          onClick={() => {
                            prepareFormForCouncil(sub.contest_id, sub.area_council_id);
                            if (sub.ward_name) setSelectedWard(sub.ward_name);
                            if (sub.polling_unit) setPollingUnit(sub.polling_unit);
                            setStep(5);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#007A4D] px-3.5 text-xs font-medium text-white hover:bg-[#064E3B]"
                        >
                          Revise &amp; Resubmit
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Primary Officer Backup Activation */}
        {isPrimaryForSelected && (
          <div className="rounded-2xl border border-[#DCE6E1] bg-white">
            <button
              type="button"
              onClick={() => setShowBackupDrawer((v) => !v)}
              aria-expanded={showBackupDrawer}
              className="flex min-h-[52px] w-full items-center justify-between px-5 py-3 text-left text-sm font-semibold text-[#11211C]"
            >
              <span className="inline-flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#007A4D]" />
                <span>Activate Backup Officer</span>
              </span>
              {showBackupDrawer ? <ChevronUp className="h-4 w-4 text-[#4C635B]" /> : <ChevronDown className="h-4 w-4 text-[#4C635B]" />}
            </button>
            {showBackupDrawer && (
              <form onSubmit={handleActivateBackup} className="space-y-3 border-t border-[#E8EFEA] p-5">
                <p className="text-xs text-[#4C635B]">
                  Grant temporary submission access to your assigned backup officer for this Area Council.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={backupUserId}
                    onChange={(e) => setBackupUserId(e.target.value)}
                    placeholder="Backup officer account ID"
                    className="min-h-[44px] rounded-xl border border-[#C2D4CB] px-3.5 text-sm text-[#11211C]"
                  />
                  <input
                    type="text"
                    value={backupReason}
                    onChange={(e) => setBackupReason(e.target.value)}
                    placeholder="Reason (optional)"
                    className="min-h-[44px] rounded-xl border border-[#C2D4CB] px-3.5 text-sm text-[#11211C]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={activatingBackup || !backupUserId.trim()}
                  className="min-h-[44px] rounded-xl bg-[#064E3B] px-4 text-xs font-semibold text-white hover:bg-[#007A4D] disabled:opacity-50"
                >
                  {activatingBackup ? 'Activating...' : 'Activate Backup Access'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
