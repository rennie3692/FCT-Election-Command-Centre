-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 005: Audit Improvements — Pre-Publication Approval Workflow,
--                Flagged Dismissal RPC, Practice Mode Seeder, Config Audit
--                Triggers, Result-Integrity Guards & Tighter Public RLS
-- ============================================================================
-- Safe to run on top of Migrations 001–004 (idempotent where possible).
-- Does NOT modify or delete any existing live election data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend result_submissions for Review Workflow & Optional Context Metadata
-- ----------------------------------------------------------------------------
ALTER TABLE public.result_submissions
  ADD COLUMN IF NOT EXISTS ward_name TEXT,
  ADD COLUMN IF NOT EXISTS polling_unit TEXT,
  ADD COLUMN IF NOT EXISTS evidence_path TEXT,
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- Update status CHECK constraint to include pending_approval & returned_for_correction
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT conname INTO v_conname
  FROM pg_constraint
  WHERE conrelid = 'public.result_submissions'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%flagged_inconsistent%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.result_submissions DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE public.result_submissions
    ADD CONSTRAINT result_submissions_status_check CHECK (
      status IN (
        'draft',
        'pending_approval',
        'returned_for_correction',
        'accepted',
        'flagged_inconsistent',
        'pending_correction_approval',
        'conflict_pending',
        'rejected',
        'superseded'
      )
    );
END $$;

-- ----------------------------------------------------------------------------
-- 2. Tighten Public Anon Access on Raw incident_reports
--    Public visitors must read sanitised incidents ONLY via the safe view
--    (which strips staff reported_by UUID and raw unsanitised description).
-- ----------------------------------------------------------------------------
REVOKE SELECT ON public.incident_reports FROM anon;
GRANT SELECT ON public.public_published_incidents_view TO anon, authenticated;
GRANT SELECT ON public.public_published_results_view TO anon, authenticated;
GRANT SELECT ON public.public_activity_feed_view TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Protect Existing Result Records from Destructive Party/Candidate Changes
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_candidate_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.submission_party_votes WHERE candidate_id = OLD.id) THEN
      RAISE EXCEPTION 'Cannot delete a candidate who already has recorded election submissions. Mark them ineligible instead.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.contest_id <> OLD.contest_id OR NEW.party_id <> OLD.party_id)
       AND EXISTS (SELECT 1 FROM public.submission_party_votes WHERE candidate_id = OLD.id) THEN
      RAISE EXCEPTION 'Cannot change contest or political party for a candidate with existing result submissions.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_candidate_integrity ON public.candidates;
CREATE TRIGGER trg_guard_candidate_integrity
  BEFORE UPDATE OR DELETE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.guard_candidate_integrity();

CREATE OR REPLACE FUNCTION public.guard_party_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.submission_party_votes WHERE party_id = OLD.id)
       OR EXISTS (SELECT 1 FROM public.candidates WHERE party_id = OLD.id) THEN
      RAISE EXCEPTION 'Cannot delete a political party linked to candidates or election results. Deactivate it instead.';
    END IF;
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_party_integrity ON public.political_parties;
CREATE TRIGGER trg_guard_party_integrity
  BEFORE DELETE ON public.political_parties
  FOR EACH ROW EXECUTE FUNCTION public.guard_party_integrity();

-- ----------------------------------------------------------------------------
-- 4. Automatic Audit Logging Triggers for Admin Configuration Changes
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_admin_config_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_env TEXT := 'production';
  v_entity_id UUID := NULL;
  v_summary TEXT;
  v_row JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_row := to_jsonb(COALESCE(NEW, OLD));
  IF v_row ? 'environment' THEN
    v_env := COALESCE(v_row->>'environment', 'production');
  END IF;
  IF v_row ? 'id' AND (v_row->>'id') ~* '^[0-9a-f-]{36}$' THEN
    v_entity_id := (v_row->>'id')::UUID;
  END IF;

  v_summary := format('%s on %s', lower(TG_OP), TG_TABLE_NAME);

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    v_env,
    auth.uid(),
    TG_TABLE_NAME || '_' || lower(TG_OP),
    TG_TABLE_NAME,
    v_entity_id,
    v_summary,
    jsonb_build_object('operation', TG_OP, 'table', TG_TABLE_NAME)
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_elections ON public.elections;
CREATE TRIGGER trg_audit_elections
  AFTER INSERT OR UPDATE ON public.elections
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_electoral_contests ON public.electoral_contests;
CREATE TRIGGER trg_audit_electoral_contests
  AFTER INSERT OR UPDATE ON public.electoral_contests
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_political_parties ON public.political_parties;
CREATE TRIGGER trg_audit_political_parties
  AFTER INSERT OR UPDATE ON public.political_parties
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_candidates ON public.candidates;
CREATE TRIGGER trg_audit_candidates
  AFTER INSERT OR UPDATE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_registered_voters ON public.registered_voter_statistics;
