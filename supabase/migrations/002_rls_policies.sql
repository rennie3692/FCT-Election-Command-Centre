-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 002: Row Level Security (RLS), Server-Side RBAC & Realtime Scope
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security Helper Functions (Server-Side Enforcement on Every Request)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_active_staff_profile()
RETURNS public.user_profiles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM public.user_profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
    AND approval_status = 'approved'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_my_active_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT role_code
      FROM public.user_profiles
      WHERE id = auth.uid()
        AND is_active = TRUE
        AND approval_status = 'approved'
    ),
    'public_viewer'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_my_active_role() = 'super_admin';
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_above()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_my_active_role() IN ('super_admin', 'admin');
$$;

CREATE OR REPLACE FUNCTION public.is_approved_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_my_active_role() IN ('super_admin', 'admin', 'data_entry_officer');
$$;

-- Permission check combining role defaults + individual overrides (no privilege escalation)
CREATE OR REPLACE FUNCTION public.has_effective_permission(p_perm_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_perm RECORD;
  v_override BOOLEAN;
  v_role_level INTEGER;
  v_min_level INTEGER;
BEGIN
  v_role := public.get_my_active_role();
  IF v_role = 'super_admin' THEN
    RETURN TRUE;
  END IF;

  IF v_role = 'public_viewer' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_perm
  FROM public.permission_definitions
  WHERE key = p_perm_key;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  -- Hard ceiling: super_admin_only permissions can NEVER be granted to lower roles
  IF v_perm.super_admin_only THEN
    RETURN FALSE;
  END IF;

  SELECT is_granted INTO v_override
  FROM public.user_permission_overrides
  WHERE user_id = auth.uid()
    AND permission_key = p_perm_key;

  IF FOUND THEN
    -- Also block escalation of admin-only permissions onto data_entry_officer unless explicitly permitted
    IF v_role = 'data_entry_officer' AND v_perm.min_role_code = 'admin' AND p_perm_key NOT IN ('edit_registered_voters', 'access_demo_mode') THEN
      RETURN FALSE;
    END IF;
    RETURN v_override;
  END IF;

  SELECT hierarchy_level INTO v_role_level FROM public.user_roles WHERE code = v_role;
  SELECT hierarchy_level INTO v_min_level FROM public.user_roles WHERE code = v_perm.min_role_code;

  RETURN v_role_level >= v_min_level;
END;
$$;

-- Verify officer is assigned primary OR activated backup for (environment, area_council_id)
CREATE OR REPLACE FUNCTION public.can_submit_for_council(p_env TEXT, p_council_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  v_role := public.get_my_active_role();
  IF v_role IN ('super_admin', 'admin') THEN
    RETURN TRUE;
  END IF;

  IF v_role <> 'data_entry_officer' THEN
    RETURN FALSE;
  END IF;

  -- Primary officer assigned to this council
  IF EXISTS (
    SELECT 1
    FROM public.officer_assignments
    WHERE environment = p_env
      AND user_id = auth.uid()
      AND area_council_id = p_council_id
      AND assignment_type = 'primary'
      AND is_active = TRUE
  ) THEN
    RETURN TRUE;
  END IF;

  -- Backup officer assigned AND explicitly activated for this council
  IF EXISTS (
    SELECT 1
    FROM public.officer_assignments oa
    JOIN public.backup_officer_activations boa
      ON boa.environment = oa.environment
     AND boa.backup_officer_id = oa.user_id
     AND boa.area_council_id = oa.area_council_id
    WHERE oa.environment = p_env
      AND oa.user_id = auth.uid()
      AND oa.area_council_id = p_council_id
      AND oa.assignment_type = 'backup'
      AND oa.is_active = TRUE
      AND boa.is_active = TRUE
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS on EVERY Table
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permission_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.area_councils ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_officer_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.constituencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electoral_contests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contest_geographical_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.political_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registered_voter_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_party_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.current_accepted_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incident_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_settings ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Policies
-- ----------------------------------------------------------------------------

-- Reference tables
CREATE POLICY "roles_read_staff" ON public.user_roles
  FOR SELECT USING (public.is_approved_staff());

CREATE POLICY "perm_defs_read_staff" ON public.permission_definitions
  FOR SELECT USING (public.is_approved_staff());

-- User Profiles (Public viewers NEVER see staff profiles)
CREATE POLICY "profiles_read_own" ON public.user_profiles
  FOR SELECT USING (id = auth.uid());

CREATE POLICY "profiles_read_admins" ON public.user_profiles
  FOR SELECT USING (public.is_admin_or_above());

CREATE POLICY "profiles_update_own_basic" ON public.user_profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND role_code = (SELECT role_code FROM public.user_profiles WHERE id = auth.uid())
    AND is_active = (SELECT is_active FROM public.user_profiles WHERE id = auth.uid())
    AND approval_status = (SELECT approval_status FROM public.user_profiles WHERE id = auth.uid())
  );

-- Permission overrides
CREATE POLICY "perm_overrides_read_own_or_admin" ON public.user_permission_overrides
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin_or_above());

-- Area Councils (Public readable; Admin writable)
CREATE POLICY "area_councils_public_read" ON public.area_councils
  FOR SELECT USING (TRUE);

CREATE POLICY "area_councils_admin_write" ON public.area_councils
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- Officer Assignments & Backup Activations (Confidential to staff)
CREATE POLICY "assignments_staff_read" ON public.officer_assignments
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin_or_above());

