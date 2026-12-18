export type AppEnvironment = 'production' | 'demo';

export type UserRoleCode = 'super_admin' | 'admin' | 'data_entry_officer' | 'public_viewer';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type ContestCategory =
  | 'presidential'
  | 'senatorial'
  | 'house_of_reps'
  | 'area_council_chairmanship'
  | 'area_council_councillorship';

export type ReportingStatus =
  | 'not_started'
  | 'partial'
  | 'complete'
  | 'disputed'
  | 'officially_declared';

export type SubmissionStatus =
  | 'draft'
  | 'pending_approval'
  | 'returned_for_correction'
  | 'accepted'
  | 'flagged_inconsistent'
  | 'pending_correction_approval'
  | 'conflict_pending'
  | 'rejected'
  | 'superseded';

export type ElectionOperationalMode = 'pre_election' | 'live' | 'final';

export type ConnectionSyncStatus =
  | 'online'
  | 'offline'
  | 'pending_sync'
  | 'synchronised'
  | 'conflict_detected';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role_code: UserRoleCode;
  approval_status: ApprovalStatus;
  is_active: boolean;
  requested_role_code: 'admin' | 'data_entry_officer' | null;
  approved_by: string | null;
  approved_at: string | null;
  deactivated_at: string | null;
  last_active_at: string | null;
  created_at: string;
}

export interface PermissionDefinition {
  key: string;
  category: string;
  label: string;
  description: string;
  min_role_code: UserRoleCode;
  super_admin_only: boolean;
}

export interface UserPermissionOverride {
  id: string;
  user_id: string;
  permission_key: string;
  is_granted: boolean;
  reason: string | null;
  granted_by: string;
  updated_at: string;
}

export interface AreaCouncil {
  id: string;
  code: string;
  name: string;
  short_name: string;
  display_order: number;
  is_active: boolean;
}

export interface OfficerAssignment {
  id: string;
  environment: AppEnvironment;
  user_id: string;
  area_council_id: string;
  assignment_type: 'primary' | 'backup';
  is_active: boolean;
  created_at: string;
}

export interface BackupOfficerActivation {
  id: string;
  environment: AppEnvironment;
  backup_officer_id: string;
  area_council_id: string;
  activated_by: string;
  reason: string;
  is_active: boolean;
  activated_at: string;
  deactivated_at: string | null;
}

export interface Election {
  id: string;
  environment: AppEnvironment;
  election_year: 2027;
  title: string;
  election_date: string | null;
  live_start_at: string | null;
  mode_override: 'auto' | ElectionOperationalMode;
  is_enabled: boolean;
}

export interface Constituency {
  id: string;
  environment: AppEnvironment;
  code: string;
  name: string;
  category: ContestCategory;
  area_council_id: string | null;
  ward_name: string | null;
  is_active: boolean;
}

export interface ElectoralContest {
  id: string;
  environment: AppEnvironment;
  election_id: string;
  constituency_id: string;
  category: ContestCategory;
  title: string;
  ward_name: string | null;
  election_date: string | null;
  is_enabled: boolean;
  is_optional: boolean;
  display_order: number;
}

export interface ContestGeographicalAssignment {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string;
}

export interface PoliticalParty {
  id: string;
  environment: AppEnvironment;
  name: string;
  abbreviation: string;
  logo_url: string | null;
  color_hex: string;
  ballot_order: number;
  is_active: boolean;
}

export type CandidateStatus =
  | 'active'
  | 'court_order_pending'
  | 'substituted'
  | 'withdrawn'
  | 'disqualified'
  | 'inactive';

export interface Candidate {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  party_id: string;
  candidate_code?: string | null;
  full_name: string;
  running_mate_name: string | null;
  candidate_status?: CandidateStatus;
  is_eligible: boolean;
  is_active: boolean;
  source_document?: string | null;
  source_publication_date?: string | null;
  official_remarks?: string | null;
  last_change_reason?: string | null;
  updated_at?: string;
}

export interface CandidateAuditEntry {
  id: string;
  environment: AppEnvironment;
  candidate_id: string;
  action: 'created' | 'updated' | 'status_changed' | 'imported';
  previous_record: Record<string, unknown> | null;
  new_record: Record<string, unknown>;
  source_document: string | null;
  change_reason: string | null;
  changed_by: string | null;
  changed_at: string;
}

export interface RegisteredVoterStatistic {
  id: string;
  environment: AppEnvironment;
  election_id: string;
  area_council_id: string;
  registered_voters: number;
  source_note: string | null;
  updated_at: string;
}

export interface PartyVoteEntry {
  candidate_id: string;
  party_id: string;
  candidate_name: string;
  running_mate_name?: string | null;
  party_abbreviation: string;
  party_name: string;
  party_color: string;
  party_logo_url: string | null;
  ballot_order: number;
  votes: number;
}

