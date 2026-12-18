import { getSupabaseClient } from './supabase';
import { getOfficialPartyLogoPath } from './partyLogos';
import {
  cachePublicSnapshot,
  listQueuedSubmissions,
  updateQueuedSubmission,
} from './offlineDb';
import type {
  AppEnvironment,
  ApplicationSettings,
  AreaCouncil,
  AuditLogEntry,
  BackupOfficerActivation,
  Candidate,
  CandidateAuditEntry,
  CandidateStatus,
  Constituency,
  ContestGeographicalAssignment,
  CorrectionRequest,
  CurrentAcceptedResult,
  DashboardSnapshot,
  Election,
  ElectoralContest,
  IncidentReport,
  NotificationItem,
  OfficerAssignment,
  OfficialDeclaration,
  PermissionDefinition,
  PoliticalParty,
  PublicActivityEvent,
  RegisteredVoterStatistic,
  ResultConflict,
  ResultRevision,
  ResultSubmission,
  SubmissionPartyVoteRow,
  SubmissionPayload,
  UserPermissionOverride,
  UserProfile,
  UserRoleCode,
} from '../types/election';

const DEFAULT_SETTINGS: ApplicationSettings = {
  id: 1,
  inactivity_timeout_minutes: 30,
  tv_rotation_interval_seconds: 15,
  incident_categories: [
    'Accreditation issues',
    'Election delays',
    'Voting disruptions',
    'Equipment failures',
    'Cancellations',
    'Result collation issues',
    'Other incidents',
  ],
  public_disclaimer:
    'FCT Election Command Centre (FCT-ECC) is an independently operated election monitoring platform. It is NOT an official platform of the Independent National Electoral Commission (INEC).',
  schema_version: '1.0.0',
  updated_at: new Date().toISOString(),
};

