-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 001: Normalized Database Schema, Constraints, Views & Triggers
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Reference Roles & Permissions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  code TEXT PRIMARY KEY CHECK (code IN ('super_admin', 'admin', 'data_entry_officer', 'public_viewer')),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  hierarchy_level INTEGER NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS public.permission_definitions (
  key TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  min_role_code TEXT NOT NULL REFERENCES public.user_roles(code),
  super_admin_only BOOLEAN NOT NULL DEFAULT FALSE
);

-- ----------------------------------------------------------------------------
-- 2. User Profiles & Individual Permission Overrides
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT,
  role_code TEXT NOT NULL DEFAULT 'public_viewer' REFERENCES public.user_roles(code),
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  requested_role_code TEXT CHECK (requested_role_code IN ('admin', 'data_entry_officer')),
  approved_by UUID REFERENCES public.user_profiles(id),
  approved_at TIMESTAMPTZ,
  deactivated_by UUID REFERENCES public.user_profiles(id),
  deactivated_at TIMESTAMPTZ,
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role_active ON public.user_profiles (role_code, is_active, approval_status);

CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES public.permission_definitions(key) ON DELETE CASCADE,
  is_granted BOOLEAN NOT NULL,
  reason TEXT,
  granted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, permission_key)
);

-- ----------------------------------------------------------------------------
-- 3. Geography: Six FCT Area Councils
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.area_councils (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  short_name TEXT NOT NULL,
  display_order INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Officer Assignments & Backup Activations (Environment-Isolated)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.officer_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  assignment_type TEXT NOT NULL CHECK (assignment_type IN ('primary', 'backup')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, user_id, area_council_id)
);

CREATE INDEX IF NOT EXISTS idx_officer_assignments_lookup
  ON public.officer_assignments (environment, user_id, area_council_id, is_active);

CREATE TABLE IF NOT EXISTS public.backup_officer_activations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  backup_officer_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  activated_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deactivated_by UUID REFERENCES public.user_profiles(id),
  deactivated_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_backup_activations_active
  ON public.backup_officer_activations (environment, backup_officer_id, area_council_id, is_active);

-- ----------------------------------------------------------------------------
-- 5. Elections, Constituencies, Contests & Geographical Assignments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.elections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  election_year INTEGER NOT NULL DEFAULT 2027 CHECK (election_year = 2027),
  title TEXT NOT NULL,
  election_date DATE,
  live_start_at TIMESTAMPTZ,
  mode_override TEXT NOT NULL DEFAULT 'auto' CHECK (mode_override IN ('auto', 'pre_election', 'live', 'final')),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, election_year)
);

CREATE TABLE IF NOT EXISTS public.constituencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'presidential',
      'senatorial',
      'house_of_reps',
      'area_council_chairmanship',
      'area_council_councillorship'
    )
  ),
  area_council_id UUID REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  ward_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, code)
);

CREATE TABLE IF NOT EXISTS public.electoral_contests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  election_id UUID NOT NULL REFERENCES public.elections(id) ON DELETE RESTRICT,
  constituency_id UUID NOT NULL REFERENCES public.constituencies(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (
    category IN (
      'presidential',
      'senatorial',
      'house_of_reps',
      'area_council_chairmanship',
      'area_council_councillorship'
    )
  ),
  title TEXT NOT NULL,
  ward_name TEXT,
  election_date DATE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_optional BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, election_id, constituency_id)
);

CREATE INDEX IF NOT EXISTS idx_contests_env_cat ON public.electoral_contests (environment, category, is_enabled);

CREATE TABLE IF NOT EXISTS public.contest_geographical_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE CASCADE,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (contest_id, area_council_id)
);

CREATE INDEX IF NOT EXISTS idx_contest_geo_lookup ON public.contest_geographical_assignments (contest_id, area_council_id);

-- ----------------------------------------------------------------------------
-- 6. Political Parties & Candidates
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.political_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  name TEXT NOT NULL,
  abbreviation TEXT NOT NULL,
  logo_url TEXT,
  color_hex TEXT NOT NULL DEFAULT '#008753' CHECK (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  ballot_order INTEGER NOT NULL CHECK (ballot_order > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, abbreviation),
  UNIQUE (environment, ballot_order)
);

CREATE TABLE IF NOT EXISTS public.candidates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  party_id UUID NOT NULL REFERENCES public.political_parties(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  running_mate_name TEXT,
  is_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, contest_id, party_id)
);

CREATE INDEX IF NOT EXISTS idx_candidates_contest ON public.candidates (environment, contest_id, is_active, is_eligible);

