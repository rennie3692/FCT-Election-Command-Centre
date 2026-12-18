-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 007: Consolidated Official 2027 INEC Candidate Database &
--                Verified Political Party Logo Integration
--
-- Official INEC Sources:
--   1. Presidential & Vice-Presidential Final List (31 October 2026):
--      https://inecnigeria.org/documents/uploads/2026/10/b5af9099-864c-4d5e-924d-e1a2c771c529-final-list-presidential.pdf
--   2. FCT Senatorial District Final List (31 October 2026):
--      https://www.inecnigeria.org/documents/uploads/2026/10/175c6d52-e660-46e1-b7be-1f0c203a7804-final-list-fct-senatorial-districts.pdf
--   3. FCT House of Representatives Final List (31 October 2026):
--      https://www.inecnigeria.org/documents/uploads/2026/10/236bfed6-2af2-46e7-9f46-e4c6b040d9ed-final-list-fct-house-of-representatives.pdf
--   4. Official 2027 General Elections Portal & Verified Election Date (16 January 2027):
--      https://www.inecnigeria.org/elections/2027-general-elections-update
--   5. Official Registered Political Parties Directory (Verified Party Logos):
--      https://www.inecnigeria.org/parties
--
-- Schema-Verified & Non-Destructive:
--   * Strictly adapted to Migrations 001–006 (exact column types, constraints,
--     RLS helper functions, triggers, and grants).
--   * Wrapped in an atomic transaction (BEGIN ... COMMIT).
--   * Preserves all existing user accounts, roles, officer assignments,
--     election results, official declarations, incidents, settings, audit logs,
--     and separately configured optional Area Council elections.
--   * Prevents duplicate political parties and duplicate candidates across reruns.
--   * Links verified INEC political party logos (/party-logos/<abbr>.<ext>)
--     automatically while preserving any custom admin-uploaded logo_url.
--   * Never introduces Governorship or State House of Assembly contests.
--   * Never silently overwrites candidates already linked to election results
--     or official declarations.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Extend public.candidates with Official Governance & Provenance Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.candidates
  ADD COLUMN IF NOT EXISTS candidate_code TEXT,
  ADD COLUMN IF NOT EXISTS candidate_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS source_document TEXT,
  ADD COLUMN IF NOT EXISTS source_publication_date DATE,
  ADD COLUMN IF NOT EXISTS official_remarks TEXT,
  ADD COLUMN IF NOT EXISTS last_change_reason TEXT,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.user_profiles(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'candidates_status_check'
      AND conrelid = 'public.candidates'::regclass
  ) THEN
    ALTER TABLE public.candidates
      ADD CONSTRAINT candidates_status_check
      CHECK (
        candidate_status IN (
          'active',
          'court_order_pending',
          'substituted',
          'withdrawn',
          'disqualified',
          'inactive'
        )
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_candidates_env_code_unique
  ON public.candidates (environment, candidate_code)
  WHERE candidate_code IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. Append-Only Candidate Audit History Table & Grants
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.candidate_audit_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL CHECK (environment IN ('production', 'demo')),
  candidate_id UUID NOT NULL REFERENCES public.candidates(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('created', 'updated', 'status_changed', 'imported')),
  previous_record JSONB,
  new_record JSONB NOT NULL,
  source_document TEXT,
  change_reason TEXT,
  changed_by UUID REFERENCES public.user_profiles(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_candidate_audit_history_candidate
  ON public.candidate_audit_history (candidate_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_candidate_audit_history_env
  ON public.candidate_audit_history (environment, changed_at DESC);

ALTER TABLE public.candidate_audit_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.candidate_audit_history FROM PUBLIC, anon;
GRANT SELECT ON public.candidate_audit_history TO authenticated;

DROP POLICY IF EXISTS candidate_audit_history_read ON public.candidate_audit_history;
CREATE POLICY candidate_audit_history_read ON public.candidate_audit_history
  FOR SELECT USING (public.is_admin_or_above());

CREATE OR REPLACE FUNCTION public.block_candidate_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'candidate_audit_history is append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_candidate_history_no_mutate ON public.candidate_audit_history;
CREATE TRIGGER trg_candidate_history_no_mutate
  BEFORE UPDATE OR DELETE ON public.candidate_audit_history
  FOR EACH ROW EXECUTE FUNCTION public.block_candidate_history_mutation();

-- ----------------------------------------------------------------------------
-- 3. Candidate Integrity Guard (Protects Result-Linked Candidates)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_candidate_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_has_results BOOLEAN;
  v_has_declaration BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.submission_party_votes WHERE candidate_id = OLD.id
  ) INTO v_has_results;

  SELECT EXISTS (
    SELECT 1 FROM public.official_declarations WHERE declared_winner_candidate_id = OLD.id
  ) INTO v_has_declaration;

  IF TG_OP = 'DELETE' THEN
    IF v_has_results OR v_has_declaration THEN
      RAISE EXCEPTION 'Cannot delete candidate % because election results or official declarations already reference this record. Mark status as withdrawn, substituted, or inactive instead.', OLD.full_name;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_has_results OR v_has_declaration THEN
      IF NEW.environment <> OLD.environment OR NEW.contest_id <> OLD.contest_id OR NEW.party_id <> OLD.party_id THEN
        RAISE EXCEPTION 'Cannot change contest or political party for candidate % because election results already reference this record.', OLD.full_name;
      END IF;

      IF (NEW.full_name IS DISTINCT FROM OLD.full_name
          OR NEW.running_mate_name IS DISTINCT FROM OLD.running_mate_name
          OR NEW.candidate_status IS DISTINCT FROM OLD.candidate_status)
         AND NULLIF(BTRIM(COALESCE(NEW.last_change_reason, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Candidate % is linked to recorded election results. Provide an explicit official reason (last_change_reason) before modifying candidate details.', OLD.full_name;
      END IF;
    END IF;

    -- Keep is_eligible in sync with unresolved or ineligible statuses
    IF NEW.candidate_status IN ('court_order_pending', 'withdrawn', 'disqualified', 'inactive') THEN
      NEW.is_eligible := FALSE;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_candidate_integrity ON public.candidates;
CREATE TRIGGER trg_guard_candidate_integrity
  BEFORE UPDATE OR DELETE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.guard_candidate_integrity();

-- ----------------------------------------------------------------------------
-- 4. Automatic Candidate History & Audit Log Trigger
--    (Matches public.audit_logs.entity_id UUID column from Migration 001)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_candidate_audit_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_action TEXT;
BEGIN
  v_actor := COALESCE(auth.uid(), NEW.updated_by);

  IF TG_OP = 'INSERT' THEN
    v_action := CASE
      WHEN COALESCE(NEW.last_change_reason, '') ILIKE '%import%'
        OR COALESCE(NEW.last_change_reason, '') ILIKE '%inec%' THEN 'imported'
      ELSE 'created'
    END;

    INSERT INTO public.candidate_audit_history (
      environment, candidate_id, action, previous_record, new_record,
      source_document, change_reason, changed_by
    ) VALUES (
      NEW.environment, NEW.id, v_action, NULL, to_jsonb(NEW),
      NEW.source_document, NEW.last_change_reason, v_actor
    );

    INSERT INTO public.audit_logs (
      environment, actor_user_id, action, entity_type, entity_id, summary, metadata
    ) VALUES (
      NEW.environment,
      v_actor,
      'candidate_' || v_action,
      'candidate',
      NEW.id,
      format('Candidate %s (%s) added [%s]', NEW.full_name, COALESCE(NEW.candidate_code, NEW.id::TEXT), NEW.candidate_status),
      jsonb_build_object(
        'candidate_code', NEW.candidate_code,
        'candidate_status', NEW.candidate_status,
        'source_document', NEW.source_document,
        'source_publication_date', NEW.source_publication_date,
        'change_reason', NEW.last_change_reason
      )
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF ROW(
      OLD.full_name, OLD.running_mate_name, OLD.candidate_status, OLD.is_eligible,
      OLD.is_active, OLD.source_document, OLD.source_publication_date, OLD.official_remarks, OLD.candidate_code
    ) IS NOT DISTINCT FROM ROW(
      NEW.full_name, NEW.running_mate_name, NEW.candidate_status, NEW.is_eligible,
      NEW.is_active, NEW.source_document, NEW.source_publication_date, NEW.official_remarks, NEW.candidate_code
    ) THEN
      RETURN NEW;
    END IF;

    v_action := CASE
      WHEN OLD.candidate_status IS DISTINCT FROM NEW.candidate_status THEN 'status_changed'
      ELSE 'updated'
    END;

    INSERT INTO public.candidate_audit_history (
      environment, candidate_id, action, previous_record, new_record,
      source_document, change_reason, changed_by
    ) VALUES (
      NEW.environment, NEW.id, v_action, to_jsonb(OLD), to_jsonb(NEW),
      NEW.source_document, NEW.last_change_reason, v_actor
    );

    INSERT INTO public.audit_logs (
      environment, actor_user_id, action, entity_type, entity_id, summary, metadata
    ) VALUES (
      NEW.environment,
      v_actor,
      'candidate_' || v_action,
      'candidate',
      NEW.id,
      format('Candidate %s updated (%s -> %s)', NEW.full_name, OLD.candidate_status, NEW.candidate_status),
      jsonb_build_object(
        'candidate_code', NEW.candidate_code,
        'previous_name', OLD.full_name,
        'new_name', NEW.full_name,
        'previous_running_mate', OLD.running_mate_name,
        'new_running_mate', NEW.running_mate_name,
        'previous_status', OLD.candidate_status,
        'new_status', NEW.candidate_status,
        'source_document', NEW.source_document,
        'change_reason', NEW.last_change_reason
      )
    );
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_candidate_audit_history ON public.candidates;
CREATE TRIGGER trg_candidate_audit_history
  AFTER INSERT OR UPDATE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.log_candidate_audit_history();

-- ----------------------------------------------------------------------------
-- 5. Update Public Read Policy on candidates
--    Shows unresolved court-order transparency notice on public dashboard while
--    is_eligible = FALSE continues to block vote entry in submit_election_result.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS candidates_read ON public.candidates;
CREATE POLICY candidates_read ON public.candidates
  FOR SELECT USING (
    (
      environment = 'production'
      AND is_active = TRUE
      AND (is_eligible = TRUE OR candidate_status = 'court_order_pending')
    )
    OR public.is_approved_staff()
  );

-- ----------------------------------------------------------------------------
-- 6. Storage Bucket & Policies for Optional Admin Party Logo Overrides
--    (Uses public.has_effective_permission from Migration 002; raster only)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'party-logos',
    'party-logos',
    TRUE,
    2097152,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  )
  ON CONFLICT (id) DO UPDATE SET
    public = TRUE,
    file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'];

  DROP POLICY IF EXISTS party_logos_public_read ON storage.objects;
  CREATE POLICY party_logos_public_read ON storage.objects
    FOR SELECT USING (bucket_id = 'party-logos');

  DROP POLICY IF EXISTS party_logos_admin_write ON storage.objects;
  CREATE POLICY party_logos_admin_write ON storage.objects
    FOR INSERT WITH CHECK (
      bucket_id = 'party-logos'
      AND public.has_effective_permission('manage_parties_candidates')
    );

  DROP POLICY IF EXISTS party_logos_admin_update ON storage.objects;
  CREATE POLICY party_logos_admin_update ON storage.objects
    FOR UPDATE USING (
      bucket_id = 'party-logos'
      AND public.has_effective_permission('manage_parties_candidates')
    );

  DROP POLICY IF EXISTS party_logos_admin_delete ON storage.objects;
  CREATE POLICY party_logos_admin_delete ON storage.objects
    FOR DELETE USING (
      bucket_id = 'party-logos'
      AND public.has_effective_permission('manage_parties_candidates')
    );
EXCEPTION WHEN undefined_table OR insufficient_privilege OR undefined_object THEN
  RAISE NOTICE 'Skipped storage.buckets/storage.objects setup (storage schema unavailable in current context).';
END $$;

-- ----------------------------------------------------------------------------
-- 7. Seed Official 2027 Production Contests, 21 Verified Political Parties
--    (with Official INEC Logos), & 76 Official INEC Candidate Entries
--    (75 Named Candidates/Joint Tickets + 1 Presidential Party A Court-Order)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_elec_id UUID;
  v_amac UUID;
  v_bwari UUID;
  v_gwag UUID;
  v_kuje UUID;
  v_kwali UUID;
  v_abaji UUID;
  v_c_pres UUID;
  v_c_sen UUID;
  v_c_hor_ab UUID;
  v_c_hor_agkk UUID;
  v_ct_pres UUID;
  v_ct_sen UUID;
  v_ct_hor_ab UUID;
  v_ct_hor_agkk UUID;

  c_src_pres CONSTANT TEXT := 'https://inecnigeria.org/documents/uploads/2026/10/b5af9099-864c-4d5e-924d-e1a2c771c529-final-list-presidential.pdf';
  c_src_sen  CONSTANT TEXT := 'https://www.inecnigeria.org/documents/uploads/2026/10/175c6d52-e660-46e1-b7be-1f0c203a7804-final-list-fct-senatorial-districts.pdf';
  c_src_hor  CONSTANT TEXT := 'https://www.inecnigeria.org/documents/uploads/2026/10/236bfed6-2af2-46e7-9f46-e4c6b040d9ed-final-list-fct-house-of-representatives.pdf';
  c_pub_date CONSTANT DATE := DATE '2026-10-31';
  c_reason   CONSTANT TEXT := 'Official INEC 2027 General Elections Final Candidate List (published 31 October 2026)';

  v_ballot_offset INTEGER;
  v_extra_order INTEGER := 21;
  v_extra_party RECORD;
  v_party_rec RECORD;
  v_cand_rec RECORD;
  v_party_id UUID;
  v_contest_id UUID;
  v_existing_cand_id UUID;
  v_has_linked_results BOOLEAN;
BEGIN
  -- 7.1 Ensure six official FCT Area Councils exist
  INSERT INTO public.area_councils (code, name, short_name, display_order, is_active) VALUES
    ('AMAC', 'Abuja Municipal Area Council (AMAC)', 'AMAC', 1, TRUE),
    ('BWARI', 'Bwari', 'Bwari', 2, TRUE),
    ('GWAGWALADA', 'Gwagwalada', 'Gwagwalada', 3, TRUE),
    ('KUJE', 'Kuje', 'Kuje', 4, TRUE),
    ('KWALI', 'Kwali', 'Kwali', 5, TRUE),
    ('ABAJI', 'Abaji', 'Abaji', 6, TRUE)
  ON CONFLICT (code) DO NOTHING;

  SELECT id INTO v_amac FROM public.area_councils WHERE code = 'AMAC';
  SELECT id INTO v_bwari FROM public.area_councils WHERE code = 'BWARI';
  SELECT id INTO v_gwag FROM public.area_councils WHERE code = 'GWAGWALADA';
  SELECT id INTO v_kuje FROM public.area_councils WHERE code = 'KUJE';
  SELECT id INTO v_kwali FROM public.area_councils WHERE code = 'KWALI';
  SELECT id INTO v_abaji FROM public.area_councils WHERE code = 'ABAJI';

  -- 7.2 Ensure 2027 Production Election exists (INEC verified date: 16 January 2027; preserves any existing date)
  INSERT INTO public.elections (environment, election_year, title, election_date, live_start_at, mode_override, is_enabled)
  VALUES (
    'production',
    2027,
    '2027 FCT General Elections',
    DATE '2027-01-16',
    TIMESTAMPTZ '2027-01-16 08:00:00+01',
    'auto',
    TRUE
  )
  ON CONFLICT (environment, election_year) DO UPDATE SET
    election_date = COALESCE(public.elections.election_date, EXCLUDED.election_date),
    live_start_at = COALESCE(public.elections.live_start_at, EXCLUDED.live_start_at),
    is_enabled = TRUE,
    updated_at = NOW()
  RETURNING id INTO v_elec_id;

  -- 7.3 Four Official FCT Constituencies (NO Governorship or State House of Assembly)
  INSERT INTO public.constituencies (environment, code, name, category)
  VALUES ('production', 'FCT-PRES', 'Federal Capital Territory (Presidential)', 'presidential')
  ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE, updated_at = NOW()
  RETURNING id INTO v_c_pres;

  INSERT INTO public.constituencies (environment, code, name, category)
  VALUES ('production', 'FCT-SEN', 'FCT Senatorial District', 'senatorial')
  ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE, updated_at = NOW()
  RETURNING id INTO v_c_sen;

  INSERT INTO public.constituencies (environment, code, name, category)
  VALUES ('production', 'FCT-HOR-AMAC-BWARI', 'AMAC / Bwari Federal Constituency', 'house_of_reps')
  ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE, updated_at = NOW()
  RETURNING id INTO v_c_hor_ab;

  INSERT INTO public.constituencies (environment, code, name, category)
  VALUES ('production', 'FCT-HOR-AGKK', 'Abaji / Gwagwalada / Kuje / Kwali Federal Constituency', 'house_of_reps')
  ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name, is_active = TRUE, updated_at = NOW()
  RETURNING id INTO v_c_hor_agkk;

  -- 7.4 Four Official FCT Contests (Presidential default display_order = 1; optional Area Council contests untouched)
  INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
  VALUES ('production', v_elec_id, v_c_pres, 'presidential', 'Presidential Election', TRUE, FALSE, 1)
  ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET
    title = EXCLUDED.title,
    is_enabled = TRUE,
    is_optional = FALSE,
    display_order = 1,
    updated_at = NOW()
  RETURNING id INTO v_ct_pres;

  INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
  VALUES ('production', v_elec_id, v_c_sen, 'senatorial', 'FCT Senatorial Election', TRUE, FALSE, 2)
  ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET
    title = EXCLUDED.title,
    is_enabled = TRUE,
    is_optional = FALSE,
    display_order = 2,
    updated_at = NOW()
  RETURNING id INTO v_ct_sen;

  INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
  VALUES ('production', v_elec_id, v_c_hor_ab, 'house_of_reps', 'House of Representatives — AMAC/Bwari', TRUE, FALSE, 3)
  ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET
    title = EXCLUDED.title,
    is_enabled = TRUE,
    is_optional = FALSE,
    display_order = 3,
    updated_at = NOW()
  RETURNING id INTO v_ct_hor_ab;

  INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
  VALUES ('production', v_elec_id, v_c_hor_agkk, 'house_of_reps', 'House of Representatives — Abaji/Gwagwalada/Kuje/Kwali', TRUE, FALSE, 4)
  ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET
    title = EXCLUDED.title,
    is_enabled = TRUE,
    is_optional = FALSE,
    display_order = 4,
    updated_at = NOW()
  RETURNING id INTO v_ct_hor_agkk;

  -- 7.5 Exact Geographical Assignments (Presidential=6, Senatorial=6, AMAC/Bwari=2, AGKK=4)
  DELETE FROM public.contest_geographical_assignments
  WHERE environment = 'production'
    AND contest_id = v_ct_hor_ab
    AND area_council_id NOT IN (v_amac, v_bwari);

  DELETE FROM public.contest_geographical_assignments
  WHERE environment = 'production'
    AND contest_id = v_ct_hor_agkk
    AND area_council_id NOT IN (v_abaji, v_gwag, v_kuje, v_kwali);

  INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id) VALUES
    ('production', v_ct_pres, v_amac),
    ('production', v_ct_pres, v_bwari),
    ('production', v_ct_pres, v_gwag),
    ('production', v_ct_pres, v_kuje),
    ('production', v_ct_pres, v_kwali),
    ('production', v_ct_pres, v_abaji),
    ('production', v_ct_sen, v_amac),
    ('production', v_ct_sen, v_bwari),
    ('production', v_ct_sen, v_gwag),
    ('production', v_ct_sen, v_kuje),
    ('production', v_ct_sen, v_kwali),
    ('production', v_ct_sen, v_abaji),
    ('production', v_ct_hor_ab, v_amac),
    ('production', v_ct_hor_ab, v_bwari),
    ('production', v_ct_hor_agkk, v_abaji),
    ('production', v_ct_hor_agkk, v_gwag),
    ('production', v_ct_hor_agkk, v_kuje),
    ('production', v_ct_hor_agkk, v_kwali)
  ON CONFLICT (contest_id, area_council_id) DO NOTHING;

  -- 7.6 Collision-Free Temporary Shift for Production Party Ballot Orders
  SELECT COALESCE(MAX(ballot_order), 0) + 100
  INTO v_ballot_offset
  FROM public.political_parties
  WHERE environment = 'production';

  UPDATE public.political_parties
  SET ballot_order = ballot_order + v_ballot_offset
  WHERE environment = 'production';

  -- 7.7 Upsert all 21 Official INEC Political Parties with Verified INEC Logos
  --     (Preserves any admin-uploaded custom logo_url if already non-empty)
  FOR v_party_rec IN
    SELECT * FROM (VALUES
      (1,  'A',    'Accord',                             '/party-logos/a.jpg',    '#334155'),
      (2,  'AA',   'Action Alliance',                    '/party-logos/aa.jpg',   '#3F4E4F'),
      (3,  'AAC',  'African Action Congress',            '/party-logos/aac.jpg',  '#475569'),
      (4,  'ADC',  'African Democratic Congress',        '/party-logos/adc.jpg',  '#374151'),
      (5,  'ADP',  'Action Democratic Party',            '/party-logos/adp.png',  '#2F4F4F'),
      (6,  'APC',  'All Progressives Congress',          '/party-logos/apc.jpg',  '#1F4D3A'),
      (7,  'APGA', 'All Progressives Grand Alliance',    '/party-logos/apga.jpg', '#2B5B45'),
      (8,  'APM',  'Allied Peoples Movement',            '/party-logos/apm.jpg',  '#4B5563'),
      (9,  'APP',  'Action Peoples Party',               '/party-logos/app.png',  '#3B4A54'),
      (10, 'BP',   'Boot Party',                         '/party-logos/bp.jpg',   '#52525B'),
      (11, 'DLA',  'Democratic Leadership Alliance',     '/party-logos/dla.jpg',  '#36454F'),
      (12, 'LP',   'Labour Party',                       '/party-logos/lp.jpg',   '#2D5A4C'),
      (13, 'NDC',  'Nigeria Democratic Congress',        '/party-logos/ndc.jpg',  '#334E58'),
      (14, 'NDP',  'National Democratic Party',          '/party-logos/ndp.jpg',  '#3E4C59'),
      (15, 'NNPP', 'New Nigeria Peoples Party',          '/party-logos/nnpp.jpg', '#3A506B'),
      (16, 'NRM',  'National Rescue Movement',           '/party-logos/nrm.png',  '#4A5568'),
      (17, 'PDP',  'Peoples Democratic Party',           '/party-logos/pdp.png',  '#2C4A52'),
      (18, 'PRP',  'Peoples Redemption Party',           '/party-logos/prp.png',  '#514A59'),
      (19, 'SDP',  'Social Democratic Party',            '/party-logos/sdp.png',  '#3D5A58'),
      (20, 'YPP',  'Young Progressives Party',           '/party-logos/ypp.jpg',  '#435363'),
      (21, 'ZLP',  'Zenith Labour Party',                '/party-logos/zlp.jpg',  '#4E5D52')
    ) AS p(ballot_order, abbr, full_name, logo_path, color_hex)
  LOOP
    INSERT INTO public.political_parties (
      environment, name, abbreviation, logo_url, color_hex, ballot_order, is_active
    ) VALUES (
      'production', v_party_rec.full_name, v_party_rec.abbr, v_party_rec.logo_path, v_party_rec.color_hex, v_party_rec.ballot_order, TRUE
    )
    ON CONFLICT (environment, abbreviation) DO UPDATE SET
      name = EXCLUDED.name,
      ballot_order = EXCLUDED.ballot_order,
      logo_url = COALESCE(NULLIF(BTRIM(public.political_parties.logo_url), ''), EXCLUDED.logo_url),
      is_active = TRUE,
      updated_at = NOW();
  END LOOP;

  -- Compact ballot_order cleanly (22+) for any additional non-listed custom production parties
  FOR v_extra_party IN
    SELECT id
    FROM public.political_parties
    WHERE environment = 'production'
      AND ballot_order > 21
    ORDER BY ballot_order, abbreviation
  LOOP
    v_extra_order := v_extra_order + 1;
    UPDATE public.political_parties
    SET ballot_order = v_extra_order, updated_at = NOW()
    WHERE id = v_extra_party.id;
  END LOOP;

  -- 7.8 Upsert all 75 Named Official INEC Candidates / Joint Tickets +
  --     1 Presidential Party A Court-Order Record (Total = 76)
  FOR v_cand_rec IN
    SELECT * FROM (VALUES
      -- =====================================================================
      -- 1. PRESIDENTIAL ELECTION (18 Named Joint Tickets + 1 Court Order = 19)
      -- =====================================================================
      ('PRES', 'INEC-2027-PRES-A',    'A',    'Candidate Withheld (Court Order)', NULL,                             'court_order_pending', FALSE, TRUE, c_src_pres, 'COURT ORDER — Presidential and Vice-Presidential candidate names withheld under court order (INEC 31 October 2026 publication).'),
      ('PRES', 'INEC-2027-PRES-AA',   'AA',   'RUFAI ADEKUNLE OMO-AJE',           'SHEHU HUSSAINI',                 'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-AAC',  'AAC',  'SOWORE OMOYELE',                   'MAGASHI HARUNA GARBA',           'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-ADC',  'ADC',  'ABUBAKAR ATIKU',                   'AMAECHI CHIBUIKE ROTIMI',        'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-ADP',  'ADP',  'ABBAS-BIN ALIYU',                  'IKE CHINAZAM',                   'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-APC',  'APC',  'TINUBU BOLA AHMED',                'SHETTIMA KASHIM',                'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-APM',  'APM',  'MAKINDE OLUSEYI ABIODUN',          'MUSA LAWAL DAURA',               'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-APP',  'APP',  'YUSUF KABIRU',                     'OFORDILE PEACE EGOBIA',          'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-BP',   'BP',   'ADENUGA SUNDAY',                   'MUSTAPHA USMAN TURAKI',          'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-DLA',  'DLA',  'ADEBISI MOSES OLUSOJI',            'ABUBAKAR NAFISAT USAKU',         'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-LP',   'LP',   'OKEREKE SUNDAY CHIBUZO',           'KONTO HAJJA BINTU',              'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-NDC',  'NDC',  'OBI PETER GREGORY',                'MUSA MOHAMMED RABIU KWANKWASO',  'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-NDP',  'NDP',  'OKWORI ADA ELIZABETH FREDRICK',    'CHUKWUEMEKA UCHENNA ANTHONY',    'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-NRM',  'NRM',  'OKEREKE NKEM ESTHER',              'SULAIMAN NASIR MUHAMMED',        'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-PDP',  'PDP',  'ONOR SANDY OJANG',                 'UMARU BABANGIDA',                'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-PRP',  'PRP',  'DUKE DONALD',                      'MOHAMMED SULE',                  'active',              TRUE,  TRUE, c_src_pres, 'INEC Remark: C (Vice-Presidential)'),
      ('PRES', 'INEC-2027-PRES-SDP',  'SDP',  'ADEBAYO ADEWOLE EBENEZER',         'BUGAJE USMAN MUHAMMED',          'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-YPP',  'YPP',  'AGADA PETER ADA',                  'KEY PATIENCE NDIDI',             'active',              TRUE,  TRUE, c_src_pres, NULL),
      ('PRES', 'INEC-2027-PRES-ZLP',  'ZLP',  'NWANYANWU DANIEL DABERECHUKWU',    'HASSAN KHALID',                  'active',              TRUE,  TRUE, c_src_pres, NULL),

      -- =====================================================================
      -- 2. FCT SENATORIAL ELECTION (20 Named Candidates)
      -- =====================================================================
      ('SEN', 'INEC-2027-SEN-FCT-A',    'A',    'MUSA DALHATU EZEKIEL',             NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-AA',   'AA',   'OMOTOSHO RASHIDA OLOLADE',         NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-AAC',  'AAC',  'AYENI ADEKUNLE KAZEEM',            NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-ADC',  'ADC',  'IRETI HEEBAH KINGIBE',             NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-ADP',  'ADP',  'RABIU ADEKUNLE',                   NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-APC',  'APC',  'TANIMU PHILIP ADUDA',              NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-APGA', 'APGA', 'CHUKS ACHUSI',                     NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-APM',  'APM',  'ADAMA UMAR YAHAYA',                NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-APP',  'APP',  'IBE TOCHUKWU COLLINS',             NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-DLA',  'DLA',  'IBRAHIM MUSA',                     NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-LP',   'LP',   'JOSHUA MAMAH',                     NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-NDC',  'NDC',  'AUSTENPETERS-PAM IYABODE AMANDA',  NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-NDP',  'NDP',  'OMILOLI TEDDY',                    NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-NNPP', 'NNPP', 'OLUSINA TEMILOLU OYEBISI',         NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-NRM',  'NRM',  'ABE FISAYO MAKANJUOLA',            NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-PDP',  'PDP',  'ANGULU BAKO',                      NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-PRP',  'PRP',  'MUONEME JULIET HASSANA',           NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-SDP',  'SDP',  'OSHO OLANREWAJU',                  NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-YPP',  'YPP',  'BENYEOGOR BLESSING UFEDOJO',       NULL, 'active', TRUE, TRUE, c_src_sen, NULL),
      ('SEN', 'INEC-2027-SEN-FCT-ZLP',  'ZLP',  'ASIKHIA UWAKHEMEN FESTUS',         NULL, 'active', TRUE, TRUE, c_src_sen, NULL),

      -- =====================================================================
      -- 3. HOUSE OF REPRESENTATIVES — AMAC/BWARI (21 Named Candidates)
      -- =====================================================================
      ('HOR_AB', 'INEC-2027-HOR-AB-A',    'A',    'OBIKA JOSHUA CHINEDU',           NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-AA',   'AA',   'ADEBESIN ADEBAYO IDRIS',         NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-AAC',  'AAC',  'OZZOUDE NETOCHUKWU',             NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-ADC',  'ADC',  'BALA AMIDU IYAH',                NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-ADP',  'ADP',  'EHIS DESMOND',                   NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-APC',  'APC',  'JOHN SHEKWOGAZA GABAYA',         NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-APGA', 'APGA', 'CHIKA OBIESIE',                  NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-APM',  'APM',  'YUSUF YAHAYA SHEKWOYANDU',       NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-APP',  'APP',  'KALU CHIMAOBI CHIMA',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-BP',   'BP',   'MUHAMMED KABIR',                 NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-DLA',  'DLA',  'ANOLUE CHIGOZIE EZE',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-LP',   'LP',   'OPARA COLLINS CHIMAOBI',         NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-NDC',  'NDC',  'GREMA AHMED HASSAN',             NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-NDP',  'NDP',  'ESU EJEMOT WILLIAM',             NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-NNPP', 'NNPP', 'AYENI OLUMUYIWA AKINTAYO',       NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-NRM',  'NRM',  'AMBI PETER SABO',                NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-PDP',  'PDP',  'AHMED DOGARA JACOB',             NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-PRP',  'PRP',  'MUSA ABINLO JOSIAH',             NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-SDP',  'SDP',  'SHADO DAMARIS',                  NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-YPP',  'YPP',  'ATAKULU VICTOR UGOCHUKWU YOUNG', NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AB', 'INEC-2027-HOR-AB-ZLP',  'ZLP',  'AJAKO OMEIZA SAMUEL',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),

      -- =====================================================================
      -- 4. HOUSE OF REPRESENTATIVES — ABAJI/GWAGWALADA/KUJE/KWALI (16 Named)
      -- =====================================================================
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-A',    'A',    'DADA MOHAMMED WUMI',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-AA',   'AA',   'JUBRIL HAJARA',                 NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-ADC',  'ADC',  'ALHASSAN SALIHU',               NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-ADP',  'ADP',  'JOHNSON DAVID',                 NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-APC',  'APC',  'DANLADI CHIYA',                 NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-APGA', 'APGA', 'AGABA SAMUTANI',                NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-APM',  'APM',  'OKPE QUEEN OYIBO',              NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-DLA',  'DLA',  'ALONGE METHUSELAH GALLIO',      NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-LP',   'LP',   'SHUAIBU JUDY MWUESE',           NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-NDC',  'NDC',  'SULE AHAMADU KAMAL',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-NDP',  'NDP',  'OROGE DAVID OLUWASEGUN',        NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-NNPP', 'NNPP', 'OLALEKAN SALMAN ABDULRAHEEM',   NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-NRM',  'NRM',  'SALEH ALHERI',                  NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-PDP',  'PDP',  'GOMNA STEPHEN GASHE',           NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-SDP',  'SDP',  'SANI MOHAMMED BABA',            NULL, 'active', TRUE, TRUE, c_src_hor, NULL),
      ('HOR_AGKK', 'INEC-2027-HOR-AGKK-ZLP',  'ZLP',  'OLADOSU PETER IDOWU',           NULL, 'active', TRUE, TRUE, c_src_hor, NULL)
    ) AS c(contest_key, candidate_code, party_abbr, full_name, running_mate_name, candidate_status, is_eligible, is_active, source_document, official_remarks)
  LOOP
    v_contest_id := CASE v_cand_rec.contest_key
      WHEN 'PRES'     THEN v_ct_pres
      WHEN 'SEN'      THEN v_ct_sen
      WHEN 'HOR_AB'   THEN v_ct_hor_ab
      WHEN 'HOR_AGKK' THEN v_ct_hor_agkk
    END;

    SELECT id INTO v_party_id
    FROM public.political_parties
    WHERE environment = 'production' AND abbreviation = v_cand_rec.party_abbr;

    IF v_contest_id IS NULL OR v_party_id IS NULL THEN
      RAISE EXCEPTION 'Missing contest (%) or party (%) during official candidate import.', v_cand_rec.contest_key, v_cand_rec.party_abbr;
    END IF;

    SELECT id INTO v_existing_cand_id
    FROM public.candidates
    WHERE environment = 'production'
      AND contest_id = v_contest_id
      AND party_id = v_party_id;

    IF v_existing_cand_id IS NULL THEN
      INSERT INTO public.candidates (
        environment, contest_id, party_id, candidate_code, full_name, running_mate_name,
        candidate_status, is_eligible, is_active, source_document, source_publication_date,
        official_remarks, last_change_reason
      ) VALUES (
        'production', v_contest_id, v_party_id, v_cand_rec.candidate_code,
        v_cand_rec.full_name, v_cand_rec.running_mate_name,
        v_cand_rec.candidate_status, v_cand_rec.is_eligible, v_cand_rec.is_active,
        v_cand_rec.source_document, c_pub_date, v_cand_rec.official_remarks, c_reason
      );
    ELSE
      -- Protect candidates already linked to submitted results or official declarations
      SELECT (
        EXISTS (SELECT 1 FROM public.submission_party_votes WHERE candidate_id = v_existing_cand_id)
        OR EXISTS (SELECT 1 FROM public.official_declarations WHERE declared_winner_candidate_id = v_existing_cand_id)
      ) INTO v_has_linked_results;

      IF NOT v_has_linked_results THEN
        UPDATE public.candidates
        SET
          candidate_code = v_cand_rec.candidate_code,
          full_name = v_cand_rec.full_name,
          running_mate_name = v_cand_rec.running_mate_name,
          candidate_status = v_cand_rec.candidate_status,
          is_eligible = v_cand_rec.is_eligible,
          is_active = v_cand_rec.is_active,
          source_document = v_cand_rec.source_document,
          source_publication_date = c_pub_date,
          official_remarks = v_cand_rec.official_remarks,
          last_change_reason = c_reason,
          updated_at = NOW()
        WHERE id = v_existing_cand_id;
      END IF;
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. Ensure Live Realtime Publication Includes Parties & Candidates
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.political_parties; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.candidates; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- Refresh PostgREST schema cache so new columns, tables, and policies take effect immediately
NOTIFY pgrst, 'reload schema';

COMMIT;