export async function fetchDashboardSnapshot(environment: AppEnvironment): Promise<DashboardSnapshot> {
  const supabase = getSupabaseClient();

  const [
    councilsRes,
    electionsRes,
    constituenciesRes,
    contestsRes,
    geoRes,
    partiesRes,
    candidatesRes,
    regVotersRes,
    resultsRes,
    declarationsRes,
    incidentsRes,
    settingsRes,
  ] = await Promise.all([
    supabase.from('area_councils').select('*').order('display_order', { ascending: true }),
    supabase.from('elections').select('*').eq('environment', environment).eq('election_year', 2027).maybeSingle(),
    supabase.from('constituencies').select('*').eq('environment', environment).order('name'),
    supabase.from('electoral_contests').select('*').eq('environment', environment).order('display_order'),
    supabase.from('contest_geographical_assignments').select('*').eq('environment', environment),
    supabase.from('political_parties').select('*').eq('environment', environment).order('ballot_order'),
    supabase.from('candidates').select('*').eq('environment', environment),
    supabase.from('registered_voter_statistics').select('*').eq('environment', environment),
    supabase.from('current_accepted_results').select('*').eq('environment', environment),
    supabase.from('official_declarations').select('*').eq('environment', environment).eq('is_active', true),
    environment === 'production'
      ? supabase.from('public_published_incidents_view').select('*').order('reported_at', { ascending: false }).limit(50)
      : supabase.from('incident_reports').select('*').eq('environment', 'demo').order('reported_at', { ascending: false }).limit(50),
    supabase.from('application_settings').select('*').eq('id', 1).maybeSingle(),
  ]);

  if (councilsRes.error) throw new Error(`Failed to load area councils: ${councilsRes.error.message}`);
  if (contestsRes.error) throw new Error(`Failed to load electoral contests: ${contestsRes.error.message}`);

  let activityFeed: PublicActivityEvent[] = [];
  if (environment === 'production') {
    const feedRes = await supabase
      .from('public_activity_feed_view')
      .select('*')
      .order('event_time', { ascending: false })
      .limit(40);
    if (!feedRes.error && feedRes.data) {
      activityFeed = feedRes.data as PublicActivityEvent[];
    }
  } else {
    // Build isolated demo activity feed from demo results & demo incidents
    const demoCouncils = new Map((councilsRes.data ?? []).map((c: AreaCouncil) => [c.id, c.name]));
    const demoContests = new Map((contestsRes.data ?? []).map((c: ElectoralContest) => [c.id, c.title]));
    const resEvents: PublicActivityEvent[] = ((resultsRes.data ?? []) as CurrentAcceptedResult[]).map((r) => ({
      id: r.id,
      event_type: r.current_version > 1 ? 'result_updated' : 'result_published',
      area_council_name: demoCouncils.get(r.area_council_id) ?? 'Unknown Council',
      contest_title: demoContests.get(r.contest_id) ?? null,
      description: `[DEMO] Accepted v${r.current_version} results (${r.valid_votes.toLocaleString()} valid votes, ${r.reporting_status}).`,
      event_time: r.updated_at,
    }));
    const incEvents: PublicActivityEvent[] = ((incidentsRes.data ?? []) as IncidentReport[]).map((i) => ({
      id: i.id,
      event_type: 'incident_published',
      area_council_name: demoCouncils.get(i.area_council_id) ?? 'Unknown Council',
      contest_title: i.contest_id ? demoContests.get(i.contest_id) ?? null : null,
      description: `[DEMO ${i.confirmation_status.toUpperCase()}] ${i.category}: ${i.sanitised_public_description}`,
      event_time: i.reported_at,
    }));
    activityFeed = [...resEvents, ...incEvents].sort((a, b) => b.event_time.localeCompare(a.event_time)).slice(0, 40);
  }

  const normalizedIncidents: IncidentReport[] = ((incidentsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      id: String(row.id),
      environment,
      area_council_id: String(row.area_council_id),
      contest_id: row.contest_id ? String(row.contest_id) : null,
      category: String(row.category),
      description: String(row.description ?? ''),
      sanitised_public_description: String(row.sanitised_public_description ?? row.description ?? ''),
      confirmation_status: (row.confirmation_status as IncidentReport['confirmation_status']) ?? 'reported',
      is_published: row.is_published !== false,
      reported_by: String(row.reported_by ?? ''),
      confirmed_by: row.confirmed_by ? String(row.confirmed_by) : null,
      reported_at: String(row.reported_at),
    })
  );

  const snapshot: DashboardSnapshot = {
    environment,
    election: (electionsRes.data as Election | null) ?? null,
    areaCouncils: (councilsRes.data ?? []) as AreaCouncil[],
    constituencies: (constituenciesRes.data ?? []) as Constituency[],
    contests: (contestsRes.data ?? []) as ElectoralContest[],
    contestGeoAssignments: (geoRes.data ?? []) as ContestGeographicalAssignment[],
    parties: (partiesRes.data ?? []) as PoliticalParty[],
    candidates: (candidatesRes.data ?? []) as Candidate[],
    registeredVoters: (regVotersRes.data ?? []) as RegisteredVoterStatistic[],
    currentResults: (resultsRes.data ?? []) as CurrentAcceptedResult[],
    declarations: (declarationsRes.data ?? []) as OfficialDeclaration[],
    incidents: normalizedIncidents,
    activityFeed,
    settings: (settingsRes.data as ApplicationSettings | null) ?? DEFAULT_SETTINGS,
    fetchedAt: new Date().toISOString(),
  };

  if (environment === 'production') {
    await cachePublicSnapshot(snapshot);
  }

  return snapshot;
}