export interface CurrentAcceptedResult {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string;
  submission_id: string;
  current_version: number;
  reporting_status: ReportingStatus;
  registered_voters: number;
  accredited_voters: number;
  valid_votes: number;
  rejected_ballots: number;
  total_votes_cast: number;
  party_votes: PartyVoteEntry[];
  verified_by: string | null;
  verified_at: string | null;
  verified_version: number | null;
  is_locked: boolean;
  locked_declaration_id: string | null;
  published_at: string;
  updated_at: string;
}

export interface ResultSubmission {
  id: string;
  environment: AppEnvironment;
  client_submission_id: string;
  contest_id: string;
  area_council_id: string;
  submitted_by: string;
  base_version: number;
  submission_version: number;
  status: SubmissionStatus;
  reporting_status: ReportingStatus;
  registered_voters: number;
  accredited_voters: number;
  manual_valid_votes: number;
  calculated_valid_votes: number;
  rejected_ballots: number;
  total_votes_cast: number;
  is_numerically_consistent: boolean;
  discrepancy_messages: string[];
  is_downward_correction: boolean;
  correction_reason: string | null;
  ward_name?: string | null;
  polling_unit?: string | null;
  evidence_path?: string | null;
  review_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  submitted_at: string | null;
  created_at: string;
}

export interface SubmissionPartyVoteRow {
  id: string;
  submission_id: string;
  candidate_id: string;
  party_id: string;
  votes: number;
}

export interface ResultRevision {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string;
  submission_id: string;
  version_number: number;
  reporting_status: ReportingStatus;
  registered_voters: number;
  accredited_voters: number;
  valid_votes: number;
  rejected_ballots: number;
  total_votes_cast: number;
  party_votes: PartyVoteEntry[];
  change_type: string;
  recorded_by: string;
  recorded_at: string;
}

export interface ResultConflict {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string;
  existing_submission_id: string;
  incoming_submission_id: string;
  conflict_reason: string;
  status: 'open' | 'resolved_accept_incoming' | 'resolved_retain_existing';
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
}

export interface CorrectionRequest {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string;
  previous_submission_id: string;
  proposed_submission_id: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export interface OfficialDeclaration {
  id: string;
  environment: AppEnvironment;
  contest_id: string;
  area_council_id: string | null;
  declared_winner_candidate_id: string | null;
  declared_figures: Record<string, unknown>;
  declaration_time: string;
  source_reference: string;
  declared_by: string;
  is_active: boolean;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
}

export interface IncidentReport {
  id: string;
  environment: AppEnvironment;
  area_council_id: string;
  contest_id: string | null;
  category: string;
  description: string;
  sanitised_public_description: string;
  confirmation_status: 'reported' | 'confirmed' | 'dismissed';
  is_published: boolean;
  reported_by: string;
  confirmed_by: string | null;
  reported_at: string;
}

export interface PublicActivityEvent {
  id: string;
  event_type: 'result_published' | 'result_updated' | 'correction_approved' | 'official_declaration' | 'incident_published';
  area_council_name: string;
  contest_title: string | null;
  description: string;
  event_time: string;
}

export interface NotificationItem {
  id: string;
  environment: AppEnvironment;
  recipient_user_id: string;
  title: string;
  message: string;
  event_type: string;
  related_entity_id: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  environment: AppEnvironment;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ApplicationSettings {
  id: number;
  inactivity_timeout_minutes: number;
  tv_rotation_interval_seconds: number;
  incident_categories: string[];
  public_disclaimer: string;
  schema_version: string;
  updated_at: string;
}

export interface DashboardSnapshot {
  environment: AppEnvironment;
  election: Election | null;
  areaCouncils: AreaCouncil[];
  constituencies: Constituency[];
  contests: ElectoralContest[];
  contestGeoAssignments: ContestGeographicalAssignment[];
  parties: PoliticalParty[];
  candidates: Candidate[];
  registeredVoters: RegisteredVoterStatistic[];
  currentResults: CurrentAcceptedResult[];
  declarations: OfficialDeclaration[];
  incidents: IncidentReport[];
  activityFeed: PublicActivityEvent[];
  settings: ApplicationSettings;
  fetchedAt: string;
}

export interface SubmissionPayload {
  environment: AppEnvironment;
  clientSubmissionId: string;
  contestId: string;
  areaCouncilId: string;
  baseVersion: number;
  reportingStatus: Exclude<ReportingStatus, 'officially_declared'>;
  registeredVoters: number;
  accreditedVoters: number;
  manualValidVotes: number;
  rejectedBallots: number;
  totalVotesCast: number;
  partyVotes: Array<{ candidate_id: string; party_id: string; votes: number }>;
  correctionReason?: string;
  wardName?: string;
  pollingUnit?: string;
  evidenceFileName?: string;
  evidencePath?: string;
}