-- ----------------------------------------------------------------------------
-- 7. Registered Voter Statistics
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.registered_voter_statistics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  election_id UUID NOT NULL REFERENCES public.elections(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  registered_voters INTEGER NOT NULL CHECK (registered_voters >= 0),
  source_note TEXT,
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, election_id, area_council_id)
);

-- ----------------------------------------------------------------------------
-- 8. Result Submissions, Party Votes, Current Accepted Results & Revisions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.result_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  client_submission_id UUID NOT NULL UNIQUE,
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  base_version INTEGER NOT NULL DEFAULT 0 CHECK (base_version >= 0),
  submission_version INTEGER NOT NULL DEFAULT 1 CHECK (submission_version >= 1),
  status TEXT NOT NULL CHECK (
    status IN (
      'draft',
      'accepted',
      'flagged_inconsistent',
      'pending_correction_approval',
      'conflict_pending',
      'rejected',
      'superseded'
    )
  ),
  reporting_status TEXT NOT NULL CHECK (
    reporting_status IN ('not_started', 'partial', 'complete', 'disputed', 'officially_declared')
  ),
  registered_voters INTEGER NOT NULL CHECK (registered_voters >= 0),
  accredited_voters INTEGER NOT NULL CHECK (accredited_voters >= 0),
  manual_valid_votes INTEGER NOT NULL CHECK (manual_valid_votes >= 0),
  calculated_valid_votes INTEGER NOT NULL CHECK (calculated_valid_votes >= 0),
  rejected_ballots INTEGER NOT NULL CHECK (rejected_ballots >= 0),
  total_votes_cast INTEGER NOT NULL CHECK (total_votes_cast >= 0),
  is_numerically_consistent BOOLEAN NOT NULL DEFAULT FALSE,
  discrepancy_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_downward_correction BOOLEAN NOT NULL DEFAULT FALSE,
  correction_reason TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submissions_lookup
  ON public.result_submissions (environment, contest_id, area_council_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_officer
  ON public.result_submissions (submitted_by, created_at DESC);

CREATE TABLE IF NOT EXISTS public.submission_party_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE CASCADE,
  candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE RESTRICT,
  party_id UUID NOT NULL REFERENCES public.political_parties(id) ON DELETE RESTRICT,
  votes INTEGER NOT NULL CHECK (votes >= 0),
  UNIQUE (submission_id, candidate_id)
);

CREATE INDEX IF NOT EXISTS idx_submission_votes_sub ON public.submission_party_votes (submission_id);

CREATE TABLE IF NOT EXISTS public.official_declarations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  declared_winner_candidate_id UUID REFERENCES public.candidates(id) ON DELETE RESTRICT,
  declared_figures JSONB NOT NULL DEFAULT '{}'::jsonb,
  declaration_time TIMESTAMPTZ NOT NULL,
  source_reference TEXT NOT NULL,
  declared_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  reopened_by UUID REFERENCES public.user_profiles(id),
  reopened_at TIMESTAMPTZ,
  reopen_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_declarations_active
  ON public.official_declarations (environment, contest_id, is_active);

-- Strictly ONE current accepted cumulative result per valid (environment, contest, area_council)
CREATE TABLE IF NOT EXISTS public.current_accepted_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  current_version INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  reporting_status TEXT NOT NULL CHECK (
    reporting_status IN ('not_started', 'partial', 'complete', 'disputed', 'officially_declared')
  ),
  registered_voters INTEGER NOT NULL CHECK (registered_voters >= 0),
  accredited_voters INTEGER NOT NULL CHECK (accredited_voters >= 0),
  valid_votes INTEGER NOT NULL CHECK (valid_votes >= 0),
  rejected_ballots INTEGER NOT NULL CHECK (rejected_ballots >= 0),
  total_votes_cast INTEGER NOT NULL CHECK (total_votes_cast >= 0),
  party_votes JSONB NOT NULL DEFAULT '[]'::jsonb,
  verified_by UUID REFERENCES public.user_profiles(id),
  verified_at TIMESTAMPTZ,
  verified_version INTEGER,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  locked_declaration_id UUID REFERENCES public.official_declarations(id),
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (environment, contest_id, area_council_id)
);

CREATE INDEX IF NOT EXISTS idx_current_results_env_contest
  ON public.current_accepted_results (environment, contest_id);

-- Append-only revision history (never summed into aggregates)
CREATE TABLE IF NOT EXISTS public.result_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  reporting_status TEXT NOT NULL,
  registered_voters INTEGER NOT NULL,
  accredited_voters INTEGER NOT NULL,
  valid_votes INTEGER NOT NULL,
  rejected_ballots INTEGER NOT NULL,
  total_votes_cast INTEGER NOT NULL,
  party_votes JSONB NOT NULL DEFAULT '[]'::jsonb,
  change_type TEXT NOT NULL CHECK (
    change_type IN ('initial_submission', 'cumulative_update', 'approved_correction', 'conflict_resolution', 'official_declaration')
  ),
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_revisions_lookup
  ON public.result_revisions (environment, contest_id, area_council_id, version_number DESC);