export async function uploadResultEvidence(params: {
  environment: AppEnvironment;
  contestId: string;
  areaCouncilId: string;
  file: File;
}): Promise<{ path: string | null; warning: string | null }> {
  try {
    const supabase = getSupabaseClient();
    const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const objectPath = `${params.environment}/${params.contestId}/${params.areaCouncilId}/${Date.now()}_${safeName}`;
    const { error } = await supabase.storage.from('result-evidence').upload(objectPath, params.file, {
      upsert: false,
      contentType: params.file.type || 'application/octet-stream',
    });
    if (error) {
      return {
        path: null,
        warning: `Evidence file could not be uploaded to storage (${error.message}). Result figures were still submitted.`,
      };
    }
    return { path: objectPath, warning: null };
  } catch (err) {
    return {
      path: null,
      warning: `Evidence upload skipped (${err instanceof Error ? err.message : 'storage unavailable'}). Result figures were still submitted.`,
    };
  }
}

export async function submitElectionResultRpc(payload: SubmissionPayload): Promise<{
  submission_id: string;
  status: string;
  duplicate: boolean;
  submission_version: number;
  discrepancy_messages: string[];
}> {
  const supabase = getSupabaseClient();
  const baseArgs = {
    p_environment: payload.environment,
    p_client_submission_id: payload.clientSubmissionId,
    p_contest_id: payload.contestId,
    p_area_council_id: payload.areaCouncilId,
    p_base_version: payload.baseVersion,
    p_reporting_status: payload.reportingStatus,
    p_registered_voters: payload.registeredVoters,
    p_accredited_voters: payload.accreditedVoters,
    p_manual_valid_votes: payload.manualValidVotes,
    p_rejected_ballots: payload.rejectedBallots,
    p_total_votes_cast: payload.totalVotesCast,
    p_party_votes: payload.partyVotes,
    p_correction_reason: payload.correctionReason ?? null,
    p_ward_name: payload.wardName?.trim() || null,
    p_polling_unit: payload.pollingUnit?.trim() || null,
    p_evidence_path: payload.evidencePath ?? null,
  };

  let { data, error } = await supabase.rpc('submit_election_result', baseArgs);

  // Backwards compatibility if Migration 005 has not been applied yet on a live DB
  if (error && /p_ward_name|p_polling_unit|p_evidence_path|function.*submit_election_result/i.test(error.message)) {
    const legacyRes = await supabase.rpc('submit_election_result', {
      p_environment: payload.environment,
      p_client_submission_id: payload.clientSubmissionId,
      p_contest_id: payload.contestId,
      p_area_council_id: payload.areaCouncilId,
      p_base_version: payload.baseVersion,
      p_reporting_status: payload.reportingStatus,
      p_registered_voters: payload.registeredVoters,
      p_accredited_voters: payload.accreditedVoters,
      p_manual_valid_votes: payload.manualValidVotes,
      p_rejected_ballots: payload.rejectedBallots,
      p_total_votes_cast: payload.totalVotesCast,
      p_party_votes: payload.partyVotes,
      p_correction_reason: payload.correctionReason ?? null,
    });
    data = legacyRes.data;
    error = legacyRes.error;
  }

  if (error) {
    throw new Error(error.message);
  }
  return data as {
    submission_id: string;
    status: string;
    duplicate: boolean;
    submission_version: number;
    discrepancy_messages: string[];
  };
}

