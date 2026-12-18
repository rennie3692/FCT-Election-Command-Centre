-- ============================================================================
-- FCT Election Command Centre (FCT-ECC)
-- Migration 004: Production Structural Baseline & Isolated Demo Seed Data
-- IMPORTANT:
--   * Production contains ONLY the verified FCT 6-Area-Council structural
--     framework (2027 election shell, constituencies, contests).
--   * NO invented production election dates, candidates, voter counts, or
--     results are inserted. Administrators configure those before election day.
--   * Isolated Demo Mode ('demo') includes clearly labelled practice parties,
--     fictional demo candidates, and demo voter figures for staff training.
-- ============================================================================

-- 1. Roles
INSERT INTO public.user_roles (code, name, description, hierarchy_level) VALUES
  ('public_viewer', 'Public Viewer', 'Unauthenticated public access to published results and summary reports.', 10),
  ('data_entry_officer', 'Data Entry Officer', 'Submits cumulative results and incident reports for assigned Area Councils.', 20),
  ('admin', 'Administrator', 'Manages electoral setup, staff accounts, corrections, conflicts, and official declarations.', 30),
  ('super_admin', 'Super Administrator', 'Full platform authority including result verification, declaration reopening, and backup exports.', 40)
ON CONFLICT (code) DO NOTHING;

-- 2. Granular Permission Definitions
INSERT INTO public.permission_definitions (key, category, label, description, min_role_code, super_admin_only) VALUES
  ('submit_results', 'Results', 'Submit Results', 'Submit cumulative results for assigned area councils.', 'data_entry_officer', FALSE),
  ('edit_registered_voters', 'Results', 'Edit Registered Voters', 'Update registered voter counts for assigned area councils.', 'admin', FALSE),
  ('report_incidents', 'Incidents', 'Report Incidents', 'Log election incidents for assigned area councils.', 'data_entry_officer', FALSE),
  ('access_demo_mode', 'Training', 'Access Demo Mode', 'Switch to isolated Demo Mode for staff practice.', 'data_entry_officer', FALSE),
  ('manage_elections', 'Configuration', 'Manage Elections & Contests', 'Configure 2027 election dates, contests, and optional council elections.', 'admin', FALSE),
  ('manage_parties_candidates', 'Configuration', 'Manage Parties & Candidates', 'Configure participating political parties, ballot order, and candidates.', 'admin', FALSE),
  ('manage_staff', 'Access Control', 'Manage Staff & Assignments', 'Approve registrations, assign officers, and activate backups.', 'admin', FALSE),
  ('approve_corrections', 'Integrity', 'Approve Downward Corrections', 'Review and approve downward cumulative result corrections.', 'admin', FALSE),
  ('resolve_conflicts', 'Integrity', 'Resolve Conflicting Submissions', 'Resolve version conflicts without last-write-wins.', 'admin', FALSE),
  ('record_declarations', 'Integrity', 'Record Official Declarations', 'Record official declared figures and lock contest results.', 'admin', FALSE),
  ('export_restricted_reports', 'Reporting', 'Export Restricted Reports', 'Export full internal reports including audit summaries.', 'admin', FALSE),
  ('verify_results', 'Super Admin', 'Verify Submitted Results', 'Record administrative verification stamp on accepted result versions.', 'super_admin', TRUE),
  ('reopen_declarations', 'Super Admin', 'Reopen Declared Results', 'Unlock an officially declared result with mandatory reason.', 'super_admin', TRUE),
  ('manage_admins', 'Super Admin', 'Manage Administrators', 'Create, promote, or deactivate Administrator accounts.', 'super_admin', TRUE),
  ('export_database_backup', 'Super Admin', 'Export Database Backups', 'Export logical application-data backup JSON.', 'super_admin', TRUE)
ON CONFLICT (key) DO NOTHING;

-- 3. Application Settings Singleton
INSERT INTO public.application_settings (id, inactivity_timeout_minutes, tv_rotation_interval_seconds, schema_version)
VALUES (1, 30, 15, '1.0.0')
ON CONFLICT (id) DO NOTHING;

