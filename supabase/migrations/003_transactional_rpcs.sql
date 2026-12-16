-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 003: Transactional Database RPC Functions
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: Sanitise public incident text (strip emails / phone numbers)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sanitise_public_text(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    regexp_replace(
      COALESCE(p_text, ''),
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',
      '[redacted-email]',
      'g'
    ),
    '(\+?\d[\d\s-]{8,16}\d)',
    '[redacted-phone]',
    'g'
  );
$$;

-- ----------------------------------------------------------------------------
-- 1. Transactional Cumulative Result Submission RPC
--    Handles all 10 validation checks, idempotency, conflict detection,
--    downward correction queueing, and atomic replacement of current totals.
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
  p_party_votes JSONB, -- [{"candidate_id": uuid, "party_id": uuid, "votes": int}]
  p_correction_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_existing_dup public.result_submissions;
  v_contest public.electoral_contests;
  v_current public.current_accepted_results;
  v_discrepancies JSONB := '[]'::jsonb;
  v_calc_valid INTEGER := 0;
  v_vote_item JSONB;
  v_cand_id UUID;
  v_party_id UUID;
  v_votes INTEGER;
  v_cand_valid BOOLEAN;
  v_is_consistent BOOLEAN := TRUE;
  v_is_downward BOOLEAN := FALSE;
  v_next_version INTEGER := 1;
  v_status TEXT := 'accepted';
  v_submission_id UUID;
  v_enriched_votes JSONB := '[]'::jsonb;
  v_party_rec RECORD;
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

  -- 7. Automatic Numerical Discrepancy Checks (Never silently modify figures!)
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

    -- Check downward movement in cumulative figures
    IF p_manual_valid_votes < v_current.valid_votes
       OR p_total_votes_cast < v_current.total_votes_cast
       OR p_accredited_voters < v_current.accredited_voters THEN
      v_is_downward := TRUE;
    ELSE
      -- Check if any individual candidate vote decreased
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

  -- Determine submission outcome (Priority: Inconsistent -> Conflict -> Downward Correction -> Accepted)
  IF NOT v_is_consistent THEN
    v_status := 'flagged_inconsistent';
  ELSIF v_current.id IS NOT NULL AND p_base_version <> v_current.current_version THEN
    v_status := 'conflict_pending';
  ELSIF v_is_downward THEN
    IF NULLIF(trim(COALESCE(p_correction_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Downward cumulative correction detected: A mandatory correction reason is required.';
    END IF;
    v_status := 'pending_correction_approval';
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
    NOW()
  )
  RETURNING id INTO v_submission_id;

  -- Insert individual candidate vote rows
  INSERT INTO public.submission_party_votes (submission_id, candidate_id, party_id, votes)
  SELECT
    v_submission_id,
    (item->>'candidate_id')::UUID,
    (item->>'party_id')::UUID,
    (item->>'votes')::INTEGER
  FROM jsonb_array_elements(COALESCE(p_party_votes, '[]'::jsonb)) AS item;

  -- 10. Branch side effects by outcome
  IF v_status = 'accepted' THEN
    -- REPLACE previous cumulative accepted result (NEVER add!)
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
      -- Clear verification on replacement (never auto-inherit verification!)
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

    -- Notify administrators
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

  -- Append-only Audit Log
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
-- 2. Super Administrator Result Verification RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_current_result(
  p_current_result_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rec public.current_accepted_results;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a Super Administrator can verify submitted results.';
  END IF;

  SELECT * INTO v_rec
  FROM public.current_accepted_results
  WHERE id = p_current_result_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Accepted result record not found.';
  END IF;

  UPDATE public.current_accepted_results
  SET verified_by = auth.uid(),
      verified_at = NOW(),
      verified_version = current_version,
      updated_at = NOW()
  WHERE id = p_current_result_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    v_rec.environment, auth.uid(), 'result_verified', 'current_accepted_results', v_rec.id,
    format('Super Administrator verified accepted result version %s.', v_rec.current_version),
    jsonb_build_object('verified_version', v_rec.current_version, 'note', p_note)
  );

  RETURN jsonb_build_object('verified', TRUE, 'verified_version', v_rec.current_version, 'verified_at', NOW());
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Approve or Reject Downward Correction Request RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.review_correction_request(
  p_correction_id UUID,
  p_approve BOOLEAN,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.correction_requests;
  v_sub public.result_submissions;
  v_cur public.current_accepted_results;
  v_enriched JSONB;
  v_next_ver INTEGER;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can review downward corrections.';
  END IF;

  SELECT * INTO v_req FROM public.correction_requests WHERE id = p_correction_id FOR UPDATE;
  IF NOT FOUND OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending correction request not found.';
  END IF;

  SELECT * INTO v_sub FROM public.result_submissions WHERE id = v_req.proposed_submission_id FOR UPDATE;
  SELECT * INTO v_cur FROM public.current_accepted_results
  WHERE environment = v_req.environment AND contest_id = v_req.contest_id AND area_council_id = v_req.area_council_id
  FOR UPDATE;

  IF v_cur.is_locked THEN
    RAISE EXCEPTION 'Cannot apply correction to an officially declared and locked result.';
  END IF;

  IF NOT p_approve THEN
    UPDATE public.correction_requests
    SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = NOW(), review_note = p_review_note
    WHERE id = p_correction_id;

    UPDATE public.result_submissions SET status = 'rejected', updated_at = NOW() WHERE id = v_sub.id;

    INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
    VALUES (v_req.environment, v_sub.submitted_by, 'Correction Request Rejected',
      COALESCE(p_review_note, 'Your downward correction request was rejected by an administrator.'), 'correction_rejected', v_sub.id);

    INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
    VALUES (v_req.environment, auth.uid(), 'correction_rejected', 'correction_requests', p_correction_id,
      'Rejected downward correction request.', jsonb_build_object('note', p_review_note));

    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  -- Build enriched votes snapshot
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

  v_next_ver := v_cur.current_version + 1;

  UPDATE public.result_submissions SET status = 'superseded', updated_at = NOW() WHERE id = v_cur.submission_id;
  UPDATE public.result_submissions SET status = 'accepted', submission_version = v_next_ver, updated_at = NOW() WHERE id = v_sub.id;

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

  INSERT INTO public.result_revisions (
    environment, contest_id, area_council_id, submission_id, version_number,
    reporting_status, registered_voters, accredited_voters, valid_votes,
    rejected_ballots, total_votes_cast, party_votes, change_type, recorded_by
  )
  VALUES (
    v_req.environment, v_req.contest_id, v_req.area_council_id, v_sub.id, v_next_ver,
    v_sub.reporting_status, v_sub.registered_voters, v_sub.accredited_voters, v_sub.manual_valid_votes,
    v_sub.rejected_ballots, v_sub.total_votes_cast, v_enriched, 'approved_correction', auth.uid()
  );

  UPDATE public.correction_requests
  SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = NOW(), review_note = p_review_note
  WHERE id = p_correction_id;

  INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
  VALUES (v_req.environment, v_sub.submitted_by, 'Correction Request Approved',
    'Your downward correction has been approved and published.', 'correction_approved', v_sub.id);

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (v_req.environment, auth.uid(), 'correction_approved', 'correction_requests', p_correction_id,
    format('Approved downward correction to version %s.', v_next_ver), jsonb_build_object('note', p_review_note));

  RETURN jsonb_build_object('status', 'approved', 'new_version', v_next_ver);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Resolve Conflicting Submissions RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_result_conflict(
  p_conflict_id UUID,
  p_resolution TEXT, -- 'accept_incoming' | 'retain_existing'
  p_resolution_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conf public.result_conflicts;
  v_inc public.result_submissions;
  v_cur public.current_accepted_results;
  v_enriched JSONB;
  v_next_ver INTEGER;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can resolve result conflicts.';
  END IF;

  IF p_resolution NOT IN ('accept_incoming', 'retain_existing') THEN
    RAISE EXCEPTION 'Invalid conflict resolution choice.';
  END IF;

  SELECT * INTO v_conf FROM public.result_conflicts WHERE id = p_conflict_id FOR UPDATE;
  IF NOT FOUND OR v_conf.status <> 'open' THEN
    RAISE EXCEPTION 'Open result conflict not found.';
  END IF;

  SELECT * INTO v_inc FROM public.result_submissions WHERE id = v_conf.incoming_submission_id FOR UPDATE;
  SELECT * INTO v_cur FROM public.current_accepted_results
  WHERE environment = v_conf.environment AND contest_id = v_conf.contest_id AND area_council_id = v_conf.area_council_id
  FOR UPDATE;

  IF v_cur.is_locked THEN
    RAISE EXCEPTION 'Cannot resolve conflict on an officially declared and locked result.';
  END IF;

  IF p_resolution = 'retain_existing' THEN
    UPDATE public.result_conflicts
    SET status = 'resolved_retain_existing', resolved_by = auth.uid(), resolved_at = NOW(), resolution_note = p_resolution_note
    WHERE id = p_conflict_id;

    UPDATE public.result_submissions SET status = 'rejected', updated_at = NOW() WHERE id = v_inc.id;

    INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
    VALUES (v_conf.environment, auth.uid(), 'conflict_resolved_retain_existing', 'result_conflicts', p_conflict_id,
      'Resolved conflict by retaining existing accepted result.', jsonb_build_object('note', p_resolution_note));

    RETURN jsonb_build_object('status', 'resolved_retain_existing');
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
  WHERE spv.submission_id = v_inc.id;

  v_next_ver := v_cur.current_version + 1;

  UPDATE public.result_submissions SET status = 'superseded', updated_at = NOW() WHERE id = v_cur.submission_id;
  UPDATE public.result_submissions SET status = 'accepted', submission_version = v_next_ver, updated_at = NOW() WHERE id = v_inc.id;

  UPDATE public.current_accepted_results
  SET submission_id = v_inc.id,
      current_version = v_next_ver,
      reporting_status = v_inc.reporting_status,
      registered_voters = v_inc.registered_voters,
      accredited_voters = v_inc.accredited_voters,
      valid_votes = v_inc.manual_valid_votes,
      rejected_ballots = v_inc.rejected_ballots,
      total_votes_cast = v_inc.total_votes_cast,
      party_votes = v_enriched,
      verified_by = NULL,
      verified_at = NULL,
      verified_version = NULL,
      published_at = NOW(),
      updated_at = NOW()
  WHERE id = v_cur.id;

  INSERT INTO public.result_revisions (
    environment, contest_id, area_council_id, submission_id, version_number,
    reporting_status, registered_voters, accredited_voters, valid_votes,
    rejected_ballots, total_votes_cast, party_votes, change_type, recorded_by
  )
  VALUES (
    v_conf.environment, v_conf.contest_id, v_conf.area_council_id, v_inc.id, v_next_ver,
    v_inc.reporting_status, v_inc.registered_voters, v_inc.accredited_voters, v_inc.manual_valid_votes,
    v_inc.rejected_ballots, v_inc.total_votes_cast, v_enriched, 'conflict_resolution', auth.uid()
  );

  UPDATE public.result_conflicts
  SET status = 'resolved_accept_incoming', resolved_by = auth.uid(), resolved_at = NOW(), resolution_note = p_resolution_note
  WHERE id = p_conflict_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (v_conf.environment, auth.uid(), 'conflict_resolved_accept_incoming', 'result_conflicts', p_conflict_id,
    format('Resolved conflict by accepting incoming submission as version %s.', v_next_ver), jsonb_build_object('note', p_resolution_note));

  RETURN jsonb_build_object('status', 'resolved_accept_incoming', 'new_version', v_next_ver);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Record Official Declaration & Lock Results RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_official_declaration(
  p_environment TEXT,
  p_contest_id UUID,
  p_declared_winner_candidate_id UUID,
  p_declared_figures JSONB,
  p_declaration_time TIMESTAMPTZ,
  p_source_reference TEXT,
  p_area_council_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decl_id UUID;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can record official declarations.';
  END IF;

  IF NULLIF(trim(COALESCE(p_source_reference, '')), '') IS NULL THEN
    RAISE EXCEPTION 'An official source reference is required.';
  END IF;

  -- Deactivate any prior active declaration for same scope
  UPDATE public.official_declarations
  SET is_active = FALSE, updated_at = NOW()
  WHERE environment = p_environment
    AND contest_id = p_contest_id
    AND (p_area_council_id IS NULL OR area_council_id = p_area_council_id)
    AND is_active = TRUE;

  INSERT INTO public.official_declarations (
    environment, contest_id, area_council_id, declared_winner_candidate_id,
    declared_figures, declaration_time, source_reference, declared_by, is_active
  )
  VALUES (
    p_environment, p_contest_id, p_area_council_id, p_declared_winner_candidate_id,
    COALESCE(p_declared_figures, '{}'::jsonb), p_declaration_time, trim(p_source_reference), auth.uid(), TRUE
  )
  RETURNING id INTO v_decl_id;

  -- Lock current accepted results for this contest (and council if scoped)
  UPDATE public.current_accepted_results
  SET is_locked = TRUE,
      locked_declaration_id = v_decl_id,
      reporting_status = 'officially_declared',
      updated_at = NOW()
  WHERE environment = p_environment
    AND contest_id = p_contest_id
    AND (p_area_council_id IS NULL OR area_council_id = p_area_council_id);

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    p_environment, auth.uid(), 'official_declaration_recorded', 'official_declarations', v_decl_id,
    format('Official declaration recorded and results locked (Source: %s).', trim(p_source_reference)),
    jsonb_build_object('contest_id', p_contest_id, 'area_council_id', p_area_council_id, 'declaration_time', p_declaration_time)
  );

  RETURN jsonb_build_object('declaration_id', v_decl_id, 'locked', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Reopen Officially Declared Result (SUPER ADMINISTRATOR ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reopen_official_declaration(
  p_declaration_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decl public.official_declarations;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a Super Administrator can reopen officially declared results.';
  END IF;

  IF NULLIF(trim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A mandatory reason is required to reopen an officially declared result.';
  END IF;

  SELECT * INTO v_decl FROM public.official_declarations WHERE id = p_declaration_id FOR UPDATE;
  IF NOT FOUND OR NOT v_decl.is_active THEN
    RAISE EXCEPTION 'Active official declaration not found.';
  END IF;

  UPDATE public.official_declarations
  SET is_active = FALSE,
      reopened_by = auth.uid(),
      reopened_at = NOW(),
      reopen_reason = trim(p_reason),
      updated_at = NOW()
  WHERE id = p_declaration_id;

  UPDATE public.current_accepted_results
  SET is_locked = FALSE,
      locked_declaration_id = NULL,
      reporting_status = 'complete',
      updated_at = NOW()
  WHERE locked_declaration_id = p_declaration_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    v_decl.environment, auth.uid(), 'official_declaration_reopened', 'official_declarations', p_declaration_id,
    format('Super Administrator reopened officially declared result. Reason: %s', trim(p_reason)),
    jsonb_build_object('contest_id', v_decl.contest_id, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object('reopened', TRUE, 'declaration_id', p_declaration_id);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Activate Backup Officer RPC (Primary Officer for council OR Admin+)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.activate_backup_officer(
  p_environment TEXT,
  p_backup_officer_id UUID,
  p_area_council_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_primary BOOLEAN;
  v_act_id UUID;
BEGIN
  IF NOT public.is_approved_staff() THEN
    RAISE EXCEPTION 'Unauthorised.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.officer_assignments
    WHERE environment = p_environment
      AND user_id = auth.uid()
      AND area_council_id = p_area_council_id
      AND assignment_type = 'primary'
      AND is_active = TRUE
  ) INTO v_is_primary;

  IF NOT (public.is_admin_or_above() OR v_is_primary) THEN
    RAISE EXCEPTION 'Only an Administrator or the assigned Primary Officer for this council can activate a backup officer.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.officer_assignments
    WHERE environment = p_environment
      AND user_id = p_backup_officer_id
      AND area_council_id = p_area_council_id
      AND assignment_type = 'backup'
      AND is_active = TRUE
  ) THEN
    RAISE EXCEPTION 'Target user is not assigned as a backup officer for this area council.';
  END IF;

  INSERT INTO public.backup_officer_activations (
    environment, backup_officer_id, area_council_id, activated_by, reason, is_active
  )
  VALUES (
    p_environment, p_backup_officer_id, p_area_council_id, auth.uid(),
    COALESCE(NULLIF(trim(p_reason), ''), 'Operational backup activation'), TRUE
  )
  RETURNING id INTO v_act_id;

  INSERT INTO public.notifications (environment, recipient_user_id, title, message, event_type, related_entity_id)
  VALUES (p_environment, p_backup_officer_id, 'Backup Officer Access Activated',
    'You have been activated to submit results for your assigned Area Council.', 'backup_activated', v_act_id);

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (p_environment, auth.uid(), 'backup_officer_activated', 'backup_officer_activations', v_act_id,
    'Activated backup officer for area council.', jsonb_build_object('backup_officer_id', p_backup_officer_id, 'area_council_id', p_area_council_id));

  RETURN jsonb_build_object('activation_id', v_act_id, 'is_active', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Staff Account Governance & Permission Overrides (Anti-Escalation)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_staff_account(
  p_target_user_id UUID,
  p_role_code TEXT,
  p_approval_status TEXT,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT := public.get_my_active_role();
  v_target public.user_profiles;
BEGIN
  IF v_caller_role NOT IN ('super_admin', 'admin') THEN
    RAISE EXCEPTION 'Unauthorised: Admin privileges required.';
  END IF;

  SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  -- Prevent Administrators from promoting to or modifying Super Administrators
  IF v_caller_role = 'admin' AND (v_target.role_code = 'super_admin' OR p_role_code = 'super_admin') THEN
    RAISE EXCEPTION 'Privilege escalation blocked: Only a Super Administrator can manage Super Administrator accounts.';
  END IF;

  UPDATE public.user_profiles
  SET role_code = p_role_code,
      approval_status = p_approval_status,
      is_active = p_is_active,
      approved_by = CASE WHEN p_approval_status = 'approved' THEN auth.uid() ELSE approved_by END,
      approved_at = CASE WHEN p_approval_status = 'approved' AND approved_at IS NULL THEN NOW() ELSE approved_at END,
      deactivated_by = CASE WHEN p_is_active = FALSE THEN auth.uid() ELSE NULL END,
      deactivated_at = CASE WHEN p_is_active = FALSE THEN NOW() ELSE NULL END,
      updated_at = NOW()
  WHERE id = p_target_user_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    'production', auth.uid(), 'staff_account_updated', 'user_profiles', p_target_user_id,
    format('Updated staff account (%s): role=%s, approval=%s, active=%s.', v_target.email, p_role_code, p_approval_status, p_is_active),
    jsonb_build_object('role_code', p_role_code, 'approval_status', p_approval_status, 'is_active', p_is_active)
  );

  RETURN jsonb_build_object('updated', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_user_permission_override(
  p_target_user_id UUID,
  p_permission_key TEXT,
  p_is_granted BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT := public.get_my_active_role();
  v_perm public.permission_definitions;
  v_target public.user_profiles;
BEGIN
  IF v_caller_role NOT IN ('super_admin', 'admin') THEN
    RAISE EXCEPTION 'Unauthorised.';
  END IF;

  SELECT * INTO v_perm FROM public.permission_definitions WHERE key = p_permission_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown permission key.';
  END IF;

  SELECT * INTO v_target FROM public.user_profiles WHERE id = p_target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  IF v_perm.super_admin_only THEN
    RAISE EXCEPTION 'Privilege escalation blocked: Super-Administrator-only permissions cannot be delegated via overrides.';
  END IF;

  IF v_caller_role = 'admin' AND v_target.role_code = 'super_admin' THEN
    RAISE EXCEPTION 'Administrators cannot modify Super Administrator permissions.';
  END IF;

  INSERT INTO public.user_permission_overrides (user_id, permission_key, is_granted, reason, granted_by)
  VALUES (p_target_user_id, p_permission_key, p_is_granted, p_reason, auth.uid())
  ON CONFLICT (user_id, permission_key)
  DO UPDATE SET is_granted = EXCLUDED.is_granted, reason = EXCLUDED.reason, granted_by = auth.uid(), updated_at = NOW();

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary, metadata)
  VALUES (
    'production', auth.uid(), 'permission_override_updated', 'user_permission_overrides', p_target_user_id,
    format('Set permission override %s = %s for user %s.', p_permission_key, p_is_granted, v_target.email),
    jsonb_build_object('permission_key', p_permission_key, 'is_granted', p_is_granted)
  );

  RETURN jsonb_build_object('updated', TRUE);
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Super Administrator Application-Data Backup Export (Zero Secrets/Passwords)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.export_application_backup()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_schema_ver TEXT;
  v_backup JSONB;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a Super Administrator can export application database backups.';
  END IF;

  SELECT schema_version INTO v_schema_ver FROM public.application_settings WHERE id = 1;

  v_backup := jsonb_build_object(
    'backup_type', 'application_data_export',
    'notice', 'Application-level logical export (not a managed point-in-time PostgreSQL WAL backup). Excludes authentication passwords, tokens, and private keys.',
    'schema_version', COALESCE(v_schema_ver, '1.0.0'),
    'exported_at', NOW(),
    'exported_by', auth.uid(),
    'tables', jsonb_build_object(
      'area_councils', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.area_councils t), '[]'::jsonb),
      'elections', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.elections t WHERE environment = 'production'), '[]'::jsonb),
      'constituencies', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.constituencies t WHERE environment = 'production'), '[]'::jsonb),
      'electoral_contests', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.electoral_contests t WHERE environment = 'production'), '[]'::jsonb),
      'contest_geographical_assignments', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.contest_geographical_assignments t WHERE environment = 'production'), '[]'::jsonb),
      'political_parties', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.political_parties t WHERE environment = 'production'), '[]'::jsonb),
      'candidates', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.candidates t WHERE environment = 'production'), '[]'::jsonb),
      'registered_voter_statistics', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.registered_voter_statistics t WHERE environment = 'production'), '[]'::jsonb),
      'result_submissions', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.result_submissions t WHERE environment = 'production'), '[]'::jsonb),
      'submission_party_votes', COALESCE((
        SELECT jsonb_agg(row_to_json(spv))
        FROM public.submission_party_votes spv
        JOIN public.result_submissions rs ON rs.id = spv.submission_id
        WHERE rs.environment = 'production'
      ), '[]'::jsonb),
      'current_accepted_results', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.current_accepted_results t WHERE environment = 'production'), '[]'::jsonb),
      'result_revisions', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.result_revisions t WHERE environment = 'production'), '[]'::jsonb),
      'result_conflicts', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.result_conflicts t WHERE environment = 'production'), '[]'::jsonb),
      'correction_requests', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.correction_requests t WHERE environment = 'production'), '[]'::jsonb),
      'official_declarations', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.official_declarations t WHERE environment = 'production'), '[]'::jsonb),
      'incident_reports', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.incident_reports t WHERE environment = 'production'), '[]'::jsonb),
      'audit_logs', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.audit_logs t WHERE environment = 'production'), '[]'::jsonb),
      'application_settings', COALESCE((SELECT jsonb_agg(row_to_json(t)) FROM public.application_settings t), '[]'::jsonb)
    )
  );

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, summary)
  VALUES ('production', auth.uid(), 'application_backup_exported', 'system', 'Super Administrator exported application-level database backup.');

  RETURN v_backup;