export async function reviewPendingSubmissionRpc(
  submissionId: string,
  decision: 'approve' | 'return_for_correction' | 'reject',
  reviewNote?: string
) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('review_pending_submission', {
    p_submission_id: submissionId,
    p_decision: decision,
    p_review_note: reviewNote ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { submission_id: string; status: string; version?: number };
}

export async function dismissFlaggedSubmissionRpc(submissionId: string, reason: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('dismiss_flagged_submission', {
    p_submission_id: submissionId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return data as { submission_id: string; status: string };
}

export async function seedDemoPracticeResultsRpc() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('seed_demo_practice_results');
  if (error) throw new Error(error.message);
  return data as { ok: boolean; seeded_results: number };
}

/**
 * Revalidates auth session & staff activation, then synchronises queued offline submissions.
 */
export async function syncOfflineSubmissionQueue(): Promise<{
  syncedCount: number;
  conflictCount: number;
  failedCount: number;
}> {
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    throw new Error('Authentication required to synchronise offline submissions.');
  }

  const { data: profile, error: profErr } = await supabase
    .from('user_profiles')
    .select('is_active, approval_status')
    .eq('id', sessionData.session.user.id)
    .single();

  if (profErr || !profile || !profile.is_active || profile.approval_status !== 'approved') {
    throw new Error('Your staff account is inactive. Offline sync blocked.');
  }

  const queued = await listQueuedSubmissions();
  const pending = queued.filter((q) => q.syncState === 'pending' || q.syncState === 'failed');

  let syncedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;

  for (const item of pending) {
    try {
      const res = await submitElectionResultRpc(item.payload);
      if (res.status === 'conflict_pending') {
        conflictCount += 1;
        await updateQueuedSubmission({
          ...item,
          syncState: 'conflict_detected',
          serverMessage: 'Conflict detected against newer server version. Queued for administrator resolution.',
          syncedAt: new Date().toISOString(),
        });
      } else {
        syncedCount += 1;
        await updateQueuedSubmission({
          ...item,
          syncState: 'synchronised',
          serverMessage: res.duplicate
            ? 'Already processed on server (duplicate prevented).'
            : `Processed by server with status: ${res.status} (v${res.submission_version}).`,
          syncedAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      failedCount += 1;
      await updateQueuedSubmission({
        ...item,
        syncState: 'failed',
        serverMessage: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  return { syncedCount, conflictCount, failedCount };
}

export async function submitIncidentReportRpc(params: {
  environment: AppEnvironment;
  areaCouncilId: string;
  category: string;
  description: string;
  contestId?: string | null;
}): Promise<{ incident_id: string; confirmation_status: string }> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('submit_incident_report', {
    p_environment: params.environment,
    p_area_council_id: params.areaCouncilId,
    p_category: params.category,
    p_description: params.description,
    p_contest_id: params.contestId ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { incident_id: string; confirmation_status: string };
}

export async function verifyCurrentResultRpc(currentResultId: string, note?: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('verify_current_result', {
    p_current_result_id: currentResultId,
    p_note: note ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function reviewCorrectionRequestRpc(correctionId: string, approve: boolean, reviewNote?: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('review_correction_request', {
    p_correction_id: correctionId,
    p_approve: approve,
    p_review_note: reviewNote ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function resolveResultConflictRpc(
  conflictId: string,
  resolution: 'accept_incoming' | 'retain_existing',
  note: string
) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('resolve_result_conflict', {
    p_conflict_id: conflictId,
    p_resolution: resolution,
    p_resolution_note: note,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function recordOfficialDeclarationRpc(params: {
  environment: AppEnvironment;
  contestId: string;
  declaredWinnerCandidateId: string | null;
  declaredFigures: Record<string, unknown>;
  declarationTime: string;
  sourceReference: string;
  areaCouncilId?: string | null;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('record_official_declaration', {
    p_environment: params.environment,
    p_contest_id: params.contestId,
    p_declared_winner_candidate_id: params.declaredWinnerCandidateId,
    p_declared_figures: params.declaredFigures,
    p_declaration_time: params.declarationTime,
    p_source_reference: params.sourceReference,
    p_area_council_id: params.areaCouncilId ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function reopenOfficialDeclarationRpc(declarationId: string, reason: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('reopen_official_declaration', {
    p_declaration_id: declarationId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function activateBackupOfficerRpc(params: {
  environment: AppEnvironment;
  backupOfficerId: string;
  areaCouncilId: string;
  reason: string;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('activate_backup_officer', {
    p_environment: params.environment,
    p_backup_officer_id: params.backupOfficerId,
    p_area_council_id: params.areaCouncilId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function manageStaffAccountRpc(params: {
  targetUserId: string;
  roleCode: UserRoleCode;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  isActive: boolean;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('manage_staff_account', {
    p_target_user_id: params.targetUserId,
    p_role_code: params.roleCode,
    p_approval_status: params.approvalStatus,
    p_is_active: params.isActive,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function setUserPermissionOverrideRpc(params: {
  targetUserId: string;
  permissionKey: string;
  isGranted: boolean;
  reason?: string;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('set_user_permission_override', {
    p_target_user_id: params.targetUserId,
    p_permission_key: params.permissionKey,
    p_is_granted: params.isGranted,
    p_reason: params.reason ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function exportApplicationBackupRpc(): Promise<Record<string, unknown>> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('export_application_backup');
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>;
}

export async function resetDemoEnvironmentRpc() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('reset_demo_environment');
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteDemoSubmissionRpc(submissionId: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('delete_demo_submission', {
    p_submission_id: submissionId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchBootstrapStatus(): Promise<{
  serviceRoleReady: boolean;
  needsInitialAdmin: boolean;
}> {
  const res = await fetch('/api/admin/bootstrap-status', {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    return { serviceRoleReady: false, needsInitialAdmin: false };
  }
  return (await res.json()) as { serviceRoleReady: boolean; needsInitialAdmin: boolean };
}

export async function bootstrapInitialSuperAdminApi(params: {
  fullName: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; userId: string; email: string }> {
  const res = await fetch('/api/admin/bootstrap-super-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean; userId?: string; email?: string };
  if (!res.ok) {
    throw new Error(body.error || 'Could not complete initial Super Administrator setup.');
  }
  return { ok: true, userId: body.userId ?? '', email: body.email ?? params.email };
}

export async function createStaffAccountApi(params: {
  fullName: string;
  email: string;
  password: string;
  roleCode: 'data_entry_officer' | 'admin' | 'super_admin';
  areaCouncilId?: string | null;
  environment?: AppEnvironment;
}): Promise<{ ok: boolean; userId: string; email: string; roleCode: UserRoleCode }> {
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Your sign-in session expired. Please sign in again.');
  }

  const res = await fetch('/api/admin/staff/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    userId?: string;
    email?: string;
    roleCode?: UserRoleCode;
  };
  if (!res.ok) {
    throw new Error(body.error || 'Could not create staff account.');
  }
  return {
    ok: true,
    userId: body.userId ?? '',
    email: body.email ?? params.email,
    roleCode: body.roleCode ?? params.roleCode,
  };
}

export async function resetStaffPasswordApi(params: {
  targetUserId: string;
  newPassword: string;
}): Promise<{ ok: boolean }> {
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('Your sign-in session expired. Please sign in again.');
  }

  const res = await fetch('/api/admin/staff/reset-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean };
  if (!res.ok) {
    throw new Error(body.error || 'Could not reset staff password.');
  }
  return { ok: true };
}

export interface AdminWorkspaceData {
  staffProfiles: UserProfile[];
  permissionDefs: PermissionDefinition[];
  permissionOverrides: UserPermissionOverride[];
  officerAssignments: OfficerAssignment[];
  backupActivations: BackupOfficerActivation[];
  submissions: ResultSubmission[];
  submissionPartyVotes: SubmissionPartyVoteRow[];
  revisions: ResultRevision[];
  conflicts: ResultConflict[];
  corrections: CorrectionRequest[];
  allDeclarations: OfficialDeclaration[];
  auditLogs: AuditLogEntry[];
  candidateHistory: CandidateAuditEntry[];
  notifications: NotificationItem[];
}

export async function fetchAdminWorkspaceData(
  environment: AppEnvironment,
  userId: string,
  role: UserRoleCode
): Promise<AdminWorkspaceData> {
  const supabase = getSupabaseClient();
  const isAdmin = role === 'super_admin' || role === 'admin';

  const [
    profilesRes,
    permDefsRes,
    permOverridesRes,
    assignmentsRes,
    backupsRes,
    submissionsRes,
    revisionsRes,
    conflictsRes,
    correctionsRes,
    declarationsRes,
    auditRes,
    candHistoryRes,
    notifRes,
  ] = await Promise.all([
    isAdmin ? supabase.from('user_profiles').select('*').order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.from('permission_definitions').select('*').order('category'),
    supabase.from('user_permission_overrides').select('*'),
    supabase.from('officer_assignments').select('*').eq('environment', environment),
    supabase.from('backup_officer_activations').select('*').eq('environment', environment).order('activated_at', { ascending: false }),
    supabase.from('result_submissions').select('*').eq('environment', environment).order('created_at', { ascending: false }).limit(200),
    isAdmin ? supabase.from('result_revisions').select('*').eq('environment', environment).order('recorded_at', { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from('result_conflicts').select('*').eq('environment', environment).order('created_at', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    supabase.from('correction_requests').select('*').eq('environment', environment).order('created_at', { ascending: false }).limit(100),
    isAdmin ? supabase.from('official_declarations').select('*').eq('environment', environment).order('declaration_time', { ascending: false }) : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from('audit_logs').select('*').eq('environment', environment).order('created_at', { ascending: false }).limit(250) : Promise.resolve({ data: [] }),
    isAdmin
      ? supabase
          .from('candidate_audit_history')
          .select('*')
          .eq('environment', environment)
          .order('changed_at', { ascending: false })
          .limit(100)
          .then((res) => (res.error ? { data: [] } : res))
      : Promise.resolve({ data: [] }),
    supabase.from('notifications').select('*').eq('recipient_user_id', userId).order('created_at', { ascending: false }).limit(50),
  ]);

  const submissions = ((submissionsRes as { data: ResultSubmission[] | null }).data ?? []) as ResultSubmission[];
  let submissionPartyVotes: SubmissionPartyVoteRow[] = [];
  if (submissions.length > 0) {
    const subIds = submissions.slice(0, 120).map((s) => s.id);
    const votesRes = await supabase
      .from('submission_party_votes')
      .select('id, submission_id, candidate_id, party_id, votes')
      .in('submission_id', subIds);
    if (!votesRes.error && votesRes.data) {
      submissionPartyVotes = votesRes.data as SubmissionPartyVoteRow[];
    }
  }

  return {
    staffProfiles: ((profilesRes as { data: UserProfile[] | null }).data ?? []) as UserProfile[],
    permissionDefs: ((permDefsRes as { data: PermissionDefinition[] | null }).data ?? []) as PermissionDefinition[],
    permissionOverrides: ((permOverridesRes as { data: UserPermissionOverride[] | null }).data ?? []) as UserPermissionOverride[],
    officerAssignments: ((assignmentsRes as { data: OfficerAssignment[] | null }).data ?? []) as OfficerAssignment[],
    backupActivations: ((backupsRes as { data: BackupOfficerActivation[] | null }).data ?? []) as BackupOfficerActivation[],
    submissions,
    submissionPartyVotes,
    revisions: ((revisionsRes as { data: ResultRevision[] | null }).data ?? []) as ResultRevision[],
    conflicts: ((conflictsRes as { data: ResultConflict[] | null }).data ?? []) as ResultConflict[],
    corrections: ((correctionsRes as { data: CorrectionRequest[] | null }).data ?? []) as CorrectionRequest[],
    allDeclarations: ((declarationsRes as { data: OfficialDeclaration[] | null }).data ?? []) as OfficialDeclaration[],
    auditLogs: ((auditRes as { data: AuditLogEntry[] | null }).data ?? []) as AuditLogEntry[],
    candidateHistory: ((candHistoryRes as { data: CandidateAuditEntry[] | null }).data ?? []) as CandidateAuditEntry[],
    notifications: ((notifRes as { data: NotificationItem[] | null }).data ?? []) as NotificationItem[],
  };
}

export async function saveCandidateRecord(params: {
  id?: string;
  environment: AppEnvironment;
  contestId: string;
  partyId: string;
  candidateCode?: string | null;
  fullName: string;
  runningMateName: string | null;
  candidateStatus: CandidateStatus;
  isEligible: boolean;
  isActive: boolean;
  sourceDocument?: string | null;
  sourcePublicationDate?: string | null;
  officialRemarks?: string | null;
  changeReason: string;
  actorUserId?: string | null;
}): Promise<void> {
  const supabase = getSupabaseClient();
  const extendedPayload = {
    environment: params.environment,
    contest_id: params.contestId,
    party_id: params.partyId,
    candidate_code: params.candidateCode?.trim() || null,
    full_name: params.fullName.trim(),
    running_mate_name: params.runningMateName?.trim() || null,
    candidate_status: params.candidateStatus,
    is_eligible: params.isEligible,
    is_active: params.isActive,
    source_document: params.sourceDocument?.trim() || null,
    source_publication_date: params.sourcePublicationDate || null,
    official_remarks: params.officialRemarks?.trim() || null,
    last_change_reason: params.changeReason.trim(),
    updated_by: params.actorUserId ?? null,
    updated_at: new Date().toISOString(),
  };

  const legacyPayload = {
    environment: params.environment,
    contest_id: params.contestId,
    party_id: params.partyId,
    full_name: params.fullName.trim(),
    running_mate_name: params.runningMateName?.trim() || null,
    is_eligible: params.isEligible,
    is_active: params.isActive,
    updated_at: new Date().toISOString(),
  };

  const runWrite = async (payload: Record<string, unknown>) => {
    if (params.id) {
      return supabase.from('candidates').update(payload).eq('id', params.id);
    }
    return supabase.from('candidates').insert(payload);
  };

  let { error } = await runWrite(extendedPayload);
  // Graceful fallback if Migration 007 columns have not yet been applied to a live DB
  if (error && /candidate_code|candidate_status|source_document|official_remarks|last_change_reason|updated_by/i.test(error.message)) {
    const fallback = await runWrite(legacyPayload);
    error = fallback.error;
  }

  if (error) {
    throw new Error(error.message);
  }
}

export async function uploadPartyLogoFile(params: {
  environment: AppEnvironment;
  partyId: string;
  partyAbbreviation: string;
  file: File;
}): Promise<string> {
  const supabase = getSupabaseClient();
  const ext = params.file.type === 'image/png' ? 'png' : params.file.type === 'image/webp' ? 'webp' : 'jpg';
  const safeAbbr = params.partyAbbreviation.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || 'party';
  const objectPath = `${params.environment}/${safeAbbr}_${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from('party-logos')
    .upload(objectPath, params.file, {
      upsert: true,
      contentType: params.file.type,
      cacheControl: '3600',
    });

  if (uploadError) {
    throw new Error(
      `Logo storage upload failed (${uploadError.message}). Ensure Migration 007 has created the "party-logos" bucket, or provide an official HTTPS logo URL.`
    );
  }

  const { data: pubData } = supabase.storage.from('party-logos').getPublicUrl(objectPath);
  const publicUrl = pubData.publicUrl;

  const { error: dbError } = await supabase
    .from('political_parties')
    .update({ logo_url: publicUrl, updated_at: new Date().toISOString() })
    .eq('id', params.partyId);

  if (dbError) {
    throw new Error(dbError.message);
  }

  return publicUrl;
}

export async function updatePartyLogoUrl(params: {
  partyId: string;
  logoUrl: string | null;
}): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('political_parties')
    .update({ logo_url: params.logoUrl, updated_at: new Date().toISOString() })
    .eq('id', params.partyId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function createPoliticalPartyRecord(params: {
  environment: AppEnvironment;
  abbreviation: string;
  name: string;
  ballotOrder: number;
}): Promise<PoliticalParty> {
  const supabase = getSupabaseClient();
  const abbr = params.abbreviation.trim().toUpperCase();
  const { data, error } = await supabase
    .from('political_parties')
    .insert({
      environment: params.environment,
      abbreviation: abbr,
      name: params.name.trim(),
      logo_url: getOfficialPartyLogoPath(abbr),
      color_hex: '#334155',
      ballot_order: params.ballotOrder,
      is_active: true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || `Could not create political party ${params.abbreviation}.`);
  }
  return data as PoliticalParty;
}