-- 4. Six Official FCT Area Councils
INSERT INTO public.area_councils (code, name, short_name, display_order, is_active) VALUES
  ('AMAC', 'Abuja Municipal Area Council (AMAC)', 'AMAC', 1, TRUE),
  ('BWARI', 'Bwari', 'Bwari', 2, TRUE),
  ('GWAGWALADA', 'Gwagwalada', 'Gwagwalada', 3, TRUE),
  ('KUJE', 'Kuje', 'Kuje', 4, TRUE),
  ('KWALI', 'Kwali', 'Kwali', 5, TRUE),
  ('ABAJI', 'Abaji', 'Abaji', 6, TRUE)
ON CONFLICT (code) DO NOTHING;

-- 5. Structural Baseline for BOTH 'production' (clean empty) and 'demo' (practice)
DO $$
DECLARE
  v_env TEXT;
  v_elec_id UUID;
  v_amac UUID;
  v_bwari UUID;
  v_gwag UUID;
  v_kuje UUID;
  v_kwali UUID;
  v_abaji UUID;
  v_c_pres UUID;
  v_c_sen UUID;
  v_c_hor1 UUID;
  v_c_hor2 UUID;
  v_ct_pres UUID;
  v_ct_sen UUID;
  v_ct_hor1 UUID;
  v_ct_hor2 UUID;
  v_c_chair UUID;
  v_ct_chair UUID;
  v_p1 UUID;
  v_p2 UUID;
  v_p3 UUID;
  v_p4 UUID;