CREATE POLICY "assignments_admin_write" ON public.officer_assignments
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

CREATE POLICY "backup_activations_staff_read" ON public.backup_officer_activations
  FOR SELECT USING (
    backup_officer_id = auth.uid()
    OR activated_by = auth.uid()
    OR public.is_admin_or_above()
  );

CREATE POLICY "backup_activations_admin_write" ON public.backup_officer_activations
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- Elections, Constituencies, Contests, Geo Assignments (Public sees production only; Staff sees both)
CREATE POLICY "elections_read" ON public.elections
  FOR SELECT USING (environment = 'production' OR public.is_approved_staff());

CREATE POLICY "elections_admin_write" ON public.elections
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

CREATE POLICY "constituencies_read" ON public.constituencies
  FOR SELECT USING (environment = 'production' OR public.is_approved_staff());

CREATE POLICY "constituencies_admin_write" ON public.constituencies
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

CREATE POLICY "contests_read" ON public.electoral_contests
  FOR SELECT USING (
    (environment = 'production' AND is_enabled = TRUE)
    OR public.is_approved_staff()
  );

CREATE POLICY "contests_admin_write" ON public.electoral_contests
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

CREATE POLICY "contest_geo_read" ON public.contest_geographical_assignments
  FOR SELECT USING (environment = 'production' OR public.is_approved_staff());

CREATE POLICY "contest_geo_admin_write" ON public.contest_geographical_assignments
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- Political Parties & Candidates (Public sees production only)
CREATE POLICY "parties_read" ON public.political_parties
  FOR SELECT USING (
    (environment = 'production' AND is_active = TRUE)
    OR public.is_approved_staff()
  );

CREATE POLICY "parties_admin_write" ON public.political_parties
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

CREATE POLICY "candidates_read" ON public.candidates
  FOR SELECT USING (
    (environment = 'production' AND is_active = TRUE AND is_eligible = TRUE)
    OR public.is_approved_staff()
  );

CREATE POLICY "candidates_admin_write" ON public.candidates
  FOR ALL USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- Registered Voter Statistics
CREATE POLICY "reg_voters_read" ON public.registered_voter_statistics
  FOR SELECT USING (environment = 'production' OR public.is_approved_staff());

CREATE POLICY "reg_voters_write" ON public.registered_voter_statistics
  FOR ALL USING (
    public.is_admin_or_above()
    OR (
      public.has_effective_permission('edit_registered_voters')
      AND public.can_submit_for_council(environment, area_council_id)
    )
  )
  WITH CHECK (
    public.is_admin_or_above()
    OR (
      public.has_effective_permission('edit_registered_voters')
      AND public.can_submit_for_council(environment, area_council_id)
    )
  );

-- Result Submissions (NEVER readable by public viewers!)
CREATE POLICY "submissions_read_staff" ON public.result_submissions
  FOR SELECT USING (
    public.is_admin_or_above()
    OR (public.is_approved_staff() AND submitted_by = auth.uid())
  );

CREATE POLICY "submissions_draft_insert_officer" ON public.result_submissions
  FOR INSERT WITH CHECK (
    status = 'draft'
    AND submitted_by = auth.uid()
    AND public.can_submit_for_council(environment, area_council_id)
  );

CREATE POLICY "submissions_draft_update_officer" ON public.result_submissions
  FOR UPDATE USING (
    status = 'draft'
    AND submitted_by = auth.uid()
    AND public.can_submit_for_council(environment, area_council_id)
  )
  WITH CHECK (
    status = 'draft'
    AND submitted_by = auth.uid()
  );

CREATE POLICY "submission_votes_read_staff" ON public.submission_party_votes
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.result_submissions rs
      WHERE rs.id = submission_id
        AND (public.is_admin_or_above() OR rs.submitted_by = auth.uid())
    )
  );

CREATE POLICY "submission_votes_draft_write" ON public.submission_party_votes
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.result_submissions rs
      WHERE rs.id = submission_id
        AND rs.status = 'draft'
        AND rs.submitted_by = auth.uid()
        AND public.can_submit_for_council(rs.environment, rs.area_council_id)
    )
  );

-- Current Accepted Results (Public reads production published only; writes strictly via RPC!)
CREATE POLICY "current_results_public_read" ON public.current_accepted_results
  FOR SELECT USING (environment = 'production' OR public.is_approved_staff());

-- Result Revisions (Administrators ONLY for direct historical access!)
CREATE POLICY "revisions_admin_read" ON public.result_revisions
  FOR SELECT USING (public.is_admin_or_above());

