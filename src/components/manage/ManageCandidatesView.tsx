import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  ImagePlus,
  Lock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  createPoliticalPartyRecord,
  saveCandidateRecord,
  updatePartyLogoUrl,
  uploadPartyLogoFile,
  type AdminWorkspaceData,
} from '../../lib/api';
import {
  buildCandidateImportPreview,
  buildCandidatesCsvContent,
  CANDIDATE_STATUS_OPTIONS,
  deriveEligibilityForStatus,
  OFFICIAL_INEC_PORTAL_URL,
  parseCandidateSpreadsheetBuffer,
  triggerCsvDownload,
  validateHttpsUrl,
  validatePartyLogoFile,
  validatePartyLogoUrl,
  type CandidateImportPreviewSummary,
} from '../../lib/candidateImport';
import { formatUserFriendlyError } from '../../lib/feedback';
import type {
  Candidate,
  CandidateStatus,
  DashboardSnapshot,
} from '../../types/election';
import { PartyLogo } from '../CivicPrimitives';

interface ManageCandidatesViewProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onRefresh: () => Promise<void>;
}

interface CandidateEditorState {
  id?: string;
  contestId: string;
  partyId: string;
  candidateCode: string;
  fullName: string;
  runningMateName: string;
  candidateStatus: CandidateStatus;
  sourceDocument: string;
  sourcePublicationDate: string;
  officialRemarks: string;
  changeReason: string;
}

function getStatusBadge(status: CandidateStatus): { label: string; cls: string } {
  switch (status) {
    case 'active':
      return { label: 'Active', cls: 'border-[#247A52]/30 bg-emerald-50 text-[#123C2D]' };
    case 'court_order_pending':
      return { label: 'Court order', cls: 'border-[#B45309]/40 bg-amber-50 text-amber-900' };
    case 'substituted':
      return { label: 'Substituted', cls: 'border-sky-300 bg-sky-50 text-sky-900' };
    case 'withdrawn':
      return { label: 'Withdrawn', cls: 'border-[#E2E8E4] bg-[#F5F7F6] text-[#66736D]' };
    case 'disqualified':
      return { label: 'Disqualified', cls: 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]' };
    case 'inactive':
      return { label: 'Inactive', cls: 'border-[#E2E8E4] bg-[#F5F7F6] text-[#66736D]' };
  }
}