BEGIN
  SELECT id INTO v_amac FROM public.area_councils WHERE code = 'AMAC';
  SELECT id INTO v_bwari FROM public.area_councils WHERE code = 'BWARI';
  SELECT id INTO v_gwag FROM public.area_councils WHERE code = 'GWAGWALADA';
  SELECT id INTO v_kuje FROM public.area_councils WHERE code = 'KUJE';
  SELECT id INTO v_kwali FROM public.area_councils WHERE code = 'KWALI';
  SELECT id INTO v_abaji FROM public.area_councils WHERE code = 'ABAJI';

  FOREACH v_env IN ARRAY ARRAY['production', 'demo']
  LOOP
    INSERT INTO public.elections (environment, election_year, title, election_date, live_start_at, mode_override, is_enabled)
    VALUES (
      v_env,
      2027,
      CASE WHEN v_env = 'demo' THEN '[DEMO] 2027 FCT General Elections (Practice Environment)' ELSE '2027 FCT General Elections' END,
      CASE WHEN v_env = 'demo' THEN DATE '2027-02-20' ELSE NULL END,
      CASE WHEN v_env = 'demo' THEN TIMESTAMPTZ '2027-02-20 08:00:00+01' ELSE NULL END,
      CASE WHEN v_env = 'demo' THEN 'live' ELSE 'auto' END,
      TRUE
    )
    ON CONFLICT (environment, election_year) DO UPDATE SET title = EXCLUDED.title
    RETURNING id INTO v_elec_id;

    -- Constituencies
    INSERT INTO public.constituencies (environment, code, name, category)
    VALUES (v_env, 'FCT-PRES', 'Federal Capital Territory (Presidential)', 'presidential')
    ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_c_pres;

    INSERT INTO public.constituencies (environment, code, name, category)
    VALUES (v_env, 'FCT-SEN', 'FCT Senatorial District', 'senatorial')
    ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_c_sen;

    INSERT INTO public.constituencies (environment, code, name, category)
    VALUES (v_env, 'FCT-HOR-AMAC-BWARI', 'AMAC / Bwari Federal Constituency', 'house_of_reps')
    ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_c_hor1;

    INSERT INTO public.constituencies (environment, code, name, category)
    VALUES (v_env, 'FCT-HOR-AGKK', 'Abaji / Gwagwalada / Kuje / Kwali Federal Constituency', 'house_of_reps')
    ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_c_hor2;

    -- Core Electoral Contests
    INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
    VALUES (v_env, v_elec_id, v_c_pres, 'presidential', 'Presidential Election — FCT', TRUE, FALSE, 1)
    ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET title = EXCLUDED.title RETURNING id INTO v_ct_pres;

    INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
    VALUES (v_env, v_elec_id, v_c_sen, 'senatorial', 'FCT Senatorial Election', TRUE, FALSE, 2)
    ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET title = EXCLUDED.title RETURNING id INTO v_ct_sen;

    INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
    VALUES (v_env, v_elec_id, v_c_hor1, 'house_of_reps', 'House of Representatives — AMAC / Bwari', TRUE, FALSE, 3)
    ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET title = EXCLUDED.title RETURNING id INTO v_ct_hor1;

    INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
    VALUES (v_env, v_elec_id, v_c_hor2, 'house_of_reps', 'House of Representatives — Abaji / Gwagwalada / Kuje / Kwali', TRUE, FALSE, 4)
    ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET title = EXCLUDED.title RETURNING id INTO v_ct_hor2;

    -- Exact Geographical Assignments
    -- Presidential: all 6 councils
    INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id) VALUES
      (v_env, v_ct_pres, v_amac), (v_env, v_ct_pres, v_bwari), (v_env, v_ct_pres, v_gwag),
      (v_env, v_ct_pres, v_kuje), (v_env, v_ct_pres, v_kwali), (v_env, v_ct_pres, v_abaji)
    ON CONFLICT (contest_id, area_council_id) DO NOTHING;

    -- Senatorial: all 6 councils
    INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id) VALUES
      (v_env, v_ct_sen, v_amac), (v_env, v_ct_sen, v_bwari), (v_env, v_ct_sen, v_gwag),
      (v_env, v_ct_sen, v_kuje), (v_env, v_ct_sen, v_kwali), (v_env, v_ct_sen, v_abaji)
    ON CONFLICT (contest_id, area_council_id) DO NOTHING;

    -- HoR 1: AMAC & Bwari ONLY
    INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id) VALUES
      (v_env, v_ct_hor1, v_amac), (v_env, v_ct_hor1, v_bwari)
    ON CONFLICT (contest_id, area_council_id) DO NOTHING;

    -- HoR 2: Abaji, Gwagwalada, Kuje, Kwali ONLY
    INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id) VALUES
      (v_env, v_ct_hor2, v_abaji), (v_env, v_ct_hor2, v_gwag), (v_env, v_ct_hor2, v_kuje), (v_env, v_ct_hor2, v_kwali)
    ON CONFLICT (contest_id, area_council_id) DO NOTHING;

    -- Optional Area Council Chairmanship template (disabled by default in production)
    INSERT INTO public.constituencies (environment, code, name, category, area_council_id)
    VALUES (v_env, 'FCT-AC-AMAC-CHAIR', 'AMAC Chairmanship (Joint Ticket)', 'area_council_chairmanship', v_amac)
    ON CONFLICT (environment, code) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_c_chair;

    INSERT INTO public.electoral_contests (environment, election_id, constituency_id, category, title, is_enabled, is_optional, display_order)
    VALUES (v_env, v_elec_id, v_c_chair, 'area_council_chairmanship', 'AMAC Chairmanship Election', (v_env = 'demo'), TRUE, 10)
    ON CONFLICT (environment, election_id, constituency_id) DO UPDATE SET title = EXCLUDED.title RETURNING id INTO v_ct_chair;

    INSERT INTO public.contest_geographical_assignments (environment, contest_id, area_council_id)
    VALUES (v_env, v_ct_chair, v_amac)
    ON CONFLICT (contest_id, area_council_id) DO NOTHING;

    -- ONLY seed practice parties, fictional candidates & demo voter counts inside 'demo' environment
    IF v_env = 'demo' THEN
      INSERT INTO public.political_parties (environment, name, abbreviation, color_hex, ballot_order, is_active)
      VALUES ('demo', 'Civic Unity Party [DEMO]', 'CUP', '#008753', 1, TRUE)
      ON CONFLICT (environment, abbreviation) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_p1;

      INSERT INTO public.political_parties (environment, name, abbreviation, color_hex, ballot_order, is_active)
      VALUES ('demo', 'Democratic Accord Front [DEMO]', 'DAF', '#1D4ED8', 2, TRUE)
      ON CONFLICT (environment, abbreviation) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_p2;

      INSERT INTO public.political_parties (environment, name, abbreviation, color_hex, ballot_order, is_active)
      VALUES ('demo', 'National Progress Movement [DEMO]', 'NPM', '#B45309', 3, TRUE)
      ON CONFLICT (environment, abbreviation) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_p3;

      INSERT INTO public.political_parties (environment, name, abbreviation, color_hex, ballot_order, is_active)
      VALUES ('demo', 'Federal Citizens Alliance [DEMO]', 'FCA', '#7C3AED', 4, TRUE)
      ON CONFLICT (environment, abbreviation) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_p4;

      -- Demo Candidates for Presidential
      INSERT INTO public.candidates (environment, contest_id, party_id, full_name, running_mate_name, is_eligible, is_active) VALUES
        ('demo', v_ct_pres, v_p1, 'Demo Candidate A1', 'Demo Running Mate A2', TRUE, TRUE),
        ('demo', v_ct_pres, v_p2, 'Demo Candidate B1', 'Demo Running Mate B2', TRUE, TRUE),
        ('demo', v_ct_pres, v_p3, 'Demo Candidate C1', 'Demo Running Mate C2', TRUE, TRUE),
        ('demo', v_ct_pres, v_p4, 'Demo Candidate D1', 'Demo Running Mate D2', TRUE, TRUE),
        -- Senatorial
        ('demo', v_ct_sen, v_p1, 'Demo Senatorial Candidate 1', NULL, TRUE, TRUE),
        ('demo', v_ct_sen, v_p2, 'Demo Senatorial Candidate 2', NULL, TRUE, TRUE),
        ('demo', v_ct_sen, v_p3, 'Demo Senatorial Candidate 3', NULL, TRUE, TRUE),
        ('demo', v_ct_sen, v_p4, 'Demo Senatorial Candidate 4', NULL, TRUE, TRUE),
        -- HoR AMAC/Bwari
        ('demo', v_ct_hor1, v_p1, 'Demo HoR (AMAC/Bwari) 1', NULL, TRUE, TRUE),
        ('demo', v_ct_hor1, v_p2, 'Demo HoR (AMAC/Bwari) 2', NULL, TRUE, TRUE),
        ('demo', v_ct_hor1, v_p3, 'Demo HoR (AMAC/Bwari) 3', NULL, TRUE, TRUE),
        -- HoR Abaji/Gwagwalada/Kuje/Kwali
        ('demo', v_ct_hor2, v_p1, 'Demo HoR (AGKK) 1', NULL, TRUE, TRUE),
        ('demo', v_ct_hor2, v_p2, 'Demo HoR (AGKK) 2', NULL, TRUE, TRUE),
        ('demo', v_ct_hor2, v_p4, 'Demo HoR (AGKK) 4', NULL, TRUE, TRUE),
        -- Optional Chairmanship (Joint Ticket)
        ('demo', v_ct_chair, v_p1, 'Demo Chair Candidate 1', 'Demo Vice-Chair 1', TRUE, TRUE),
        ('demo', v_ct_chair, v_p2, 'Demo Chair Candidate 2', 'Demo Vice-Chair 2', TRUE, TRUE)
      ON CONFLICT (environment, contest_id, party_id) DO NOTHING;

      -- Practice Demo Registered Voter Figures (Demo Environment Only)
      INSERT INTO public.registered_voter_statistics (environment, election_id, area_council_id, registered_voters, source_note) VALUES
        ('demo', v_elec_id, v_amac, 450000, 'DEMO PRACTICE FIGURE ONLY'),
        ('demo', v_elec_id, v_bwari, 210000, 'DEMO PRACTICE FIGURE ONLY'),
        ('demo', v_elec_id, v_gwag, 175000, 'DEMO PRACTICE FIGURE ONLY'),
        ('demo', v_elec_id, v_kuje, 130000, 'DEMO PRACTICE FIGURE ONLY'),
        ('demo', v_elec_id, v_kwali, 110000, 'DEMO PRACTICE FIGURE ONLY'),
        ('demo', v_elec_id, v_abaji, 95000, 'DEMO PRACTICE FIGURE ONLY')
      ON CONFLICT (environment, election_id, area_council_id) DO NOTHING;
    END IF;
  END LOOP;
END $$;

-- Refresh Supabase PostgREST schema cache
NOTIFY pgrst, 'reload schema';