-- ----------------------------------------------------------------------------
-- 9. Result Conflicts & Downward Correction Requests
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.result_conflicts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  existing_submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  incoming_submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  conflict_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved_accept_incoming', 'resolved_retain_existing')),
  resolved_by UUID REFERENCES public.user_profiles(id),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.correction_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  contest_id UUID NOT NULL REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  previous_submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  proposed_submission_id UUID NOT NULL REFERENCES public.result_submissions(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES public.user_profiles(id),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 10. Incident Monitoring, Notifications, Append-Only Audit Logs & Settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.incident_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  area_council_id UUID NOT NULL REFERENCES public.area_councils(id) ON DELETE RESTRICT,
  contest_id UUID REFERENCES public.electoral_contests(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  sanitised_public_description TEXT NOT NULL,
  confirmation_status TEXT NOT NULL DEFAULT 'reported' CHECK (confirmation_status IN ('reported', 'confirmed', 'dismissed')),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  reported_by UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  confirmed_by UUID REFERENCES public.user_profiles(id),
  confirmed_at TIMESTAMPTZ,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_incidents_public
  ON public.incident_reports (environment, is_published, reported_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  recipient_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  event_type TEXT NOT NULL,
  related_entity_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications (recipient_user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL DEFAULT 'production' CHECK (environment IN ('production', 'demo')),
  actor_user_id UUID REFERENCES public.user_profiles(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_env_time ON public.audit_logs (environment, created_at DESC);

CREATE TABLE IF NOT EXISTS public.application_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  inactivity_timeout_minutes INTEGER NOT NULL DEFAULT 30 CHECK (inactivity_timeout_minutes BETWEEN 5 AND 480),
  tv_rotation_interval_seconds INTEGER NOT NULL DEFAULT 15 CHECK (tv_rotation_interval_seconds BETWEEN 5 AND 120),
  incident_categories JSONB NOT NULL DEFAULT '[
    "Accreditation issues",
    "Election delays",
    "Voting disruptions",
    "Equipment failures",
    "Cancellations",
    "Result collation issues",
    "Other incidents"
  ]'::jsonb,
  public_disclaimer TEXT NOT NULL DEFAULT 'FCT Election Command Centre (FCT-ECC) is an independently operated election monitoring platform. It is NOT an official platform of the Independent National Electoral Commission (INEC).',
  schema_version TEXT NOT NULL DEFAULT '1.0.0',
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 11. Immutability & Production Data Protection Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_production_record_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.environment = 'production' THEN
    RAISE EXCEPTION 'Production election records in % cannot be permanently deleted.', TG_TABLE_NAME;
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Audit logs are strictly append-only and cannot be modified.';
  END IF;
  IF TG_OP = 'DELETE' AND OLD.environment = 'production' THEN
    RAISE EXCEPTION 'Production audit logs cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_no_delete_prod_submissions ON public.result_submissions;
CREATE TRIGGER trg_no_delete_prod_submissions
  BEFORE DELETE ON public.result_submissions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_production_record_deletion();

DROP TRIGGER IF EXISTS trg_no_delete_prod_current ON public.current_accepted_results;
CREATE TRIGGER trg_no_delete_prod_current
  BEFORE DELETE ON public.current_accepted_results
  FOR EACH ROW EXECUTE FUNCTION public.prevent_production_record_deletion();

DROP TRIGGER IF EXISTS trg_no_delete_prod_revisions ON public.result_revisions;
CREATE TRIGGER trg_no_delete_prod_revisions
  BEFORE DELETE ON public.result_revisions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_production_record_deletion();

DROP TRIGGER IF EXISTS trg_no_delete_prod_declarations ON public.official_declarations;
CREATE TRIGGER trg_no_delete_prod_declarations
  BEFORE DELETE ON public.official_declarations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_production_record_deletion();

DROP TRIGGER IF EXISTS trg_audit_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Auto-create pending user_profile on Supabase auth.users signup (no automatic staff privileges!)
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (
    id,
    email,
    full_name,
    role_code,
    approval_status,
    is_active,
    requested_role_code
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'User'), '@', 1)),
    'public_viewer',
    'pending',
    FALSE,
    CASE
      WHEN NEW.raw_user_meta_data->>'requested_role' IN ('admin', 'data_entry_officer')
        THEN NEW.raw_user_meta_data->>'requested_role'
      ELSE 'data_entry_officer'
    END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 12. Lightweight Public Read Models (Production Only, Zero Staff PII)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_published_results_view AS
SELECT
  car.id,
  car.contest_id,
  ec.title AS contest_title,
  ec.category AS contest_category,
  car.area_council_id,
  ac.code AS area_council_code,
  ac.name AS area_council_name,
  car.current_version,
  car.reporting_status,
  car.registered_voters,
  car.accredited_voters,
  car.valid_votes,
  car.rejected_ballots,
  car.total_votes_cast,
  car.party_votes,
  (car.verified_by IS NOT NULL AND car.verified_version = car.current_version) AS is_verified,
  CASE
    WHEN car.verified_by IS NOT NULL AND car.verified_version = car.current_version THEN 'Verified'
    ELSE 'Provisional'
  END AS verification_label,
  car.verified_at,
  car.is_locked,
  car.published_at,
  car.updated_at
FROM public.current_accepted_results car
JOIN public.electoral_contests ec ON ec.id = car.contest_id
JOIN public.area_councils ac ON ac.id = car.area_council_id
WHERE car.environment = 'production'
  AND ec.environment = 'production'
  AND ec.is_enabled = TRUE;

CREATE OR REPLACE VIEW public.public_published_incidents_view AS
SELECT
  ir.id,
  ir.area_council_id,
  ac.name AS area_council_name,
  ir.contest_id,
  ec.title AS contest_title,
  ir.category,
  ir.sanitised_public_description AS description,
  ir.confirmation_status,
  ir.reported_at
FROM public.incident_reports ir
JOIN public.area_councils ac ON ac.id = ir.area_council_id
LEFT JOIN public.electoral_contests ec ON ec.id = ir.contest_id
WHERE ir.environment = 'production'
  AND ir.is_published = TRUE
  AND ir.confirmation_status <> 'dismissed';

CREATE OR REPLACE VIEW public.public_activity_feed_view AS
(
  SELECT
    rr.id,
    CASE
      WHEN rr.change_type = 'initial_submission' THEN 'result_published'
      WHEN rr.change_type = 'approved_correction' THEN 'correction_approved'
      WHEN rr.change_type = 'official_declaration' THEN 'official_declaration'
      ELSE 'result_updated'
    END AS event_type,
    ac.name AS area_council_name,
    ec.title AS contest_title,
    CASE
      WHEN rr.change_type = 'initial_submission'
        THEN 'Initial results published for ' || ac.name || ' (' || ec.title || ') — ' || rr.valid_votes || ' valid votes (' || rr.reporting_status || ').'
      WHEN rr.change_type = 'approved_correction'
        THEN 'Approved result correction published for ' || ac.name || ' (' || ec.title || ') — updated to ' || rr.valid_votes || ' valid votes.'
      WHEN rr.change_type = 'official_declaration'
        THEN 'Official declaration recorded for ' || ac.name || ' (' || ec.title || ').'
      ELSE 'Cumulative results updated for ' || ac.name || ' (' || ec.title || ') — ' || rr.valid_votes || ' valid votes (' || rr.reporting_status || ').'
    END AS description,
    rr.recorded_at AS event_time
  FROM public.result_revisions rr
  JOIN public.area_councils ac ON ac.id = rr.area_council_id
  JOIN public.electoral_contests ec ON ec.id = rr.contest_id
  WHERE rr.environment = 'production'
)
UNION ALL
(
  SELECT
    od.id,
    'official_declaration' AS event_type,
    COALESCE(ac.name, 'FCT-Wide') AS area_council_name,
    ec.title AS contest_title,
    'Official declaration recorded for ' || ec.title || ' (Source: ' || od.source_reference || ').' AS description,
    od.declaration_time AS event_time
  FROM public.official_declarations od
  JOIN public.electoral_contests ec ON ec.id = od.contest_id
  LEFT JOIN public.area_councils ac ON ac.id = od.area_council_id
  WHERE od.environment = 'production' AND od.is_active = TRUE
)
UNION ALL
(
  SELECT
    ir.id,
    'incident_published' AS event_type,
    ac.name AS area_council_name,
    ec.title AS contest_title,
    '[' || CASE WHEN ir.confirmation_status = 'confirmed' THEN 'Confirmed' ELSE 'Reported' END || '] ' || ir.category || ': ' || ir.sanitised_public_description AS description,
    ir.reported_at AS event_time
  FROM public.incident_reports ir
  JOIN public.area_councils ac ON ac.id = ir.area_council_id
  LEFT JOIN public.electoral_contests ec ON ec.id = ir.contest_id
  WHERE ir.environment = 'production'
    AND ir.is_published = TRUE
    AND ir.confirmation_status <> 'dismissed'
)
ORDER BY event_time DESC;