END;
$$;

-- ----------------------------------------------------------------------------
-- 10. Reset Isolated Demo Environment (Strictly Demo-Only)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reset_demo_environment()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators or Super Administrators can reset Demo Mode data.';
  END IF;

  -- Strictly scoped to environment = 'demo' (production triggers also enforce immutability)
  DELETE FROM public.notifications WHERE environment = 'demo';
  DELETE FROM public.incident_reports WHERE environment = 'demo';
  DELETE FROM public.result_conflicts WHERE environment = 'demo';
  DELETE FROM public.correction_requests WHERE environment = 'demo';
  DELETE FROM public.result_revisions WHERE environment = 'demo';
  DELETE FROM public.current_accepted_results WHERE environment = 'demo';
  DELETE FROM public.official_declarations WHERE environment = 'demo';
  DELETE FROM public.result_submissions WHERE environment = 'demo';
  DELETE FROM public.audit_logs WHERE environment = 'demo';

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, summary)
  VALUES ('demo', auth.uid(), 'demo_environment_reset', 'system', 'Reset isolated Demo Mode submissions, declarations, and incidents.');

  RETURN jsonb_build_object('reset', TRUE, 'environment', 'demo', 'reset_at', NOW());
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. Delete Demo / Test Submission Record (Production Strictly Blocked)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_demo_submission(p_submission_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub public.result_submissions;
BEGIN
  IF NOT public.is_admin_or_above() THEN
    RAISE EXCEPTION 'Only Administrators can delete test/demo data.';
  END IF;

  SELECT * INTO v_sub FROM public.result_submissions WHERE id = p_submission_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.';
  END IF;

  IF v_sub.environment <> 'demo' THEN
    RAISE EXCEPTION 'Production election records can never be permanently deleted.';
  END IF;

  DELETE FROM public.result_conflicts WHERE existing_submission_id = p_submission_id OR incoming_submission_id = p_submission_id;
  DELETE FROM public.correction_requests WHERE previous_submission_id = p_submission_id OR proposed_submission_id = p_submission_id;
  DELETE FROM public.result_revisions WHERE submission_id = p_submission_id;
  DELETE FROM public.current_accepted_results WHERE submission_id = p_submission_id;
  DELETE FROM public.result_submissions WHERE id = p_submission_id AND environment = 'demo';

  RETURN jsonb_build_object('deleted', TRUE, 'submission_id', p_submission_id);
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. Submit Incident Report RPC (Sanitises Public Description)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_incident_report(
  p_environment TEXT,
  p_area_council_id UUID,
  p_category TEXT,
  p_description TEXT,
  p_contest_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_clean TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_approved_staff() THEN
    RAISE EXCEPTION 'Unauthorised.';
  END IF;

  IF NOT public.can_submit_for_council(p_environment, p_area_council_id) THEN
    RAISE EXCEPTION 'You are not authorised to report incidents for this area council.';
  END IF;

  IF NULLIF(trim(COALESCE(p_description, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Incident description is required.';
  END IF;

  v_clean := public.sanitise_public_text(trim(p_description));

  INSERT INTO public.incident_reports (
    environment, area_council_id, contest_id, category,
    description, sanitised_public_description,
    confirmation_status, is_published, reported_by
  )
  VALUES (
    p_environment, p_area_council_id, p_contest_id, trim(p_category),
    trim(p_description), v_clean,
    'reported', TRUE, auth.uid()
  )
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (environment, actor_user_id, action, entity_type, entity_id, summary)
  VALUES (p_environment, auth.uid(), 'incident_reported', 'incident_reports', v_id,
    format('Reported incident (%s) for area council.', trim(p_category)));

  RETURN jsonb_build_object('incident_id', v_id, 'confirmation_status', 'reported');
END;
$$;

-- ----------------------------------------------------------------------------
-- 13. Explicit Least-Privilege Function Execute Grants (Staff Only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.sanitise_public_text(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_election_result(TEXT, UUID, UUID, UUID, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_current_result(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_correction_request(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_result_conflict(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_official_declaration(TEXT, UUID, UUID, JSONB, TIMESTAMPTZ, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reopen_official_declaration(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.activate_backup_officer(TEXT, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_staff_account(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_user_permission_override(UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.export_application_backup() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reset_demo_environment() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_demo_submission(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_incident_report(TEXT, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.sanitise_public_text(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_election_result(TEXT, UUID, UUID, UUID, INTEGER, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_current_result(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_correction_request(UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_result_conflict(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_official_declaration(TEXT, UUID, UUID, JSONB, TIMESTAMPTZ, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_official_declaration(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.activate_backup_officer(TEXT, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_staff_account(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_user_permission_override(UUID, TEXT, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.export_application_backup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.reset_demo_environment() TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_demo_submission(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_incident_report(TEXT, UUID, TEXT, TEXT, UUID) TO authenticated;

-- Refresh Supabase PostgREST schema cache
NOTIFY pgrst, 'reload schema';