-- Conflicts & Corrections (Staff can view own; Admins manage all)
CREATE POLICY "conflicts_read" ON public.result_conflicts
  FOR SELECT USING (public.is_admin_or_above());

CREATE POLICY "corrections_read" ON public.correction_requests
  FOR SELECT USING (
    public.is_admin_or_above()
    OR EXISTS (
      SELECT 1 FROM public.result_submissions rs
      WHERE rs.id = proposed_submission_id AND rs.submitted_by = auth.uid()
    )
  );

-- Official Declarations (Public reads active production declarations)
CREATE POLICY "declarations_read" ON public.official_declarations
  FOR SELECT USING (
    (environment = 'production' AND is_active = TRUE)
    OR public.is_admin_or_above()
  );

-- Incident Reports (Public reads sanitised production via view; staff reads/creates)
CREATE POLICY "incidents_read" ON public.incident_reports
  FOR SELECT USING (
    (environment = 'production' AND is_published = TRUE AND confirmation_status <> 'dismissed')
    OR public.is_approved_staff()
  );

CREATE POLICY "incidents_insert_staff" ON public.incident_reports
  FOR INSERT WITH CHECK (
    reported_by = auth.uid()
    AND public.can_submit_for_council(environment, area_council_id)
  );

CREATE POLICY "incidents_admin_update" ON public.incident_reports
  FOR UPDATE USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- Notifications (Strictly recipient-only)
CREATE POLICY "notifications_read_own" ON public.notifications
  FOR SELECT USING (recipient_user_id = auth.uid());

CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- Audit Logs (Admin/Super Admin read only; written strictly via SECURITY DEFINER RPCs)
CREATE POLICY "audit_logs_admin_read" ON public.audit_logs
  FOR SELECT USING (public.is_admin_or_above());

-- Application Settings (Public reads non-sensitive config; Admin updates)
CREATE POLICY "app_settings_read" ON public.application_settings
  FOR SELECT USING (TRUE);

CREATE POLICY "app_settings_admin_update" ON public.application_settings
  FOR UPDATE USING (public.is_admin_or_above())
  WITH CHECK (public.is_admin_or_above());

-- ----------------------------------------------------------------------------
-- 4. Explicit Least-Privilege API Access Grants (Enforced Alongside RLS)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Security helper functions referenced by RLS policies
GRANT EXECUTE ON FUNCTION public.get_my_active_role() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_above() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_approved_staff() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_staff_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_effective_permission(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_submit_for_council(TEXT, UUID) TO authenticated;

-- Public (anon) read-only access strictly to public-facing tables (RLS restricts to production)
GRANT SELECT ON public.area_councils TO anon;
GRANT SELECT ON public.elections TO anon;
GRANT SELECT ON public.constituencies TO anon;
GRANT SELECT ON public.electoral_contests TO anon;
GRANT SELECT ON public.contest_geographical_assignments TO anon;
GRANT SELECT ON public.political_parties TO anon;
GRANT SELECT ON public.candidates TO anon;
GRANT SELECT ON public.registered_voter_statistics TO anon;
GRANT SELECT ON public.current_accepted_results TO anon;
GRANT SELECT ON public.official_declarations TO anon;
GRANT SELECT ON public.incident_reports TO anon;
GRANT SELECT ON public.application_settings TO anon;

-- Lightweight public read views (production only, zero staff PII)
GRANT SELECT ON public.public_published_results_view TO anon, authenticated;
GRANT SELECT ON public.public_published_incidents_view TO anon, authenticated;
GRANT SELECT ON public.public_activity_feed_view TO anon, authenticated;

-- Authenticated read-only tables (writes restricted exclusively to SECURITY DEFINER RPCs)
GRANT SELECT ON public.user_roles TO authenticated;
GRANT SELECT ON public.permission_definitions TO authenticated;
GRANT SELECT ON public.user_permission_overrides TO authenticated;
GRANT SELECT ON public.current_accepted_results TO authenticated;
GRANT SELECT ON public.result_revisions TO authenticated;
GRANT SELECT ON public.result_conflicts TO authenticated;
GRANT SELECT ON public.correction_requests TO authenticated;
GRANT SELECT ON public.official_declarations TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- Authenticated scoped update tables (no direct insert/delete; enforced by RLS)
GRANT SELECT, UPDATE ON public.user_profiles TO authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT SELECT, UPDATE ON public.application_settings TO authenticated;

-- Authenticated draft/incident submission tables (no direct delete; enforced by RLS & triggers)
GRANT SELECT, INSERT, UPDATE ON public.result_submissions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.incident_reports TO authenticated;

-- Authenticated administrative configuration & draft vote tables (strictly gated by RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.area_councils TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.officer_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.backup_officer_activations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.elections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.constituencies TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.electoral_contests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contest_geographical_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.political_parties TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.candidates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.registered_voter_statistics TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.submission_party_votes TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Supabase Realtime Publication (Safe Published Tables Only)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.current_accepted_results; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.official_declarations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.incident_reports; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.electoral_contests; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.elections; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- Refresh Supabase PostgREST schema cache
NOTIFY pgrst, 'reload schema';