export const ManageCandidatesView: React.FC<ManageCandidatesViewProps> = ({
  snapshot,
  adminData,
  onRefresh,
}) => {
  const { profile, hasPermission } = useAuth();
  const canManage = hasPermission('manage_parties_candidates');
  const env = snapshot.environment;

  const [selectedContestId, setSelectedContestId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Add/Edit modal state
  const [editor, setEditor] = useState<CandidateEditorState | null>(null);
  const [savingCandidate, setSavingCandidate] = useState(false);

  // Bulk import modal state
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState<CandidateImportPreviewSummary | null>(null);
  const [importSourceUrl, setImportSourceUrl] = useState(OFFICIAL_INEC_PORTAL_URL);
  const [importPubDate, setImportPubDate] = useState('2026-10-31');
  const [importReason, setImportReason] = useState(
    'Official INEC 2027 candidate update published 31 October 2026'
  );
  const [parsingImport, setParsingImport] = useState(false);
  const [publishingImport, setPublishingImport] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Party logos modal state
  const [showLogosModal, setShowLogosModal] = useState(false);
  const [logoBusyPartyId, setLogoBusyPartyId] = useState<string | null>(null);
  const [logoUrlDrafts, setLogoUrlDrafts] = useState<Record<string, string>>({});

  const enabledContests = useMemo(
    () => [...snapshot.contests].sort((a, b) => a.display_order - b.display_order),
    [snapshot.contests]
  );

  const contestById = useMemo(
    () => new Map(snapshot.contests.map((c) => [c.id, c])),
    [snapshot.contests]
  );
  const constituencyById = useMemo(
    () => new Map(snapshot.constituencies.map((c) => [c.id, c])),
    [snapshot.constituencies]
  );
  const partyById = useMemo(
    () => new Map(snapshot.parties.map((p) => [p.id, p])),
    [snapshot.parties]
  );

  // Candidates already referenced by accepted results, submissions, or declarations
  const resultLinkedCandidateIds = useMemo(() => {
    const ids = new Set<string>();
    for (const res of snapshot.currentResults) {
      for (const pv of res.party_votes) {
        if (pv.candidate_id) ids.add(pv.candidate_id);
      }
    }
    for (const row of adminData.submissionPartyVotes) {
      if (row.candidate_id) ids.add(row.candidate_id);
    }
    for (const decl of adminData.allDeclarations) {
      if (decl.declared_winner_candidate_id) ids.add(decl.declared_winner_candidate_id);
    }
    return ids;
  }, [snapshot.currentResults, adminData.submissionPartyVotes, adminData.allDeclarations]);

  const contestCounts = useMemo(() => {
    const map = new Map<string, { total: number; eligible: number; courtOrder: number }>();
    for (const c of snapshot.candidates) {
      const cur = map.get(c.contest_id) ?? { total: 0, eligible: 0, courtOrder: 0 };
      cur.total += 1;
      const st = c.candidate_status ?? (c.is_active ? 'active' : 'inactive');
      if (st === 'court_order_pending') cur.courtOrder += 1;
      else if (c.is_active && c.is_eligible) cur.eligible += 1;
      map.set(c.contest_id, cur);
    }
    return map;
  }, [snapshot.candidates]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...snapshot.candidates]
      .filter((c) => selectedContestId === 'all' || c.contest_id === selectedContestId)
      .filter((c) => {
        if (statusFilter === 'all') return true;
        const st = c.candidate_status ?? (c.is_active ? 'active' : 'inactive');
        return st === statusFilter;
      })
      .filter((c) => {
        if (!q) return true;
        const party = partyById.get(c.party_id);
        const contest = contestById.get(c.contest_id);
        return (
          c.full_name.toLowerCase().includes(q) ||
          (c.running_mate_name ?? '').toLowerCase().includes(q) ||
          (c.candidate_code ?? '').toLowerCase().includes(q) ||
          (party?.abbreviation ?? '').toLowerCase().includes(q) ||
          (party?.name ?? '').toLowerCase().includes(q) ||
          (contest?.title ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ca = contestById.get(a.contest_id)?.display_order ?? 99;
        const cb = contestById.get(b.contest_id)?.display_order ?? 99;
        if (ca !== cb) return ca - cb;
        const pa = partyById.get(a.party_id)?.ballot_order ?? 999;
        const pb = partyById.get(b.party_id)?.ballot_order ?? 999;
        return pa - pb;
      });
  }, [snapshot.candidates, selectedContestId, statusFilter, searchQuery, contestById, partyById]);

  const openAddEditor = () => {
    const defaultContest =
      (selectedContestId !== 'all' ? selectedContestId : enabledContests[0]?.id) ?? '';
    setEditor({
      contestId: defaultContest,
      partyId: snapshot.parties[0]?.id ?? '',
      candidateCode: '',
      fullName: '',
      runningMateName: '',
      candidateStatus: 'active',
      sourceDocument: OFFICIAL_INEC_PORTAL_URL,
      sourcePublicationDate: '2026-10-31',
      officialRemarks: '',
      changeReason: 'Added official candidate record',
    });
  };

  const openEditEditor = (cand: Candidate) => {
    const st: CandidateStatus = cand.candidate_status ?? (cand.is_active ? 'active' : 'inactive');
    setEditor({
      id: cand.id,
      contestId: cand.contest_id,
      partyId: cand.party_id,
      candidateCode: cand.candidate_code ?? '',
      fullName: cand.full_name,
      runningMateName: cand.running_mate_name ?? '',
      candidateStatus: st,
      sourceDocument: cand.source_document ?? '',
      sourcePublicationDate: cand.source_publication_date ?? '',
      officialRemarks: cand.official_remarks ?? '',
      changeReason: '',
    });
  };

  const handleSaveCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor || !canManage) return;
    setNotice(null);

    if (!editor.contestId || !editor.partyId || !editor.fullName.trim()) {
      setNotice({ type: 'error', text: 'Select a contest, political party, and enter the candidate full name.' });
      return;
    }

    const isLinked = Boolean(editor.id && resultLinkedCandidateIds.has(editor.id));
    if (!editor.changeReason.trim()) {
      setNotice({
        type: 'error',
        text: isLinked
          ? 'This candidate has recorded election results. Provide an official reason for this update.'
          : 'Enter a brief reason or reference for the audit log.',
      });
      return;
    }

    let safeSourceUrl: string | null = null;
    try {
      safeSourceUrl = validateHttpsUrl(editor.sourceDocument, 'Official source document');
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Invalid source document URL.' });
      return;
    }

    const { is_eligible, is_active } = deriveEligibilityForStatus(editor.candidateStatus);

    setSavingCandidate(true);
    try {
      await saveCandidateRecord({
        id: editor.id,
        environment: env,
        contestId: editor.contestId,
        partyId: editor.partyId,
        candidateCode: editor.candidateCode || null,
        fullName: editor.fullName,
        runningMateName: editor.runningMateName.trim() || null,
        candidateStatus: editor.candidateStatus,
        isEligible: is_eligible,
        isActive: is_active,
        sourceDocument: safeSourceUrl,
        sourcePublicationDate: editor.sourcePublicationDate || null,
        officialRemarks: editor.officialRemarks.trim() || null,
        changeReason: editor.changeReason,
        actorUserId: profile?.id ?? null,
      });
      await onRefresh();
      setNotice({
        type: 'success',
        text: editor.id
          ? `Candidate record updated (${editor.fullName.trim()}). Changes are now live across the dashboard.`
          : `Candidate added (${editor.fullName.trim()}).`,
      });
      setEditor(null);
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Unable to save candidate record.'),
      });
    } finally {
      setSavingCandidate(false);
    }
  };

  const handleImportFileSelected = async (file: File | null) => {
    if (!file) return;
    setParsingImport(true);
    setNotice(null);
    setImportPreview(null);
    setImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const rows = await parseCandidateSpreadsheetBuffer(buffer, file.name);
      const preview = buildCandidateImportPreview({
        rows,
        contests: snapshot.contests,
        constituencies: snapshot.constituencies,
        parties: snapshot.parties,
        candidates: snapshot.candidates,
        resultLinkedCandidateIds,
      });
      setImportPreview(preview);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not read the selected spreadsheet file.',
      });
    } finally {
      setParsingImport(false);
    }
  };

  const handlePublishImport = async () => {
    if (!importPreview || !canManage) return;
    setNotice(null);

    if (!importReason.trim()) {
      setNotice({ type: 'error', text: 'Provide a reason for this candidate import before publishing.' });
      return;
    }

    let safeDefaultSource: string | null = null;
    try {
      safeDefaultSource = validateHttpsUrl(importSourceUrl, 'Official source document');
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Invalid official source URL.' });
      return;
    }

    const actionable = importPreview.items.filter(
      (item) => item.action === 'create' || item.action === 'update'
    );
    if (actionable.length === 0) {
      setNotice({ type: 'error', text: 'There are no new or updatable rows to publish.' });
      return;
    }

    setPublishingImport(true);
    try {
      const partyIdByAbbr = new Map(
        snapshot.parties.map((p) => [p.abbreviation.trim().toUpperCase(), p.id])
      );
      let maxBallotOrder = snapshot.parties.reduce((max, p) => Math.max(max, p.ballot_order), 0);

      let created = 0;
      let updated = 0;

      for (const item of actionable) {
        if (!item.matchedContestId) continue;

        let partyId = item.matchedPartyId ?? partyIdByAbbr.get(item.row.partyAbbreviation) ?? null;
        if (!partyId && item.row.partyAbbreviation && item.row.partyName) {
          maxBallotOrder += 1;
          const createdParty = await createPoliticalPartyRecord({
            environment: env,
            abbreviation: item.row.partyAbbreviation,
            name: item.row.partyName,
            ballotOrder: maxBallotOrder,
          });
          partyId = createdParty.id;
          partyIdByAbbr.set(createdParty.abbreviation.toUpperCase(), createdParty.id);
        }

        if (!partyId) continue;

        const { is_eligible, is_active } = deriveEligibilityForStatus(item.row.candidateStatus);
        await saveCandidateRecord({
          id: item.existingCandidateId ?? undefined,
          environment: env,
          contestId: item.matchedContestId,
          partyId,
          candidateCode: item.row.candidateCode || null,
          fullName: item.row.fullName,
          runningMateName: item.row.runningMateName,
          candidateStatus: item.row.candidateStatus,
          isEligible: is_eligible,
          isActive: is_active,
          sourceDocument: item.row.sourceDocument ?? safeDefaultSource,
          sourcePublicationDate: item.row.sourcePublicationDate ?? (importPubDate || null),
          officialRemarks: item.row.officialRemarks,
          changeReason: `${importReason.trim()} (file: ${importFileName})`,
          actorUserId: profile?.id ?? null,
        });

        if (item.action === 'create') created += 1;
        else updated += 1;
      }

      await onRefresh();
      setShowImportModal(false);
      setImportPreview(null);
      setImportFileName('');
      setNotice({
        type: 'success',
        text: `Published candidate import: ${created} added, ${updated} updated${
          importPreview.blockedCount > 0
            ? `, ${importPreview.blockedCount} protected (linked to existing results)`
            : ''
        }.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Candidate import stopped due to an error.'),
      });
    } finally {
      setPublishingImport(false);
    }
  };

  const handleDownloadTemplate = () => {
    const sampleCsv = [
      'candidate_code,contest_code,contest_title,constituency,party_abbreviation,party_name,full_name,running_mate_name,candidate_status,source_document,source_publication_date,official_remarks',
      `INEC-2027-PRES-APC,FCT-PRES,Presidential Election,Federal Capital Territory (Presidential),APC,All Progressives Congress,CANDIDATE FULL NAME,RUNNING MATE FULL NAME,active,${OFFICIAL_INEC_PORTAL_URL},2026-10-31,`,
      `INEC-2027-SEN-FCT-APC,FCT-SEN,FCT Senatorial Election,FCT Senatorial District,APC,All Progressives Congress,CANDIDATE FULL NAME,,active,${OFFICIAL_INEC_PORTAL_URL},2026-10-31,`,
      `INEC-2027-HOR-AB-APC,FCT-HOR-AMAC-BWARI,House of Representatives — AMAC/Bwari,AMAC / Bwari Federal Constituency,APC,All Progressives Congress,CANDIDATE FULL NAME,,active,${OFFICIAL_INEC_PORTAL_URL},2026-10-31,`,
      `INEC-2027-HOR-AGKK-APC,FCT-HOR-AGKK,House of Representatives — Abaji/Gwagwalada/Kuje/Kwali,Abaji / Gwagwalada / Kuje / Kwali Federal Constituency,APC,All Progressives Congress,CANDIDATE FULL NAME,,active,${OFFICIAL_INEC_PORTAL_URL},2026-10-31,`,
    ].join('\n');
    triggerCsvDownload('fct-ecc-candidate-import-template.csv', sampleCsv);
  };

  const handleExportCurrentCsv = () => {
    const csv = buildCandidatesCsvContent({
      candidates: snapshot.candidates,
      contests: snapshot.contests,
      constituencies: snapshot.constituencies,
      parties: snapshot.parties,
    });
    triggerCsvDownload(
      `fct-ecc-candidates-${env}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv
    );
  };

  const handleUploadPartyLogo = async (partyId: string, partyAbbr: string, file: File | null) => {
    if (!file || !canManage) return;
    const validationErr = validatePartyLogoFile(file);
    if (validationErr) {
      setNotice({ type: 'error', text: validationErr });
      return;
    }
    setLogoBusyPartyId(partyId);
    setNotice(null);
    try {
      await uploadPartyLogoFile({
        environment: env,
        partyId,
        partyAbbreviation: partyAbbr,
        file,
      });
      await onRefresh();
      setNotice({ type: 'success', text: `Uploaded official logo for ${partyAbbr}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, `Could not upload logo for ${partyAbbr}.`),
      });
    } finally {
      setLogoBusyPartyId(null);
    }
  };

  const handleSaveLogoUrl = async (partyId: string, partyAbbr: string, rawUrl: string) => {
    if (!canManage) return;
    setNotice(null);
    let safeUrl: string | null = null;
    try {
      safeUrl = validatePartyLogoUrl(rawUrl, 'Party logo URL');
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Invalid logo URL.' });
      return;
    }
    setLogoBusyPartyId(partyId);
    try {
      await updatePartyLogoUrl({ partyId, logoUrl: safeUrl });
      await onRefresh();
      setNotice({
        type: 'success',
        text: safeUrl
          ? `Updated verified logo URL for ${partyAbbr}.`
          : `Removed logo for ${partyAbbr} (showing abbreviation badge).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, `Could not update logo for ${partyAbbr}.`),
      });
    } finally {
      setLogoBusyPartyId(null);
    }
  };

  const editorContest = editor ? contestById.get(editor.contestId) ?? null : null;
  const editorIsLinked = Boolean(editor?.id && resultLinkedCandidateIds.has(editor.id));

  const recentHistoryRows = useMemo(() => {
    if (adminData.candidateHistory.length > 0) {
      return adminData.candidateHistory.slice(0, 25).map((h) => ({
        id: h.id,
        time: h.changed_at,
        action: h.action,
        summary: String(
          (h.new_record as { full_name?: string })?.full_name ?? 'Candidate record'
        ),
        status: String((h.new_record as { candidate_status?: string })?.candidate_status ?? ''),
        reason: h.change_reason ?? '—',
        source: h.source_document,
      }));
    }
    return adminData.auditLogs
      .filter((log) => log.entity_type === 'candidate')
      .slice(0, 25)
      .map((log) => ({
        id: log.id,
        time: log.created_at,
        action: log.action.replace('candidate_', ''),
        summary: log.summary,
        status: String((log.metadata as { new_status?: string })?.new_status ?? ''),
        reason: String((log.metadata as { change_reason?: string })?.change_reason ?? '—'),
        source: ((log.metadata as { source_document?: string })?.source_document as string) || null,
      }));
  }, [adminData.candidateHistory, adminData.auditLogs]);

  return (
    <div className="space-y-4">
      {/* Header & Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[#202B26]">
            Manage Candidates
          </h1>
          <p className="mt-0.5 text-[13px] text-[#66736D]">
            Single authoritative candidate register synced to the public dashboard, data entry, TV mode, and reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <button
                type="button"
                onClick={openAddEditor}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#123C2D] px-3.5 text-[13px] font-medium text-white hover:bg-[#0D2C21]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add candidate</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setImportFileName('');
                  setShowImportModal(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#123C2D] bg-white px-3 text-[13px] font-medium text-[#123C2D] hover:bg-[#F5F7F6]"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>Import CSV / Excel</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const initial: Record<string, string> = {};
                  for (const p of snapshot.parties) initial[p.id] = p.logo_url ?? '';
                  setLogoUrlDrafts(initial);
                  setShowLogosModal(true);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
              >
                <ImagePlus className="h-4 w-4 text-[#123C2D]" aria-hidden="true" />
                <span>Party logos</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleExportCurrentCsv}
            disabled={snapshot.candidates.length === 0}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D] disabled:opacity-50"
          >
            <Download className="h-4 w-4 text-[#66736D]" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-[13px] font-medium ${
            notice.type === 'error'
              ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
              : 'border-[#247A52]/30 bg-white text-[#123C2D]'
          }`}
        >
          <div className="flex items-start gap-2">
            {notice.type === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#247A52]" aria-hidden="true" />
            )}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="shrink-0 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Contest Filter Strip */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedContestId('all')}
          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-3 text-[12px] font-medium transition-colors ${
            selectedContestId === 'all'
              ? 'border-[#123C2D] bg-[#123C2D] text-white'
              : 'border-[#E2E8E4] bg-white text-[#202B26] hover:border-[#123C2D]'
          }`}
        >
          <span>All contests</span>
          <span className="font-data opacity-80">({snapshot.candidates.length})</span>
        </button>

        {enabledContests.map((contest) => {
          const stats = contestCounts.get(contest.id) ?? { total: 0, eligible: 0, courtOrder: 0 };
          const active = selectedContestId === contest.id;
          return (
            <button
              key={contest.id}
              type="button"
              onClick={() => setSelectedContestId(contest.id)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-3 text-[12px] font-medium transition-colors ${
                active
                  ? 'border-[#123C2D] bg-[#123C2D] text-white'
                  : 'border-[#E2E8E4] bg-white text-[#202B26] hover:border-[#123C2D]'
              }`}
            >
              <span>{contest.title}</span>
              <span className="font-data opacity-80">
                ({stats.eligible}
                {stats.courtOrder > 0 ? `+${stats.courtOrder}` : ''})
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Status Filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66736D]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search candidate, running mate, party, or code..."
            className="min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white pl-9 pr-3 text-[13px] text-[#202B26] placeholder:text-[#66736D] focus:border-[#123C2D] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by candidate status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[38px] rounded-md border border-[#E2E8E4] bg-white px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
          >
            <option value="all">All statuses</option>
            {CANDIDATE_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <span className="font-data text-[12px] text-[#66736D] whitespace-nowrap">
            {filteredCandidates.length} shown
          </span>
        </div>
      </div>

      {/* Candidate Directory Table */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8E4] bg-white">
        {filteredCandidates.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-[#66736D]">
            {snapshot.candidates.length === 0
              ? 'No candidates loaded in this environment yet. Import the official INEC CSV/Excel list or run Migration 007.'
              : 'No candidates match the selected filter or search.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E2E8E4] bg-[#F5F7F6] text-[11px] font-semibold uppercase tracking-wide text-[#66736D]">
                  <th className="px-3 py-2.5 w-10">#</th>
                  <th className="px-3 py-2.5">Party</th>
                  <th className="px-3 py-2.5">Candidate / Running Mate</th>
                  <th className="px-3 py-2.5">Contest</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Source / Remarks</th>
                  {canManage && <th className="px-3 py-2.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E4] text-[13px]">
                {filteredCandidates.map((cand) => {
                  const party = partyById.get(cand.party_id);
                  const contest = contestById.get(cand.contest_id);
                  const status: CandidateStatus =
                    cand.candidate_status ?? (cand.is_active ? 'active' : 'inactive');
                  const badge = getStatusBadge(status);
                  const isLinked = resultLinkedCandidateIds.has(cand.id);
                  return (
                    <tr key={cand.id} className="hover:bg-[#F5F7F6]/60">
                      <td className="font-data px-3 py-2.5 text-[12px] text-[#66736D]">
                        {party?.ballot_order ?? '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <PartyLogo
                            abbreviation={party?.abbreviation ?? '?'}
                            name={party?.name ?? 'Unknown party'}
                            logoUrl={party?.logo_url ?? null}
                            colorHex={party?.color_hex ?? '#334155'}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[#123C2D]">
                              {party?.abbreviation ?? '—'}
                            </div>
                            <div className="truncate max-w-[140px] text-[11px] text-[#66736D]">
                              {party?.name ?? ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5 font-medium text-[#202B26]">
                          <span>{cand.full_name}</span>
                          {isLinked && (
                            <span
                              title="Linked to recorded election results — protected from silent overwrite"
                              className="inline-flex items-center text-[#123C2D]"
                            >
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        {cand.running_mate_name && (
                          <div className="text-[12px] text-[#66736D]">
                            Running mate: {cand.running_mate_name}
                          </div>
                        )}
                        {cand.candidate_code && (
                          <div className="font-data text-[11px] text-[#66736D]">
                            {cand.candidate_code}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[12px] text-[#202B26]">
                        <div>{contest?.title ?? '—'}</div>
                        {contest && (
                          <div className="text-[11px] text-[#66736D]">
                            {constituencyById.get(contest.constituency_id)?.name ?? ''}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[12px] text-[#66736D] max-w-[220px]">
                        {cand.source_publication_date && (
                          <div className="font-data text-[11px] text-[#202B26]">
                            INEC · {cand.source_publication_date}
                          </div>
                        )}
                        {cand.official_remarks && (
                          <div className="truncate text-[11px]" title={cand.official_remarks}>
                            {cand.official_remarks}
                          </div>
                        )}
                        {cand.source_document && cand.source_document.startsWith('https://') && (
                          <a
                            href={cand.source_document}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#123C2D] hover:underline"
                          >
                            <span>Official PDF</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </td>
                      {canManage && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openEditEditor(cand)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[12px] font-medium text-[#202B26] hover:border-[#123C2D]"
                          >
                            <Pencil className="h-3 w-3 text-[#123C2D]" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Collapsible Candidate Audit History */}
      <section className="rounded-lg border border-[#E2E8E4] bg-white">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-[13px] font-medium text-[#202B26]"
        >
          <span className="inline-flex items-center gap-2">
            <History className="h-4 w-4 text-[#123C2D]" aria-hidden="true" />
            <span>Candidate change history ({recentHistoryRows.length})</span>
          </span>
          {showHistory ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showHistory && (
          <div className="border-t border-[#E2E8E4] divide-y divide-[#E2E8E4]">
            {recentHistoryRows.length === 0 ? (
              <div className="px-4 py-4 text-[12px] text-[#66736D]">
                No candidate audit entries recorded yet.
              </div>
            ) : (
              recentHistoryRows.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-[12px]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[#202B26]">{entry.summary}</span>{' '}
                    <span className="rounded border border-[#E2E8E4] bg-[#F5F7F6] px-1.5 py-0.5 text-[10px] uppercase text-[#66736D]">
                      {entry.action}
                    </span>
                    <div className="mt-0.5 text-[#66736D]">{entry.reason}</div>
                  </div>
                  <div className="font-data text-[11px] text-[#66736D] whitespace-nowrap">
                    {new Date(entry.time).toLocaleString('en-NG')}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* MODAL: ADD / EDIT CANDIDATE                                       */}
      {/* ================================================================= */}
      {editor && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidate-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-lg border border-[#E2E8E4] bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8E4] pb-3">
              <h2 id="candidate-editor-title" className="text-[16px] font-semibold text-[#202B26]">
                {editor.id ? 'Edit candidate record' : 'Add official candidate'}
              </h2>
              <button
                type="button"
                onClick={() => setEditor(null)}
                aria-label="Close"
                className="rounded p-1 text-[#66736D] hover:text-[#202B26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editorIsLinked && (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-[#B45309]/40 bg-amber-50 px-3 py-2 text-[12px] text-amber-950">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                <span>
                  This candidate is linked to recorded election results. Contest and party are locked; provide an official reason below for any approved update.
                </span>
              </div>
            )}

            <form onSubmit={handleSaveCandidate} className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ce-contest" className="block text-[12px] font-medium text-[#66736D]">
                    Election contest
                  </label>
                  <select
                    id="ce-contest"
                    disabled={editorIsLinked}
                    value={editor.contestId}
                    onChange={(e) => setEditor({ ...editor, contestId: e.target.value })}
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                  >
                    {enabledContests.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ce-party" className="block text-[12px] font-medium text-[#66736D]">
                    Political party
                  </label>
                  <select
                    id="ce-party"
                    disabled={editorIsLinked}
                    value={editor.partyId}
                    onChange={(e) => setEditor({ ...editor, partyId: e.target.value })}
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none disabled:bg-[#F5F7F6]"
                  >
                    {snapshot.parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.abbreviation} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ce-name" className="block text-[12px] font-medium text-[#66736D]">
                  Candidate full name
                </label>
                <input
                  id="ce-name"
                  type="text"
                  required
                  value={editor.fullName}
                  onChange={(e) => setEditor({ ...editor, fullName: e.target.value })}
                  placeholder="Official name as published by INEC"
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              {(editorContest?.category === 'presidential' || editor.runningMateName) && (
                <div>
                  <label htmlFor="ce-rm" className="block text-[12px] font-medium text-[#66736D]">
                    Running mate (Vice-Presidential candidate)
                  </label>
                  <input
                    id="ce-rm"
                    type="text"
                    value={editor.runningMateName}
                    onChange={(e) => setEditor({ ...editor, runningMateName: e.target.value })}
                    placeholder="Official running mate name"
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ce-status" className="block text-[12px] font-medium text-[#66736D]">
                    Candidate status
                  </label>
                  <select
                    id="ce-status"
                    value={editor.candidateStatus}
                    onChange={(e) =>
                      setEditor({ ...editor, candidateStatus: e.target.value as CandidateStatus })
                    }
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  >
                    {CANDIDATE_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ce-code" className="block text-[12px] font-medium text-[#66736D]">
                    Candidate reference code
                  </label>
                  <input
                    id="ce-code"
                    type="text"
                    value={editor.candidateCode}
                    onChange={(e) => setEditor({ ...editor, candidateCode: e.target.value })}
                    placeholder="e.g. INEC-2027-PRES-APC"
                    className="font-data mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="ce-src" className="block text-[12px] font-medium text-[#66736D]">
                    Official source URL (https://)
                  </label>
                  <input
                    id="ce-src"
                    type="url"
                    value={editor.sourceDocument}
                    onChange={(e) => setEditor({ ...editor, sourceDocument: e.target.value })}
                    placeholder="https://www.inecnigeria.org/..."
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="ce-pubdate" className="block text-[12px] font-medium text-[#66736D]">
                    Publication date
                  </label>
                  <input
                    id="ce-pubdate"
                    type="date"
                    value={editor.sourcePublicationDate}
                    onChange={(e) =>
                      setEditor({ ...editor, sourcePublicationDate: e.target.value })
                    }
                    className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ce-remarks" className="block text-[12px] font-medium text-[#66736D]">
                  Official remarks (optional)
                </label>
                <input
                  id="ce-remarks"
                  type="text"
                  value={editor.officialRemarks}
                  onChange={(e) => setEditor({ ...editor, officialRemarks: e.target.value })}
                  placeholder="e.g. COURT ORDER, substitution notice, or INEC remark"
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="ce-reason" className="block text-[12px] font-medium text-[#66736D]">
                  Reason for change (recorded in audit trail)
                </label>
                <input
                  id="ce-reason"
                  type="text"
                  required
                  value={editor.changeReason}
                  onChange={(e) => setEditor({ ...editor, changeReason: e.target.value })}
                  placeholder="e.g. Official INEC court-order resolution or spelling correction"
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="min-h-[38px] rounded-md border border-[#E2E8E4] bg-white px-4 text-[13px] font-medium text-[#202B26]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCandidate}
                  className="min-h-[38px] rounded-md bg-[#123C2D] px-4 text-[13px] font-medium text-white hover:bg-[#0D2C21] disabled:opacity-50"
                >
                  {savingCandidate ? 'Saving...' : 'Save candidate'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: BULK CSV / EXCEL IMPORT WITH PREVIEW                       */}
      {/* ================================================================= */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidate-import-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-[#E2E8E4] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8E4] pb-3">
              <div>
                <h2 id="candidate-import-title" className="text-[16px] font-semibold text-[#202B26]">
                  Import candidates (CSV or Excel)
                </h2>
                <p className="text-[12px] text-[#66736D]">
                  Upload an official INEC spreadsheet, review every addition or change, then publish.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close"
                className="rounded p-1 text-[#66736D] hover:text-[#202B26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="imp-source" className="block text-[12px] font-medium text-[#66736D]">
                  Default official source URL (https://)
                </label>
                <input
                  id="imp-source"
                  type="url"
                  value={importSourceUrl}
                  onChange={(e) => setImportSourceUrl(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="imp-date" className="block text-[12px] font-medium text-[#66736D]">
                  Publication date
                </label>
                <input
                  id="imp-date"
                  type="date"
                  value={importPubDate}
                  onChange={(e) => setImportPubDate(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="imp-reason" className="block text-[12px] font-medium text-[#66736D]">
                  Reason for update (audit record)
                </label>
                <input
                  id="imp-reason"
                  type="text"
                  value={importReason}
                  onChange={(e) => setImportReason(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] px-3 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#E2E8E4] bg-[#F5F7F6] p-4">
              <div className="text-[13px] text-[#202B26]">
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => void handleImportFileSelected(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
                <div className="font-medium">
                  {importFileName ? `Selected: ${importFileName}` : 'Choose a .csv, .xlsx, or .xls file (max 5 MB)'}
                </div>
                <div className="text-[11px] text-[#66736D]">
                  Columns: candidate_code, contest_code, party_abbreviation, party_name, full_name, running_mate_name, candidate_status
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3 text-[12px] font-medium text-[#202B26] hover:border-[#123C2D]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Template CSV</span>
                </button>
                <button
                  type="button"
                  disabled={parsingImport}
                  onClick={() => importFileRef.current?.click()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-[#123C2D] px-3.5 text-[12px] font-medium text-white hover:bg-[#0D2C21]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{parsingImport ? 'Reading...' : 'Select file'}</span>
                </button>
              </div>
            </div>

            {importPreview && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-md border border-[#247A52]/30 bg-emerald-50 p-2.5">
                    <div className="text-[11px] text-[#66736D]">New</div>
                    <div className="font-data text-[18px] font-semibold text-[#123C2D]">
                      {importPreview.createCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-sky-200 bg-sky-50 p-2.5">
                    <div className="text-[11px] text-[#66736D]">Updates</div>
                    <div className="font-data text-[18px] font-semibold text-sky-900">
                      {importPreview.updateCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-[#E2E8E4] bg-[#F5F7F6] p-2.5">
                    <div className="text-[11px] text-[#66736D]">Unchanged</div>
                    <div className="font-data text-[18px] font-semibold text-[#202B26]">
                      {importPreview.unchangedCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-[#B45309]/35 bg-amber-50 p-2.5">
                    <div className="text-[11px] text-[#66736D]">Protected</div>
                    <div className="font-data text-[18px] font-semibold text-amber-900">
                      {importPreview.blockedCount}
                    </div>
                  </div>
                  <div className="rounded-md border border-[#DC2626]/30 bg-red-50 p-2.5">
                    <div className="text-[11px] text-[#66736D]">Errors</div>
                    <div className="font-data text-[18px] font-semibold text-[#DC2626]">
                      {importPreview.errorCount}
                    </div>
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-md border border-[#E2E8E4]">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="sticky top-0 bg-[#F5F7F6] text-[11px] uppercase text-[#66736D]">
                      <tr className="border-b border-[#E2E8E4]">
                        <th className="px-2.5 py-2">Row</th>
                        <th className="px-2.5 py-2">Action</th>
                        <th className="px-2.5 py-2">Contest</th>
                        <th className="px-2.5 py-2">Party</th>
                        <th className="px-2.5 py-2">Candidate</th>
                        <th className="px-2.5 py-2">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E4]">
                      {importPreview.items.map((item) => (
                        <tr key={item.rowNumber}>
                          <td className="font-data px-2.5 py-2 text-[#66736D]">{item.rowNumber}</td>
                          <td className="px-2.5 py-2">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                item.action === 'create'
                                  ? 'bg-emerald-100 text-[#123C2D]'
                                  : item.action === 'update'
                                    ? 'bg-sky-100 text-sky-900'
                                    : item.action === 'blocked_has_results'
                                      ? 'bg-amber-100 text-amber-900'
                                      : item.action === 'error'
                                        ? 'bg-red-100 text-[#DC2626]'
                                        : 'bg-[#F5F7F6] text-[#66736D]'
                              }`}
                            >
                              {item.action === 'blocked_has_results' ? 'Protected' : item.action}
                            </span>
                          </td>
                          <td className="px-2.5 py-2 text-[#202B26]">
                            {item.matchedContestTitle ?? (item.row.contestCode || item.row.contestTitle || '—')}
                          </td>
                          <td className="px-2.5 py-2 font-semibold text-[#123C2D]">
                            {item.matchedPartyAbbr ?? '—'}
                          </td>
                          <td className="px-2.5 py-2">
                            <div className="font-medium text-[#202B26]">{item.row.fullName || '—'}</div>
                            {item.row.runningMateName && (
                              <div className="text-[11px] text-[#66736D]">
                                RM: {item.row.runningMateName}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-[11px] text-[#66736D]">{item.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowImportModal(false)}
                    className="min-h-[38px] rounded-md border border-[#E2E8E4] bg-white px-4 text-[13px] font-medium text-[#202B26]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      publishingImport ||
                      importPreview.createCount + importPreview.updateCount === 0
                    }
                    onClick={() => void handlePublishImport()}
                    className="min-h-[38px] rounded-md bg-[#123C2D] px-4 text-[13px] font-medium text-white hover:bg-[#0D2C21] disabled:opacity-50"
                  >
                    {publishingImport
                      ? 'Publishing...'
                      : `Publish approved changes (${importPreview.createCount + importPreview.updateCount})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: OFFICIAL PARTY LOGOS                                       */}
      {/* ================================================================= */}
      {showLogosModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-logos-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E2E8E4] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8E4] pb-3">
              <div>
                <h2 id="party-logos-title" className="text-[16px] font-semibold text-[#202B26]">
                  Official political party logos
                </h2>
                <p className="text-[12px] text-[#66736D]">
                  Upload verified PNG, JPEG, or WebP emblems (max 2 MB) or link an official HTTPS logo URL. Parties without an uploaded logo display their abbreviation badge.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLogosModal(false)}
                aria-label="Close"
                className="rounded p-1 text-[#66736D] hover:text-[#202B26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-[#E2E8E4] rounded-md border border-[#E2E8E4]">
              {snapshot.parties.map((party) => {
                const busy = logoBusyPartyId === party.id;
                const urlVal = logoUrlDrafts[party.id] ?? party.logo_url ?? '';
                return (
                  <div
                    key={party.id}
                    className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <PartyLogo
                        abbreviation={party.abbreviation}
                        name={party.name}
                        logoUrl={party.logo_url}
                        colorHex={party.color_hex}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#123C2D]">
                          {party.abbreviation}
                        </div>
                        <div className="truncate text-[12px] text-[#66736D]">{party.name}</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-md border border-[#123C2D] bg-white px-2.5 text-[12px] font-medium text-[#123C2D] hover:bg-[#F5F7F6]">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{busy ? 'Uploading...' : 'Upload file'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={busy}
                          onChange={(e) =>
                            void handleUploadPartyLogo(
                              party.id,
                              party.abbreviation,
                              e.target.files?.[0] ?? null
                            )
                          }
                          className="hidden"
                        />
                      </label>

                      <input
                        type="text"
                        value={urlVal}
                        onChange={(e) =>
                          setLogoUrlDrafts((prev) => ({ ...prev, [party.id]: e.target.value }))
                        }
                        placeholder="/party-logos/... or https://..."
                        className="min-h-[32px] w-44 rounded-md border border-[#E2E8E4] px-2 text-[12px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
                      />

                      <button
                        type="button"
                        disabled={busy || urlVal === (party.logo_url ?? '')}
                        onClick={() => void handleSaveLogoUrl(party.id, party.abbreviation, urlVal)}
                        className="min-h-[32px] rounded-md bg-[#123C2D] px-2.5 text-[12px] font-medium text-white hover:bg-[#0D2C21] disabled:opacity-40"
                      >
                        Save
                      </button>

                      {party.logo_url && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveLogoUrl(party.id, party.abbreviation, '')}
                          aria-label={`Remove ${party.abbreviation} logo`}
                          className="inline-flex min-h-[32px] items-center rounded-md border border-[#E2E8E4] px-2 text-[#66736D] hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