CREATE TRIGGER trg_audit_registered_voters
  AFTER INSERT OR UPDATE ON public.registered_voter_statistics
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_officer_assignments ON public.officer_assignments;
CREATE TRIGGER trg_audit_officer_assignments
  AFTER INSERT OR UPDATE ON public.officer_assignments
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

DROP TRIGGER IF EXISTS trg_audit_application_settings ON public.application_settings;
CREATE TRIGGER trg_audit_application_settings
  AFTER UPDATE ON public.application_settings
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_config_change();

-- ----------------------------------------------------------------------------
-- 5. Updated submit_election_result RPC
--    - Keeps backward-compatible signature with optional ward/PU/evidence params
--    - Data Entry Officer submissions enter 'pending_approval' so authorised
--      Administrators review and publish them (or return for correction)
--    - Admin / Super Admin submissions publish directly unless inconsistent,
--      conflicting, or downward correction
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_election_result(
  p_environment TEXT,
  p_client_submission_id UUID,
  p_contest_id UUID,
  p_area_council_id UUID,
  p_base_version INTEGER,
  p_reporting_status TEXT,
  p_registered_voters INTEGER,
  p_accredited_voters INTEGER,
  p_manual_valid_votes INTEGER,
  p_rejected_ballots INTEGER,
  p_total_votes_cast INTEGER,
  p_party_votes JSONB,
  p_correction_reason TEXT DEFAULT NULL,
  p_ward_name TEXT DEFAULT NULL,
  p_polling_unit TEXT DEFAULT NULL,
  p_evidence_path TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_role TEXT := public.get_my_active_role();
  v_existing_dup public.result_submissions;
  v_contest public.electoral_contests;
  v_current public.current_accepted_results;
  v_discrepancies JSONB := '[]'::jsonb;
  v_calc_valid INTEGER := 0;
  v_vote_item JSONB;
  v_cand_id UUID;
  v_party_id UUID;
  v_votes INTEGER;
  v_is_consistent BOOLEAN := TRUE;
  v_is_downward BOOLEAN := FALSE;
  v_next_version INTEGER := 1;
  v_status TEXT := 'pending_approval';
  v_submission_id UUID;
  v_enriched_votes JSONB := '[]'::jsonb;
  v_cand_rec RECORD;
  v_prev_votes INTEGER;
  v_admin_rec RECORD;
BEGIN
  -- 1. Server-side Auth & Environment check
  IF v_user_id IS NULL OR NOT public.is_approved_staff() THEN
    RAISE EXCEPTION 'Unauthorised: Active approved staff account required.';
  END IF;

  IF p_environment NOT IN ('production', 'demo') THEN
    RAISE EXCEPTION 'Invalid environment.';
  END IF;

  IF p_reporting_status NOT IN ('not_started', 'partial', 'complete', 'disputed') THEN
    RAISE EXCEPTION 'Invalid reporting status for manual submission.';
  END IF;

  -- 2. Idempotency check (prevent duplicate offline sync processing)
  SELECT * INTO v_existing_dup
  FROM public.result_submissions
  WHERE client_submission_id = p_client_submission_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'submission_id', v_existing_dup.id,
      'status', v_existing_dup.status,
      'duplicate', TRUE,
      'submission_version', v_existing_dup.submission_version,
      'discrepancy_messages', v_existing_dup.discrepancy_messages
    );
  END IF;

  -- 3. Permission check for area council
  IF NOT public.can_submit_for_council(p_environment, p_area_council_id) THEN
    RAISE EXCEPTION 'Permission denied: You are not an authorised active officer for this area council.';
  END IF;

  -- 4. Verify contest & geographical membership
  SELECT * INTO v_contest
  FROM public.electoral_contests
  WHERE id = p_contest_id AND environment = p_environment AND is_enabled = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected electoral contest does not exist or is disabled.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.contest_geographical_assignments
    WHERE contest_id = p_contest_id
      AND area_council_id = p_area_council_id
      AND environment = p_environment
  ) THEN
    RAISE EXCEPTION 'The selected area council does not belong to this electoral contest.';
  END IF;

  -- 5. Row-level lock on current_accepted_results to prevent race conditions
  SELECT * INTO v_current
  FROM public.current_accepted_results
  WHERE environment = p_environment
    AND contest_id = p_contest_id
    AND area_council_id = p_area_council_id
  FOR UPDATE;

  IF FOUND AND v_current.is_locked THEN
    RAISE EXCEPTION 'This contest and area council result is officially declared and locked. Only a Super Administrator can reopen it.';
  END IF;

  -- 6. Validate non-negative integers & candidate votes
  IF p_registered_voters < 0 OR p_accredited_voters < 0 OR p_manual_valid_votes < 0 OR p_rejected_ballots < 0 OR p_total_votes_cast < 0 THEN
    RAISE EXCEPTION 'All vote counts and voter statistics must be non-negative integers.';
  END IF;

  FOR v_vote_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_party_votes, '[]'::jsonb))
  LOOP
    v_cand_id := (v_vote_item->>'candidate_id')::UUID;
    v_party_id := (v_vote_item->>'party_id')::UUID;
    v_votes := (v_vote_item->>'votes')::INTEGER;

    IF v_votes IS NULL OR v_votes < 0 THEN
      RAISE EXCEPTION 'Candidate vote counts must be non-negative integers.';
    END IF;

    SELECT c.id, c.full_name, c.running_mate_name, p.abbreviation, p.name AS party_name, p.color_hex, p.logo_url, p.ballot_order
    INTO v_cand_rec
    FROM public.candidates c
    JOIN public.political_parties p ON p.id = c.party_id
    WHERE c.id = v_cand_id
      AND c.party_id = v_party_id
      AND c.contest_id = p_contest_id
      AND c.environment = p_environment
      AND c.is_eligible = TRUE
      AND c.is_active = TRUE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Candidate % does not belong to the selected contest or is ineligible.', v_cand_id;
    END IF;

    v_calc_valid := v_calc_valid + v_votes;

    v_enriched_votes := v_enriched_votes || jsonb_build_array(
      jsonb_build_object(
        'candidate_id', v_cand_id,
        'party_id', v_party_id,
        'candidate_name', v_cand_rec.full_name,
        'running_mate_name', v_cand_rec.running_mate_name,
        'party_abbreviation', v_cand_rec.abbreviation,
        'party_name', v_cand_rec.party_name,
        'party_color', v_cand_rec.color_hex,
        'party_logo_url', v_cand_rec.logo_url,
        'ballot_order', v_cand_rec.ballot_order,
        'votes', v_votes
      )
    );
  END LOOP;

  -- 7. Automatic Numerical Discrepancy Checks
  IF v_calc_valid <> p_manual_valid_votes THEN
    v_is_consistent := FALSE;
    v_discrepancies := v_discrepancies || to_jsonb(
      format('Sum of candidate votes (%s) does not equal manually entered valid votes (%s).', v_calc_valid, p_manual_valid_votes)
    );
  END IF;

  IF (p_manual_valid_votes + p_rejected_ballots) <> p_total_votes_cast THEN
    v_is_consistent := FALSE;
    v_discrepancies := v_discrepancies || to_jsonb(
      format('Valid votes (%s) plus rejected ballots (%s) equals %s, which does not match total votes cast (%s).',
        p_manual_valid_votes, p_rejected_ballots, (p_manual_valid_votes + p_rejected_ballots), p_total_votes_cast)
    );
  END IF;

  IF p_total_votes_cast > p_accredited_voters THEN
    v_is_consistent := FALSE;
    v_discrepancies := v_discrepancies || to_jsonb(
      format('Total votes cast (%s) exceeds accredited voters (%s).', p_total_votes_cast, p_accredited_voters)
    );
  END IF;

  IF p_accredited_voters > p_registered_voters THEN
    v_is_consistent := FALSE;
    v_discrepancies := v_discrepancies || to_jsonb(
      format('Accredited voters (%s) exceeds registered voters (%s).', p_accredited_voters, p_registered_voters)
    );
  END IF;

  -- 8. Version Conflict & Downward Correction Checks
  IF v_current.id IS NOT NULL THEN
    v_next_version := v_current.current_version + 1;

    IF p_manual_valid_votes < v_current.valid_votes
       OR p_total_votes_cast < v_current.total_votes_cast
       OR p_accredited_voters < v_current.accredited_voters THEN
      v_is_downward := TRUE;
    ELSE
      FOR v_vote_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_party_votes, '[]'::jsonb))
      LOOP
        SELECT COALESCE((elem->>'votes')::INTEGER, 0) INTO v_prev_votes
        FROM jsonb_array_elements(v_current.party_votes) AS elem
        WHERE (elem->>'candidate_id')::UUID = (v_vote_item->>'candidate_id')::UUID
        LIMIT 1;
        IF COALESCE(v_prev_votes, 0) > (v_vote_item->>'votes')::INTEGER THEN
          v_is_downward := TRUE;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Determine outcome:
  -- Inconsistent -> Conflict -> Downward Correction -> Pending Approval (Officers) / Accepted (Admins)
  IF NOT v_is_consistent THEN
    v_status := 'flagged_inconsistent';
  ELSIF v_current.id IS NOT NULL AND p_base_version <> v_current.current_version THEN
    v_status := 'conflict_pending';
  ELSIF v_is_downward THEN
    IF NULLIF(trim(COALESCE(p_correction_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Downward cumulative correction detected: A mandatory correction reason is required.';
    END IF;
    v_status := 'pending_correction_approval';
  ELSIF v_role = 'data_entry_officer' THEN
    v_status := 'pending_approval';
  ELSE
    v_status := 'accepted';
  END IF;

  -- 9. Insert immutable submission record
  INSERT INTO public.result_submissions (
    environment,
    client_submission_id,
    contest_id,
    area_council_id,
    submitted_by,
    base_version,
    submission_version,
    status,
    reporting_status,
    registered_voters,
    accredited_voters,
    manual_valid_votes,
    calculated_valid_votes,
    rejected_ballots,
    total_votes_cast,
    is_numerically_consistent,
    discrepancy_messages,
    is_downward_correction,
    correction_reason,
    ward_name,
    polling_unit,
    evidence_path,
    submitted_at
  )
  VALUES (
    p_environment,
    p_client_submission_id,
    p_contest_id,
    p_area_council_id,
    v_user_id,
    p_base_version,
    v_next_version,
    v_status,
    p_reporting_status,
    p_registered_voters,
    p_accredited_voters,
    p_manual_valid_votes,
    v_calc_valid,
    p_rejected_ballots,
    p_total_votes_cast,
    v_is_consistent,
    v_discrepancies,
    v_is_downward,
    NULLIF(trim(COALESCE(p_correction_reason, '')), ''),
    NULLIF(trim(COALESCE(p_ward_name, '')), ''),
    NULLIF(trim(COALESCE(p_polling_unit, '')), ''),
    NULLIF(trim(COALESCE(p_evidence_path, '')), ''),
    NOW()
  )
  RETURNING id INTO v_submission_id;

  INSERT INTO public.submission_party_votes (submission_id, candidate_id, party_id, votes)
  SELECT
    v_submission_id,
    (item->>'candidate_id')::UUID,
    (item->>'party_id')::UUID,
    (item->>'votes')::INTEGER
  FROM jsonb_array_elements(COALESCE(p_party_votes, '[]'::jsonb)) AS item;

  -- 10. Branch side effects by outcome
  IF v_status = 'accepted' THEN
    IF v_current.id IS NULL THEN
      INSERT INTO public.current_accepted_results (
        environment, contest_id, area_council_id, submission_id, current_version,
        reporting_status, registered_voters, accredited_voters, valid_votes,
        rejected_ballots, total_votes_cast, party_votes, published_at, updated_at
      )
      VALUES (
        p_environment, p_contest_id, p_area_council_id, v_submission_id, v_next_version,
        p_reporting_status, p_registered_voters, p_accredited_voters, p_manual_valid_votes,
        p_rejected_ballots, p_total_votes_cast, v_enriched_votes, NOW(), NOW()
      );
    ELSE
      UPDATE public.result_submissions
      SET status = 'superseded', updated_at = NOW()
      WHERE id = v_current.submission_id AND status = 'accepted';

      UPDATE public.current_accepted_results
      SET submission_id = v_submission_id,
          current_version = v_next_version,
          reporting_status = p_reporting_status,
          registered_voters = p_registered_voters,
          accredited_voters = p_accredited_voters,
          valid_votes = p_manual_valid_votes,
          rejected_ballots = p_rejected_ballots,
          total_votes_cast = p_total_votes_cast,
          party_votes = v_enriched_votes,
          verified_by = NULL,
          verified_at = NULL,
          verified_version = NULL,
          published_at = NOW(),
          updated_at = NOW()
      WHERE id = v_current.id;
    END IF;

    INSERT INTO public.result_revisions (
      environment, contest_id, area_council_id, submission_id, version_number,
      reporting_status, registered_voters, accredited_voters, valid_votes,
      rejected_ballots, total_votes_cast, party_votes, change_type, recorded_by
    )
    VALUES (
      p_environment, p_contest_id, p_area_council_id, v_submission_id, v_next_version,
      p_reporting_status, p_registered_voters, p_accredited_voters, p_manual_valid_votes,
      p_rejected_ballots, p_total_votes_cast, v_enriched_votes,
      CASE WHEN v_current.id IS NULL THEN 'initial_submission' ELSE 'cumulative_update' END,
      v_user_id
    );

  ELSIF v_status = 'pending_approval' THEN
    FOR v_admin_rec IN
      SELECT id FROM public.user_profiles
      WHERE role_code IN ('super_admin', 'admin') AND is_active = TRUE AND approval_status = 'approved'
    LOOP
      INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
      VALUES (
        p_environment, v_admin_rec.id,
        'New Result Awaiting Approval',
        format('A submitted result (%s valid votes) is awaiting administrator approval before publication.', p_manual_valid_votes),
        'submission_pending_approval', v_submission_id
      );
    END LOOP;

  ELSIF v_status = 'conflict_pending' THEN
    INSERT INTO public.result_conflicts (
      environment, contest_id, area_council_id,
      existing_submission_id, incoming_submission_id, conflict_reason
    )
    VALUES (
      p_environment, p_contest_id, p_area_council_id,
      v_current.submission_id, v_submission_id,
      format('Version mismatch: incoming base version %s does not match current accepted version %s.', p_base_version, v_current.current_version)
    );

    FOR v_admin_rec IN
      SELECT id FROM public.user_profiles
      WHERE role_code IN ('super_admin', 'admin') AND is_active = TRUE AND approval_status = 'approved'
    LOOP
      INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
      VALUES (
        p_environment, v_admin_rec.id,
        'Result Conflict Detected',
        format('A conflicting submission (v%s vs base v%s) requires administrator resolution.', v_current.current_version, p_base_version),
        'conflict_detected', v_submission_id
      );
    END LOOP;

  ELSIF v_status = 'pending_correction_approval' THEN
    INSERT INTO public.correction_requests (
      environment, contest_id, area_council_id,
      previous_submission_id, proposed_submission_id, reason
    )
    VALUES (
      p_environment, p_contest_id, p_area_council_id,
      v_current.submission_id, v_submission_id,
      trim(p_correction_reason)
    );

    FOR v_admin_rec IN
      SELECT id FROM public.user_profiles
      WHERE role_code IN ('super_admin', 'admin') AND is_active = TRUE AND approval_status = 'approved'
    LOOP
      INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
      VALUES (
        p_environment, v_admin_rec.id,
        'Downward Correction Awaiting Approval',
        format('A downward cumulative result correction was submitted with reason: %s', left(trim(p_correction_reason), 140)),
        'correction_pending', v_submission_id
      );
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    p_environment, v_user_id,
    'result_submission_' || v_status,
    'result_submissions', v_submission_id,
    format('Result submission %s (v%s, valid=%s, cast=%s).', v_status, v_next_version, p_manual_valid_votes, p_total_votes_cast),
    jsonb_build_object(
      'contest_id', p_contest_id,
      'area_council_id', p_area_council_id,
      'status', v_status,
      'ward_name', p_ward_name,
      'polling_unit', p_polling_unit,
      'evidence_path', p_evidence_path,
      'discrepancies', v_discrepancies,
      'is_downward', v_is_downward
    )
  );

  RETURN jsonb_build_object(
    'submission_id', v_submission_id,
    'status', v_status,
    'duplicate', FALSE,
    'submission_version', v_next_version,
    'discrepancy_messages', v_discrepancies
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Approve, Return for Correction, or Reject a Pending Submission RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_pending_submission(
  p_submission_id UUID,
  p_decision TEXT, -- 'approve' | 'return_for_correction' | 'reject'
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.result_submissions;
  v_cur public.current_accepted_results;
  v_enriched JSONB;
  v_next_ver INTEGER := 1;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can approve or return submitted results.';
  END IF;

  IF p_decision NOT IN ('approve', 'return_for_correction', 'reject') THEN
    RAISE EXCEPTION 'Invalid review decision.';
  END IF;

  SELECT * INTO v_sub FROM public.result_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND OR v_sub.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Pending submission not found or already reviewed.';
  END IF;

  IF p_decision IN ('return_for_correction', 'reject') THEN
    IF NULLIF(trim(COALESCE(p_review_note, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Please provide a clear reason when returning or rejecting a submission.';
    END IF;

    UPDATE public.result_submissions
    SET status = CASE WHEN p_decision = 'return_for_correction' THEN 'returned_for_correction' ELSE 'rejected' END,
        review_note = trim(p_review_note),
        reviewed_by = auth.uid(),
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = p_submission_id;

    INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
    VALUES (
      v_sub.environment,
      v_sub.submitted_by,
      CASE WHEN p_decision = 'return_for_correction' THEN 'Result Returned for Correction' ELSE 'Result Submission Rejected' END,
      trim(p_review_note),
      CASE WHEN p_decision = 'return_for_correction' THEN 'submission_returned' ELSE 'submission_rejected' END,
      v_sub.id
    );

    INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
    VALUES (
      v_sub.environment,
      auth.uid(),
      CASE WHEN p_decision = 'return_for_correction' THEN 'submission_returned_for_correction' ELSE 'submission_rejected' END,
      'result_submissions',
      v_sub.id,
      format('Administrator %s submission. Reason: %s', p_decision, trim(p_review_note)),
      jsonb_build_object('contest_id', v_sub.contest_id, 'area_council_id', v_sub.area_council_id, 'note', trim(p_review_note))
    );

    RETURN jsonb_build_object('status', CASE WHEN p_decision = 'return_for_correction' THEN 'returned_for_correction' ELSE 'rejected' END);
  END IF;

  -- Approve and publish atomically
  SELECT * INTO v_cur
  FROM public.current_accepted_results
  WHERE environment = v_sub.environment
    AND contest_id = v_sub.contest_id
    AND area_council_id = v_sub.area_council_id
  FOR UPDATE;

  IF FOUND AND v_cur.is_locked THEN
    RAISE EXCEPTION 'Cannot publish to an officially declared and locked result.';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'candidate_id', spv.candidate_id,
      'party_id', spv.party_id,
      'candidate_name', c.full_name,
      'running_mate_name', c.running_mate_name,
      'party_abbreviation', p.abbreviation,
      'party_name', p.name,
      'party_color', p.color_hex,
      'party_logo_url', p.logo_url,
      'ballot_order', p.ballot_order,
      'votes', spv.votes
    ) ORDER BY p.ballot_order
  ), '[]'::jsonb)
  INTO v_enriched
  FROM public.submission_party_votes spv
  JOIN public.candidates c ON c.id = spv.candidate_id
  JOIN public.political_parties p ON p.id = spv.party_id
  WHERE spv.submission_id = v_sub.id;

  IF v_cur.id IS NULL THEN
    v_next_ver := 1;
    INSERT INTO public.current_accepted_results (
      environment, contest_id, area_council_id, submission_id, current_version,
      reporting_status, registered_voters, accredited_voters, valid_votes,
      rejected_ballots, total_votes_cast, party_votes, published_at, updated_at
    )
    VALUES (
      v_sub.environment, v_sub.contest_id, v_sub.area_council_id, v_sub.id, v_next_ver,
      v_sub.reporting_status, v_sub.registered_voters, v_sub.accredited_voters, v_sub.manual_valid_votes,
      v_sub.rejected_ballots, v_sub.total_votes_cast, v_enriched, NOW(), NOW()
    );
  ELSE
    v_next_ver := v_cur.current_version + 1;

    UPDATE public.result_submissions
    SET status = 'superseded', updated_at = NOW()
    WHERE id = v_cur.submission_id AND status = 'accepted';

    UPDATE public.current_accepted_results
    SET submission_id = v_sub.id,
        current_version = v_next_ver,
        reporting_status = v_sub.reporting_status,
        registered_voters = v_sub.registered_voters,
        accredited_voters = v_sub.accredited_voters,
        valid_votes = v_sub.manual_valid_votes,
        rejected_ballots = v_sub.rejected_ballots,
        total_votes_cast = v_sub.total_votes_cast,
        party_votes = v_enriched,
        verified_by = NULL,
        verified_at = NULL,
        verified_version = NULL,
        published_at = NOW(),
        updated_at = NOW()
    WHERE id = v_cur.id;
  END IF;

  UPDATE public.result_submissions
  SET status = 'accepted',
      submission_version = v_next_ver,
      review_note = NULLIF(trim(COALESCE(p_review_note, '')), ''),
      reviewed_by = auth.uid(),
      reviewed_at = NOW(),
      updated_at = NOW()
  WHERE id = v_sub.id;

  INSERT INTO public.result_revisions (
    environment, contest_id, area_council_id, submission_id, version_number,
    reporting_status, registered_voters, accredited_voters, valid_votes,
    rejected_ballots, total_votes_cast, party_votes, change_type, recorded_by
  )
  VALUES (
    v_sub.environment, v_sub.contest_id, v_sub.area_council_id, v_sub.id, v_next_ver,
    v_sub.reporting_status, v_sub.registered_voters, v_sub.accredited_voters, v_sub.manual_valid_votes,
    v_sub.rejected_ballots, v_sub.total_votes_cast, v_enriched,
    CASE WHEN v_cur.id IS NULL THEN 'initial_submission' ELSE 'cumulative_update' END,
    auth.uid()
  );

  INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
  VALUES (
    v_sub.environment,
    v_sub.submitted_by,
    'Result Approved and Published',
    format('Your submitted result has been approved and published as version %s.', v_next_ver),
    'submission_approved',
    v_sub.id
  );

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    v_sub.environment,
    auth.uid(),
    'submission_approved',
    'result_submissions',
    v_sub.id,
    format('Approved and published submission as version %s (%s valid votes).', v_next_ver, v_sub.manual_valid_votes),
    jsonb_build_object('contest_id', v_sub.contest_id, 'area_council_id', v_sub.area_council_id, 'note', p_review_note)
  );

  RETURN jsonb_build_object('status', 'accepted', 'new_version', v_next_ver);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Dismiss Flagged Inconsistent Submission RPC (Fixes Admin RLS Bug)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dismiss_flagged_submission(
  p_submission_id UUID,
  p_reason TEXT DEFAULT 'Dismissed after discrepancy review'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.result_submissions;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can dismiss flagged submissions.';
  END IF;

  SELECT * INTO v_sub FROM public.result_submissions WHERE id = p_submission_id FOR UPDATE;
  IF NOT FOUND OR v_sub.status <> 'flagged_inconsistent' THEN
    RAISE EXCEPTION 'Flagged submission not found.';
  END IF;

  UPDATE public.result_submissions
  SET status = 'rejected',
      review_note = COALESCE(NULLIF(trim(p_reason), ''), 'Dismissed after discrepancy review'),
      reviewed_by = auth.uid(),
      reviewed_at = NOW(),
      updated_at = NOW()
  WHERE id = p_submission_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    v_sub.environment,
    auth.uid(),
    'flagged_submission_dismissed',
    'result_submissions',
    v_sub.id,
    'Dismissed flagged inconsistent submission.',
    jsonb_build_object('reason', p_reason)
  );

  RETURN jsonb_build_object('status', 'rejected');
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Seed Fictional Practice Election Results RPC (STRICTLY environment='demo')
--    Allows administrators to simulate a full election in Practice Mode
--    without touching any live 2027 production records.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seed_demo_practice_results()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_pres_id UUID;
  v_sen_id UUID;
  v_hor1_id UUID;
  v_hor2_id UUID;
  v_council RECORD;
  v_cands JSONB;
  v_v1 INTEGER;
  v_v2 INTEGER;
  v_v3 INTEGER;
  v_v4 INTEGER;
  v_valid INTEGER;
  v_rej INTEGER;
  v_cast INTEGER;
  v_acc INTEGER;
  v_reg INTEGER;
  v_seeded INTEGER := 0;
BEGIN
  IF v_user_id IS NULL OR NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can load sample Practice Mode results.';
  END IF;

  -- Clear any prior demo results first (STRICTLY demo only)
  PERFORM public.reset_demo_environment();

  SELECT id INTO v_pres_id FROM public.electoral_contests WHERE environment = 'demo' AND category = 'presidential' LIMIT 1;
  SELECT id INTO v_sen_id FROM public.electoral_contests WHERE environment = 'demo' AND category = 'senatorial' LIMIT 1;
  SELECT id INTO v_hor1_id FROM public.electoral_contests WHERE environment = 'demo' AND category = 'house_of_reps' AND title ILIKE '%AMAC%' LIMIT 1;
  SELECT id INTO v_hor2_id FROM public.electoral_contests WHERE environment = 'demo' AND category = 'house_of_reps' AND title ILIKE '%Abaji%' LIMIT 1;

  IF v_pres_id IS NULL THEN
    RAISE EXCEPTION 'Practice Mode contests are not seeded yet. Please run Migration 004 first.';
  END IF;

  -- Seed Presidential fictional results across 5 of 6 councils (leaving Kwali awaiting for realism)
  FOR v_council IN
    SELECT ac.id, ac.code, COALESCE(rv.registered_voters, 120000) AS reg_voters
    FROM public.area_councils ac
    LEFT JOIN public.registered_voter_statistics rv
      ON rv.area_council_id = ac.id AND rv.environment = 'demo'
    WHERE ac.code IN ('AMAC', 'BWARI', 'GWAGWALADA', 'KUJE', 'ABAJI')
  LOOP
    v_reg := v_council.reg_voters;
    v_v1 := CASE v_council.code WHEN 'AMAC' THEN 74200 WHEN 'BWARI' THEN 38400 WHEN 'GWAGWALADA' THEN 29500 WHEN 'KUJE' THEN 22100 ELSE 16800 END;
    v_v2 := CASE v_council.code WHEN 'AMAC' THEN 68900 WHEN 'BWARI' THEN 41200 WHEN 'GWAGWALADA' THEN 26800 WHEN 'KUJE' THEN 24300 ELSE 14200 END;
    v_v3 := CASE v_council.code WHEN 'AMAC' THEN 31400 WHEN 'BWARI' THEN 14900 WHEN 'GWAGWALADA' THEN 15100 WHEN 'KUJE' THEN 9800 ELSE 7900 END;
    v_v4 := CASE v_council.code WHEN 'AMAC' THEN 12500 WHEN 'BWARI' THEN 6200 WHEN 'GWAGWALADA' THEN 5400 WHEN 'KUJE' THEN 4100 ELSE 3100 END;
    v_valid := v_v1 + v_v2 + v_v3 + v_v4;
    v_rej := GREATEST(300, (v_valid / 45));
    v_cast := v_valid + v_rej;
    v_acc := LEAST(v_reg, v_cast + 650);

    SELECT jsonb_agg(
      jsonb_build_object(
        'candidate_id', c.id,
        'party_id', c.party_id,
        'votes', CASE p.ballot_order WHEN 1 THEN v_v1 WHEN 2 THEN v_v2 WHEN 3 THEN v_v3 ELSE v_v4 END
      ) ORDER BY p.ballot_order
    ) INTO v_cands
    FROM public.candidates c
    JOIN public.political_parties p ON p.id = c.party_id
    WHERE c.environment = 'demo' AND c.contest_id = v_pres_id AND c.is_active = TRUE AND c.is_eligible = TRUE;

    PERFORM public.submit_election_result(
      'demo',
      gen_random_uuid(),
      v_pres_id,
      v_council.id,
      0,
      CASE WHEN v_council.code IN ('AMAC', 'BWARI', 'GWAGWALADA') THEN 'complete' ELSE 'partial' END,
      v_reg,
      v_acc,
      v_valid,
      v_rej,
      v_cast,
      v_cands,
      NULL,
      'All Wards (Area Council Collation)',
      'Area Council Collation Centre [PRACTICE]',
      NULL
    );
    v_seeded := v_seeded + 1;
  END LOOP;

  -- Seed Senatorial fictional results for AMAC, Bwari, Gwagwalada
  IF v_sen_id IS NOT NULL THEN
    FOR v_council IN
      SELECT ac.id, ac.code, COALESCE(rv.registered_voters, 120000) AS reg_voters
      FROM public.area_councils ac
      LEFT JOIN public.registered_voter_statistics rv
        ON rv.area_council_id = ac.id AND rv.environment = 'demo'
      WHERE ac.code IN ('AMAC', 'BWARI', 'GWAGWALADA')
    LOOP
      v_reg := v_council.reg_voters;
      v_v1 := CASE v_council.code WHEN 'AMAC' THEN 65400 WHEN 'BWARI' THEN 36900 ELSE 28200 END;
      v_v2 := CASE v_council.code WHEN 'AMAC' THEN 71200 WHEN 'BWARI' THEN 34100 ELSE 27600 END;
      v_v3 := CASE v_council.code WHEN 'AMAC' THEN 24800 WHEN 'BWARI' THEN 12400 ELSE 11300 END;
      v_v4 := CASE v_council.code WHEN 'AMAC' THEN 9400 WHEN 'BWARI' THEN 4800 ELSE 3900 END;
      v_valid := v_v1 + v_v2 + v_v3 + v_v4;
      v_rej := GREATEST(250, (v_valid / 50));
      v_cast := v_valid + v_rej;
      v_acc := LEAST(v_reg, v_cast + 500);

      SELECT jsonb_agg(
        jsonb_build_object(
          'candidate_id', c.id,
          'party_id', c.party_id,
          'votes', CASE p.ballot_order WHEN 1 THEN v_v1 WHEN 2 THEN v_v2 WHEN 3 THEN v_v3 ELSE v_v4 END
        ) ORDER BY p.ballot_order
      ) INTO v_cands
      FROM public.candidates c
      JOIN public.political_parties p ON p.id = c.party_id
      WHERE c.environment = 'demo' AND c.contest_id = v_sen_id AND c.is_active = TRUE AND c.is_eligible = TRUE;

      PERFORM public.submit_election_result(
        'demo',
        gen_random_uuid(),
        v_sen_id,
        v_council.id,
        0,
        'complete',
        v_reg,
        v_acc,
        v_valid,
        v_rej,
        v_cast,
        v_cands,
        NULL,
        'All Wards (Area Council Collation)',
        'Area Council Collation Centre [PRACTICE]',
        NULL
      );
      v_seeded := v_seeded + 1;
    END LOOP;
  END IF;

  -- Seed House of Representatives (AMAC/Bwari) fictional results
  IF v_hor1_id IS NOT NULL THEN
    FOR v_council IN
      SELECT ac.id, ac.code, COALESCE(rv.registered_voters, 200000) AS reg_voters
      FROM public.area_councils ac
      LEFT JOIN public.registered_voter_statistics rv
        ON rv.area_council_id = ac.id AND rv.environment = 'demo'
      WHERE ac.code IN ('AMAC', 'BWARI')
    LOOP
      v_reg := v_council.reg_voters;
      v_v1 := CASE v_council.code WHEN 'AMAC' THEN 78300 ELSE 39200 END;
      v_v2 := CASE v_council.code WHEN 'AMAC' THEN 62100 ELSE 42700 END;
      v_v3 := CASE v_council.code WHEN 'AMAC' THEN 27400 ELSE 13800 END;
      v_valid := v_v1 + v_v2 + v_v3;
      v_rej := 3100;
      v_cast := v_valid + v_rej;
      v_acc := LEAST(v_reg, v_cast + 450);

      SELECT jsonb_agg(
        jsonb_build_object(
          'candidate_id', c.id,
          'party_id', c.party_id,
          'votes', CASE p.ballot_order WHEN 1 THEN v_v1 WHEN 2 THEN v_v2 ELSE v_v3 END
        ) ORDER BY p.ballot_order
      ) INTO v_cands
      FROM public.candidates c
      JOIN public.political_parties p ON p.id = c.party_id
      WHERE c.environment = 'demo' AND c.contest_id = v_hor1_id AND c.is_active = TRUE AND c.is_eligible = TRUE;

      PERFORM public.submit_election_result(
        'demo',
        gen_random_uuid(),
        v_hor1_id,
        v_council.id,
        0,
        'complete',
        v_reg,
        v_acc,
        v_valid,
        v_rej,
        v_cast,
        v_cands,
        NULL,
        'All Wards (Area Council Collation)',
        'Area Council Collation Centre [PRACTICE]',
        NULL
      );
      v_seeded := v_seeded + 1;
    END LOOP;
  END IF;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, summary)
  VALUES ('demo', v_user_id, 'demo_practice_results_seeded', 'system', format('Loaded %s fictional Practice Mode result sheets.', v_seeded));

  RETURN jsonb_build_object('seeded_count', v_seeded, 'environment', 'demo');
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Grants & Expanded Realtime Publication
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.submit_election_result(TEXT, UUID, UUID, UUID, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_pending_submission(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dismiss_flagged_submission(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.seed_demo_practice_results() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.submit_election_result(TEXT, UUID, UUID, UUID, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_pending_submission(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dismiss_flagged_submission(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.seed_demo_practice_results() TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.political_parties; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.candidates; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.registered_voter_statistics; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.application_settings; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.result_submissions; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

UPDATE public.elections
SET
  election_date = DATE '2027-01-16',
  live_start_at = TIMESTAMPTZ '2027-01-16 08:00:00+01',
  updated_at = NOW()
WHERE election_year = 2027
  AND (election_date IS NULL OR live_start_at IS NULL);

NOTIFY pgrst, 'reload schema';
