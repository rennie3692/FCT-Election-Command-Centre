/**
 * End-to-End Mock Election & Security Verification Script for FCT-ECC
 * Run with: npx tsx scripts/verify-mock-election.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_INACTIVITY_TIMEOUT_MINUTES,
  DEFAULT_STAFF_ENVIRONMENT,
  isLocalhostOrigin,
  sanitizeHttpOrigin,
} from '../src/lib/appConfig';
import {
  calculateContestAggregate,
  deriveElectionMode,
  isVerifiedResult,
  validateResultSubmission,
} from '../src/lib/calculations';
import {
  buildCandidateImportPreview,
  parseCandidateSpreadsheetBuffer,
  validateHttpsUrl,
  validatePartyLogoFile,
  validatePartyLogoUrl,
} from '../src/lib/candidateImport';
import { buildWatIsoTimestamp, extractWatDateAndTime } from '../src/lib/fctGeography';
import { OFFICIAL_INEC_PARTY_LOGOS } from '../src/lib/partyLogos';
import { compileReportData } from '../src/lib/reports';
import type {
  AreaCouncil,
  Candidate,
  Constituency,
  ContestGeographicalAssignment,
  CurrentAcceptedResult,
  DashboardSnapshot,
  Election,
  ElectoralContest,
  OfficialDeclaration,
  PoliticalParty,
  RegisteredVoterStatistic,
} from '../src/types/election';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    console.error('      ', err instanceof Error ? err.message : err);
  }
}

// --- Fixture Data: 6 FCT Area Councils ---
const councils: AreaCouncil[] = [
  { id: 'ac-abaji', code: 'ABAJI', name: 'Abaji Area Council', short_name: 'Abaji', display_order: 1, is_active: true },
  { id: 'ac-amac', code: 'AMAC', name: 'Abuja Municipal Area Council', short_name: 'AMAC', display_order: 2, is_active: true },
  { id: 'ac-bwari', code: 'BWARI', name: 'Bwari Area Council', short_name: 'Bwari', display_order: 3, is_active: true },
  { id: 'ac-gwag', code: 'GWAGWALADA', name: 'Gwagwalada Area Council', short_name: 'Gwagwalada', display_order: 4, is_active: true },
  { id: 'ac-kuje', code: 'KUJE', name: 'Kuje Area Council', short_name: 'Kuje', display_order: 5, is_active: true },
  { id: 'ac-kwali', code: 'KWALI', name: 'Kwali Area Council', short_name: 'Kwali', display_order: 6, is_active: true },
];

const parties: PoliticalParty[] = [
  { id: 'p-1', environment: 'demo', name: 'Fictional Party Alpha', abbreviation: 'FPA', logo_url: null, color_hex: '#007A4D', ballot_order: 1, is_active: true },
  { id: 'p-2', environment: 'demo', name: 'Fictional Party Beta', abbreviation: 'FPB', logo_url: null, color_hex: '#1D4ED8', ballot_order: 2, is_active: true },
  { id: 'p-3', environment: 'demo', name: 'Fictional Party Gamma', abbreviation: 'FPG', logo_url: null, color_hex: '#B45309', ballot_order: 3, is_active: true },
];

const presContest: ElectoralContest = {
  id: 'ct-pres',
  environment: 'demo',
  election_id: 'el-2027',
  constituency_id: 'const-fct',
  category: 'presidential',
  title: '2027 Presidential Election — FCT',
  ward_name: null,
  election_date: '2027-02-20',
  is_enabled: true,
  is_optional: false,
  display_order: 1,
};

const horAmacBwari: ElectoralContest = {
  id: 'ct-hor-1',
  environment: 'demo',
  election_id: 'el-2027',
  constituency_id: 'const-hor-1',
  category: 'house_of_reps',
  title: 'House of Representatives — AMAC / Bwari Federal Constituency',
  ward_name: null,
  election_date: '2027-02-20',
  is_enabled: true,
  is_optional: false,
  display_order: 3,
};

const candidates: Candidate[] = [
  { id: 'c-1', environment: 'demo', contest_id: 'ct-pres', party_id: 'p-1', full_name: 'Amina Yusuf', running_mate_name: 'Tunde Ade', is_eligible: true, is_active: true },
  { id: 'c-2', environment: 'demo', contest_id: 'ct-pres', party_id: 'p-2', full_name: 'Emeka Obi', running_mate_name: 'Musa Danjuma', is_eligible: true, is_active: true },
  { id: 'c-3', environment: 'demo', contest_id: 'ct-pres', party_id: 'p-3', full_name: 'Bola Kolawole', running_mate_name: 'Grace Ojo', is_eligible: true, is_active: true },
  { id: 'c-hor-1', environment: 'demo', contest_id: 'ct-hor-1', party_id: 'p-1', full_name: 'Sadiq Ibrahim', running_mate_name: null, is_eligible: true, is_active: true },
  { id: 'c-hor-2', environment: 'demo', contest_id: 'ct-hor-1', party_id: 'p-2', full_name: 'Ngozi Eze', running_mate_name: null, is_eligible: true, is_active: true },
];

const geoAssignments: ContestGeographicalAssignment[] = [
  ...councils.map((c, idx) => ({ id: `g-pres-${idx}`, environment: 'demo' as const, contest_id: 'ct-pres', area_council_id: c.id })),
  { id: 'g-hor-amac', environment: 'demo', contest_id: 'ct-hor-1', area_council_id: 'ac-amac' },
  { id: 'g-hor-bwari', environment: 'demo', contest_id: 'ct-hor-1', area_council_id: 'ac-bwari' },
];

const registeredVoters: RegisteredVoterStatistic[] = [
  { id: 'rv-1', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-abaji', registered_voters: 60000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
  { id: 'rv-2', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-amac', registered_voters: 500000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
  { id: 'rv-3', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-bwari', registered_voters: 200000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
  { id: 'rv-4', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-gwag', registered_voters: 120000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
  { id: 'rv-5', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-kuje', registered_voters: 90000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
  { id: 'rv-6', environment: 'demo', election_id: 'el-2027', area_council_id: 'ac-kwali', registered_voters: 70000, source_note: 'Mock', updated_at: '2027-02-01T00:00:00Z' },
];

function makeResult(
  councilId: string,
  votes: [number, number, number],
  rejected: number,
  accredited: number,
  registered: number,
  status: CurrentAcceptedResult['reporting_status'] = 'complete',
  verified = false
): CurrentAcceptedResult {
  const valid = votes[0] + votes[1] + votes[2];
  return {
    id: `res-${councilId}`,
    environment: 'demo',
    contest_id: 'ct-pres',
    area_council_id: councilId,
    submission_id: `sub-${councilId}`,
    current_version: 1,
    reporting_status: status,
    registered_voters: registered,
    accredited_voters: accredited,
    valid_votes: valid,
    rejected_ballots: rejected,
    total_votes_cast: valid + rejected,
    party_votes: [
      { candidate_id: 'c-1', party_id: 'p-1', candidate_name: 'Amina Yusuf', party_abbreviation: 'FPA', party_name: 'Fictional Party Alpha', party_color: '#007A4D', party_logo_url: null, ballot_order: 1, votes: votes[0] },
      { candidate_id: 'c-2', party_id: 'p-2', candidate_name: 'Emeka Obi', party_abbreviation: 'FPB', party_name: 'Fictional Party Beta', party_color: '#1D4ED8', party_logo_url: null, ballot_order: 2, votes: votes[1] },
      { candidate_id: 'c-3', party_id: 'p-3', candidate_name: 'Bola Kolawole', party_abbreviation: 'FPG', party_name: 'Fictional Party Gamma', party_color: '#B45309', party_logo_url: null, ballot_order: 3, votes: votes[2] },
    ],
    verified_by: verified ? 'admin-1' : null,
    verified_at: verified ? '2027-02-20T18:00:00Z' : null,
    verified_version: verified ? 1 : null,
    is_locked: false,
    locked_declaration_id: null,
    published_at: '2027-02-20T17:00:00Z',
    updated_at: '2027-02-20T17:00:00Z',
  };
}

async function main() {
  console.log('=== FCT-ECC End-to-End Mock Election & Security Verification ===\n');

  await runTest('1. Mock Election Aggregation across 5 reporting councils + 1 awaiting (Kwali)', () => {
    const results = [
      makeResult('ac-abaji', [12000, 10000, 3000], 500, 26000, 60000, 'complete', true),
      makeResult('ac-amac', [100000, 80000, 20000], 4000, 210000, 500000, 'partial', false),
      makeResult('ac-bwari', [45000, 40000, 15000], 2000, 105000, 200000, 'complete', true),
      makeResult('ac-gwag', [22000, 25000, 8000], 1000, 58000, 120000, 'complete', true),
      makeResult('ac-kuje', [18000, 15000, 7000], 800, 42000, 90000, 'disputed', false), // Disputed -> must be excluded from totals!
    ];

    const agg = calculateContestAggregate({
      contest: presContest,
      areaCouncils: councils,
      contestGeoAssignments: geoAssignments,
      parties,
      candidates,
      registeredVoters,
      currentResults: results,
      declarations: [],
    });

    // 4 non-disputed councils reported; Kuje disputed excluded; Kwali awaiting
    assert.equal(agg.reportedCouncilCount, 4);
    assert.equal(agg.disputedCouncilCount, 1);
    assert.equal(agg.applicableCouncilCount, 6);
    assert.equal(agg.totalValidVotes, 25000 + 200000 + 100000 + 55000); // 380,000
    assert.equal(agg.totalRejectedBallots, 500 + 4000 + 2000 + 1000); // 7,500
    assert.equal(agg.leadingCandidates[0].partyAbbreviation, 'FPA');
    assert.equal(agg.leadingCandidates[0].votes, 179000);
    assert.equal(agg.voteMargin, 179000 - 155000); // 24,000
    assert.equal(agg.isTie, false);
    assert.equal(agg.isFinalTurnout, false);
    // Verify official ballot order preserved (1, 2, 3)
    assert.deepEqual(
      agg.standings.map((s) => s.ballotOrder),
      [1, 2, 3]
    );
    // Verify percentages sum cleanly to 100%
    const sumPct = agg.standings.reduce((acc, s) => acc + (s.voteSharePercent ?? 0), 0);
    assert.ok(Math.abs(sumPct - 100) < 0.0001, `Expected 100%, got ${sumPct}`);
  });

  await runTest('2. House of Representatives Constituency Isolation (AMAC/Bwari only)', () => {
    const agg = calculateContestAggregate({
      contest: horAmacBwari,
      areaCouncils: councils,
      contestGeoAssignments: geoAssignments,
      parties,
      candidates,
      registeredVoters,
      currentResults: [],
      declarations: [],
    });
    assert.equal(agg.applicableCouncilCount, 2);
    const applicableCodes = agg.councilSummaries.filter((c) => c.isApplicable).map((c) => c.areaCouncil.code).sort();
    assert.deepEqual(applicableCodes, ['AMAC', 'BWARI']);
  });

  await runTest('3. Tie Detection & Verification Version Check', () => {
    const tiedRes = makeResult('ac-amac', [50000, 50000, 10000], 500, 115000, 500000, 'complete', true);
    assert.equal(isVerifiedResult(tiedRes), true);
    const staleVerified = { ...tiedRes, current_version: 2 };
    assert.equal(isVerifiedResult(staleVerified), false);

    const agg = calculateContestAggregate({
      contest: presContest,
      areaCouncils: councils,
      contestGeoAssignments: geoAssignments,
      parties,
      candidates,
      registeredVoters,
      currentResults: [tiedRes],
      declarations: [],
    });
    assert.equal(agg.isTie, true);
    assert.equal(agg.leadingCandidates.length, 2);
    assert.equal(agg.voteMargin, 0);
  });

  await runTest('4. Result Validation & Downward Correction Detection', () => {
    const prev = makeResult('ac-amac', [50000, 40000, 10000], 1000, 105000, 500000);

    // Valid consistent update (higher votes)
    const ok = validateResultSubmission({
      registeredVoters: 500000,
      accreditedVoters: 120000,
      manualValidVotes: 115000,
      rejectedBallots: 1200,
      totalVotesCast: 116200,
      partyVotes: [
        { candidate_id: 'c-1', votes: 60000 },
        { candidate_id: 'c-2', votes: 43000 },
        { candidate_id: 'c-3', votes: 12000 },
      ],
      previousAccepted: prev,
    });
    assert.equal(ok.isValid, true);
    assert.equal(ok.isDownwardCorrection, false);
    assert.equal(ok.discrepancies.length, 0);

    // Downward correction detected
    const downward = validateResultSubmission({
      registeredVoters: 500000,
      accreditedVoters: 105000,
      manualValidVotes: 95000,
      rejectedBallots: 1000,
      totalVotesCast: 96000,
      partyVotes: [
        { candidate_id: 'c-1', votes: 45000 },
        { candidate_id: 'c-2', votes: 40000 },
        { candidate_id: 'c-3', votes: 10000 },
      ],
      previousAccepted: prev,
    });
    assert.equal(downward.isValid, true);
    assert.equal(downward.isDownwardCorrection, true);

    // Inconsistent math caught
    const invalid = validateResultSubmission({
      registeredVoters: 1000,
      accreditedVoters: 1200, // > registered!
      manualValidVotes: 900,
      rejectedBallots: 100,
      totalVotesCast: 1300, // != 900+100 and > accredited!
      partyVotes: [{ candidate_id: 'c-1', votes: 800 }], // != 900!
      previousAccepted: null,
    });
    assert.equal(invalid.isValid, false);
    assert.ok(invalid.discrepancies.length >= 3);
  });

  await runTest('5. Nigerian Time (WAT, UTC+1) Countdown & Automatic Phase Transitions', () => {
    const iso = buildWatIsoTimestamp('2027-02-20', '08:00');
    assert.equal(iso, '2027-02-20T08:00:00+01:00');

    const baseElection: Election = {
      id: 'el-2027',
      environment: 'production',
      election_year: 2027,
      title: '2027 FCT General Elections',
      election_date: null,
      live_start_at: null,
      mode_override: 'auto',
      is_enabled: true,
    };

    const unscheduledContest: ElectoralContest = {
      ...presContest,
      election_date: null,
    };

    // Unconfigured election & contest date -> must stay pre_election (never invent a date)
    assert.equal(
      deriveElectionMode({
        election: baseElection,
        contests: [unscheduledContest],
        declarations: [],
        activeContest: unscheduledContest,
        now: new Date('2027-06-01T12:00:00Z'),
      }),
      'pre_election'
    );

    // Contest-specific date override (2027-02-20 08:00 WAT)
    assert.equal(
      deriveElectionMode({
        election: baseElection,
        contests: [presContest],
        declarations: [],
        activeContest: presContest,
        now: new Date('2027-02-20T06:59:59Z'),
      }),
      'pre_election'
    );
    assert.equal(
      deriveElectionMode({
        election: baseElection,
        contests: [presContest],
        declarations: [],
        activeContest: presContest,
        now: new Date('2027-02-20T07:00:00Z'),
      }),
      'live'
    );

    const scheduled: Election = { ...baseElection, election_date: '2027-02-20', live_start_at: iso };
    const extracted = extractWatDateAndTime(scheduled);
    assert.equal(extracted.date, '2027-02-20');
    assert.equal(extracted.time, '08:00');

    // 1 second before 08:00 WAT (06:59:59 UTC) -> pre_election
    assert.equal(
      deriveElectionMode({ election: scheduled, contests: [presContest], declarations: [], now: new Date('2027-02-20T06:59:59Z') }),
      'pre_election'
    );

    // Exactly 08:00 WAT (07:00:00 UTC) -> automatically transitions to live
    assert.equal(
      deriveElectionMode({ election: scheduled, contests: [presContest], declarations: [], now: new Date('2027-02-20T07:00:00Z') }),
      'live'
    );

    // All enabled contests officially declared -> automatically transitions to final
    const activeDecl: OfficialDeclaration = {
      id: 'decl-1',
      environment: 'production',
      contest_id: 'ct-pres',
      area_council_id: null,
      declared_winner_candidate_id: 'c-1',
      declared_figures: {},
      declaration_time: '2027-02-21T10:00:00Z',
      source_reference: 'INEC Form EC8D',
      declared_by: 'admin-1',
      is_active: true,
      reopened_by: null,
      reopened_at: null,
      reopen_reason: null,
    };
    assert.equal(
      deriveElectionMode({ election: scheduled, contests: [presContest], declarations: [activeDecl], now: new Date('2027-02-21T12:00:00Z') }),
      'final'
    );

    // If Super Admin reopens declaration -> reverts to live
    assert.equal(
      deriveElectionMode({
        election: scheduled,
        contests: [presContest],
        declarations: [{ ...activeDecl, is_active: false, reopen_reason: 'Recount' }],
        now: new Date('2027-02-21T12:00:00Z'),
      }),
      'live'
    );
  });

  await runTest('6. Practice Mode Report Compilation Carries Prominent PRACTICE MODE Labels', () => {
    const demoSnapshot: DashboardSnapshot = {
      environment: 'demo',
      election: null,
      areaCouncils: councils,
      constituencies: [],
      contests: [presContest],
      contestGeoAssignments: geoAssignments,
      parties,
      candidates,
      registeredVoters,
      currentResults: [makeResult('ac-amac', [10000, 8000, 2000], 200, 21000, 500000)],
      declarations: [],
      incidents: [],
      activityFeed: [],
      settings: {
        id: 1,
        inactivity_timeout_minutes: 30,
        tv_rotation_interval_seconds: 15,
        incident_categories: [],
        public_disclaimer: 'Independent platform',
        schema_version: '1.0.0',
        updated_at: '2027-02-20T00:00:00Z',
      },
      fetchedAt: '2027-02-20T18:00:00Z',
    };

    const report = compileReportData(demoSnapshot, {
      contestId: '',
      constituencyId: '',
      areaCouncilId: '',
      partyId: '',
      reportingStatus: '',
      reportScope: 'public_summary',
    });

    assert.ok(report.reportTitle.startsWith('[PRACTICE MODE]'));
    assert.ok(report.environmentLabel.includes('PRACTICE MODE'));
    assert.ok(report.disclaimer.includes('PRACTICE MODE'));
    assert.equal(report.summaryRows.length, 6);
  });

  await runTest('7. Security Check: Frontend Source & Production Bundle Never Expose Service-Role Secret', () => {
    const distDir = path.resolve(process.cwd(), 'dist');
    const srcDir = path.resolve(process.cwd(), 'src');
    assert.ok(fs.existsSync(distDir), 'dist directory must exist after build');
    const walk = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      return entries.flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
      });
    };

    // 1. Check all built client assets in dist/
    const distFiles = walk(distDir).filter((f) => f.endsWith('.js') || f.endsWith('.html'));
    for (const file of distFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !content.includes('SUPABASE_SERVICE_ROLE_KEY'),
        `Found SUPABASE_SERVICE_ROLE_KEY reference in client asset ${file}`
      );
      assert.ok(
        !/sb_secret_[A-Za-z0-9_-]{12,}/.test(content),
        `Found actual sb_secret_ key token in client asset ${file}`
      );
      assert.ok(
        !content.includes('"role":"service_role"'),
        `Found service_role JWT claim in client asset ${file}`
      );
    }

    // 2. Check all frontend source files in src/
    const srcFiles = walk(srcDir).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !content.includes('SUPABASE_SERVICE_ROLE_KEY'),
        `Found SUPABASE_SERVICE_ROLE_KEY in frontend source ${file}`
      );
      assert.ok(
        !content.includes('service_role'),
        `Found service_role in frontend source ${file}`
      );
      assert.ok(
        !content.includes('auth.admin'),
        `Found auth.admin call in frontend source ${file}`
      );
    }
  });

  await runTest('8. Live Express Backend Server Security & Route Verification (port 3000)', async () => {
    const base = 'http://127.0.0.1:3000';

    // Public route /
    const pubRes = await fetch(`${base}/`);
    assert.equal(pubRes.status, 200);
    const pubHtml = await pubRes.text();
    assert.ok(pubHtml.includes('FCT Election Command Centre'));
    assert.ok(pubHtml.includes('family=Inter'));

    // Management route /manage
    const manageRes = await fetch(`${base}/manage`);
    assert.equal(manageRes.status, 200);

    // Bootstrap status API + automatic application URL detection
    const statusRes = await fetch(`${base}/api/admin/bootstrap-status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      serviceRoleReady: boolean;
      needsInitialAdmin: boolean;
      appUrl?: string;
    };
    assert.equal(typeof statusJson.serviceRoleReady, 'boolean');
    assert.equal(typeof statusJson.needsInitialAdmin, 'boolean');
    assert.ok(
      typeof statusJson.appUrl === 'string' && /^https?:\/\/[^/\s]+$/.test(statusJson.appUrl),
      `Expected valid auto-detected appUrl, got ${statusJson.appUrl}`
    );

    // Built-in simplified configuration defaults
    assert.equal(DEFAULT_STAFF_ENVIRONMENT, 'demo');
    assert.equal(DEFAULT_INACTIVITY_TIMEOUT_MINUTES, 30);

    // Unauthorized staff creation must fail (401 or 503 when service role unset)
    const unauthCreate = await fetch(`${base}/api/admin/staff/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Hacker', email: 'h@example.com', password: 'Password123', roleCode: 'super_admin' }),
    });
    assert.ok(unauthCreate.status === 401 || unauthCreate.status === 503, `Expected 401/503, got ${unauthCreate.status}`);

    // Forged bearer token must fail (401 or 503)
    const forgedCreate = await fetch(`${base}/api/admin/staff/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake.jwt.token' },
      body: JSON.stringify({ fullName: 'Hacker', email: 'h@example.com', password: 'Password123', roleCode: 'admin' }),
    });
    assert.ok(forgedCreate.status === 401 || forgedCreate.status === 503, `Expected 401/503, got ${forgedCreate.status}`);

    // Unauthorized password reset must fail (401 or 503)
    const unauthReset = await fetch(`${base}/api/admin/staff/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: '00000000-0000-0000-0000-000000000000', newPassword: 'NewPassword123' }),
    });
    assert.ok(unauthReset.status === 401 || unauthReset.status === 503, `Expected 401/503, got ${unauthReset.status}`);
  });

  await runTest('9. Simplified Self-Registration, Auto-Activation SQL, Redirect URL & Auth Safeguards', () => {
    const migrationPath = path.resolve(process.cwd(), 'supabase/migrations/006_simplified_self_registration.sql');
    assert.ok(fs.existsSync(migrationPath), '006_simplified_self_registration.sql must exist');
    const sql = fs.readFileSync(migrationPath, 'utf8');

    // SQL trigger, default role, deactivation guard & RPC requirements
    assert.ok(sql.includes("ALTER COLUMN role_code SET DEFAULT 'data_entry_officer'"));
    assert.ok(sql.includes('trg_user_profiles_deactivation_stamp'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.handle_new_auth_user()'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.handle_auth_user_email_confirmed()'));
    assert.ok(sql.includes('AFTER UPDATE OF email_confirmed_at ON auth.users'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.sync_confirmed_profile()'));
    assert.ok(sql.includes("'data_entry_officer'"));
    assert.ok(sql.includes("WHEN public.user_profiles.role_code IN ('super_admin', 'admin')"));
    assert.ok(sql.includes('deactivated_at IS NULL'));
    assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.sync_confirmed_profile() FROM PUBLIC, anon'));
    assert.ok(sql.includes("NOTIFY pgrst, 'reload schema'"));

    // Published redirect URL sanitization & localhost detection
    assert.equal(isLocalhostOrigin('http://localhost:3000'), true);
    assert.equal(isLocalhostOrigin('http://127.0.0.1:3000'), true);
    assert.equal(isLocalhostOrigin('https://fct-ecc.example.org'), false);
    assert.equal(sanitizeHttpOrigin('https://fct-ecc.example.org/manage?x=1'), 'https://fct-ecc.example.org');
    assert.equal(sanitizeHttpOrigin('javascript:alert(1)'), '');
    assert.equal(sanitizeHttpOrigin('data:text/html,hi'), '');

    // Supabase client must hydrate email confirmation & recovery URLs
    const sbClientCode = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/supabase.ts'), 'utf8');
    assert.ok(sbClientCode.includes('detectSessionInUrl: true'), 'detectSessionInUrl must be enabled');

    // App.tsx must preserve query params (?code= / ?token_hash=) and hash when routing callbacks to /manage
    const appCode = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(appCode.includes("params.has('code')"), 'App.tsx must detect PKCE ?code= callbacks');
    assert.ok(appCode.includes('`/manage${search}${hash}`'), 'App.tsx must preserve search + hash on callback redirect');

    // Registration UI must support Create account, Forgot password, and never allow public admin signup
    const signInCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/manage/ManageSignIn.tsx'), 'utf8');
    assert.ok(signInCode.includes('Create account'), 'Create account option must exist on Staff Sign In');
    assert.ok(signInCode.includes('Forgot password'), 'Forgot password option must exist on Staff Sign In');
    assert.ok(!signInCode.includes('requested_role'), 'No requested role selection allowed in registration UI');
    assert.ok(!signInCode.includes('Pending approval'), 'No manual pending approval screen allowed');

    // AuthContext signUp must use published redirect resolver and never pass client-side role elevation
    const authCtxCode = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AuthContext.tsx'), 'utf8');
    assert.ok(authCtxCode.includes('resolveManagePortalUrl'), 'AuthContext must resolve published app redirect URL');
    assert.ok(authCtxCode.includes('sync_confirmed_profile'), 'AuthContext must call sync_confirmed_profile safety net');
    assert.ok(authCtxCode.includes('PASSWORD_RECOVERY'), 'AuthContext must handle PASSWORD_RECOVERY events');
    assert.ok(!authCtxCode.includes('requested_role'), 'AuthContext must not pass requested_role metadata');

    // ManageStaffView must not contain manual staff approval buttons or screens
    const staffViewCode = fs.readFileSync(path.resolve(process.cwd(), 'src/components/manage/ManageStaffView.tsx'), 'utf8');
    assert.ok(!staffViewCode.includes('Pending approval'), 'ManageStaffView must not show Pending approval');
    assert.ok(!staffViewCode.includes('requested_role_code'), 'ManageStaffView must not reference requested_role_code');
  });

  await runTest('10. Official INEC 31 Oct 2026 Candidate Integration, Import Preview & Security Guards', async () => {
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/007_official_2027_candidates.sql');
    const csvPath = path.resolve(process.cwd(), 'supabase/data/inec_2027_fct_official_candidates_2026_10_31.csv');
    assert.ok(fs.existsSync(sqlPath), '007_official_2027_candidates.sql must exist');
    assert.ok(fs.existsSync(csvPath), 'inec_2027_fct_official_candidates_2026_10_31.csv must exist');

    const sql = fs.readFileSync(sqlPath, 'utf8');
    const sqlNoComments = sql.replace(/--.*$/gm, '');
    assert.ok(sql.includes('BEGIN;') && sql.includes('COMMIT;'), 'Migration 007 must run inside an atomic transaction');
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.candidate_audit_history'));
    assert.ok(sql.includes('GRANT SELECT ON public.candidate_audit_history TO authenticated;'));
    assert.ok(sql.includes('REVOKE ALL ON public.candidate_audit_history FROM PUBLIC, anon;'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.guard_candidate_integrity()'));
    assert.ok(sql.includes("candidate_status = 'court_order_pending'"));
    assert.ok(sql.includes("'party-logos'"));
    assert.ok(
      sql.includes("public.has_effective_permission('manage_parties_candidates')"),
      'Storage policies must reference public.has_effective_permission from Migration 002'
    );
    assert.ok(
      !sqlNoComments.includes('public.has_permission('),
      'Migration 007 must not call non-existent public.has_permission()'
    );
    assert.ok(
      !/INSERT INTO public\.audit_logs[\s\S]*?NEW\.id::TEXT,\s*\n\s*format/i.test(sqlNoComments),
      'audit_logs.entity_id is UUID (Migration 001) and must receive NEW.id, not NEW.id::TEXT'
    );
    assert.ok(
      sql.includes("ALTER PUBLICATION supabase_realtime ADD TABLE public.political_parties"),
      'Migration 007 must ensure political_parties is in supabase_realtime'
    );
    assert.ok(
      sql.includes("ALTER PUBLICATION supabase_realtime ADD TABLE public.candidates"),
      'Migration 007 must ensure candidates is in supabase_realtime'
    );
    assert.ok(
      sql.includes("COALESCE(MAX(ballot_order), 0) + 100"),
      'Migration 007 must dynamically offset ballot_order to avoid unique collisions'
    );
    assert.equal(
      (sqlNoComments.match(/\bDO\s+\$\$/g) ?? []).length,
      (sqlNoComments.match(/\bEND\s+\$\$;/g) ?? []).length,
      'Every DO $$ block in Migration 007 must close cleanly with END $$;'
    );
    assert.ok(!/governorship|state_house_of_assembly/i.test(sqlNoComments));

    // Parse the official CSV dataset via the real spreadsheet importer
    const csvBuf = fs.readFileSync(csvPath);
    const arrayBuffer = csvBuf.buffer.slice(csvBuf.byteOffset, csvBuf.byteOffset + csvBuf.byteLength);
    const rows = await parseCandidateSpreadsheetBuffer(arrayBuffer, 'inec_2027_fct_official_candidates_2026_10_31.csv');

    assert.equal(rows.length, 76, `Expected 76 total rows (75 named + 1 court order), got ${rows.length}`);

    const presRows = rows.filter((r) => r.contestCode === 'FCT-PRES');
    const senRows = rows.filter((r) => r.contestCode === 'FCT-SEN');
    const horAbRows = rows.filter((r) => r.contestCode === 'FCT-HOR-AMAC-BWARI');
    const horAgkkRows = rows.filter((r) => r.contestCode === 'FCT-HOR-AGKK');

    assert.equal(presRows.filter((r) => r.candidateStatus === 'active').length, 18, 'Expected 18 named Presidential tickets');
    assert.equal(presRows.filter((r) => r.candidateStatus === 'court_order_pending').length, 1, 'Expected 1 Presidential Party A court-order entry');
    assert.equal(presRows.filter((r) => r.candidateStatus === 'active' && Boolean(r.runningMateName)).length, 18, 'All 18 named Presidential tickets must include running mates');
    assert.equal(senRows.length, 20, 'Expected 20 FCT Senatorial candidates');
    assert.equal(horAbRows.length, 21, 'Expected 21 AMAC/Bwari HoR candidates');
    assert.equal(horAgkkRows.length, 16, 'Expected 16 Abaji/Gwagwalada/Kuje/Kwali HoR candidates');

    const distinctParties = new Set(rows.map((r) => r.partyAbbreviation));
    assert.equal(distinctParties.size, 21, `Expected 21 distinct political parties, got ${distinctParties.size}`);

    // Verify every single candidate code from CSV exists in Migration 007 SQL
    for (const r of rows) {
      assert.ok(sql.includes(`'${r.candidateCode}'`), `Migration 007 missing candidate_code ${r.candidateCode}`);
    }

    // Verify import preview engine against all 4 official FCT contests
    const mockConstituencies: Constituency[] = [
      { id: 'c-pres', environment: 'production', code: 'FCT-PRES', name: 'Federal Capital Territory (Presidential)', category: 'presidential', area_council_id: null, ward_name: null, is_active: true },
      { id: 'c-sen', environment: 'production', code: 'FCT-SEN', name: 'FCT Senatorial District', category: 'senatorial', area_council_id: null, ward_name: null, is_active: true },
      { id: 'c-hor-ab', environment: 'production', code: 'FCT-HOR-AMAC-BWARI', name: 'AMAC / Bwari Federal Constituency', category: 'house_of_reps', area_council_id: null, ward_name: null, is_active: true },
      { id: 'c-hor-agkk', environment: 'production', code: 'FCT-HOR-AGKK', name: 'Abaji / Gwagwalada / Kuje / Kwali Federal Constituency', category: 'house_of_reps', area_council_id: null, ward_name: null, is_active: true },
    ];
    const mockContests: ElectoralContest[] = [
      { id: 'ct-pres', environment: 'production', election_id: 'el-2027', constituency_id: 'c-pres', category: 'presidential', title: 'Presidential Election', ward_name: null, election_date: '2027-01-16', is_enabled: true, is_optional: false, display_order: 1 },
      { id: 'ct-sen', environment: 'production', election_id: 'el-2027', constituency_id: 'c-sen', category: 'senatorial', title: 'FCT Senatorial Election', ward_name: null, election_date: '2027-01-16', is_enabled: true, is_optional: false, display_order: 2 },
      { id: 'ct-hor-ab', environment: 'production', election_id: 'el-2027', constituency_id: 'c-hor-ab', category: 'house_of_reps', title: 'House of Representatives — AMAC/Bwari', ward_name: null, election_date: '2027-01-16', is_enabled: true, is_optional: false, display_order: 3 },
      { id: 'ct-hor-agkk', environment: 'production', election_id: 'el-2027', constituency_id: 'c-hor-agkk', category: 'house_of_reps', title: 'House of Representatives — Abaji/Gwagwalada/Kuje/Kwali', ward_name: null, election_date: '2027-01-16', is_enabled: true, is_optional: false, display_order: 4 },
    ];

    const initialPreview = buildCandidateImportPreview({
      rows,
      contests: mockContests,
      constituencies: mockConstituencies,
      parties: [],
      candidates: [],
      resultLinkedCandidateIds: new Set(),
    });
    assert.equal(initialPreview.errorCount, 0, 'Official INEC CSV must have zero validation errors');
    assert.equal(initialPreview.createCount, 76, 'All 76 official entries should classify as new on empty DB');

    // Verify result-linked protection blocks silent overwrite on bulk import
    const apcParty: PoliticalParty = {
      id: 'p-apc', environment: 'production', name: 'All Progressives Congress', abbreviation: 'APC', logo_url: null, color_hex: '#1F4D3A', ballot_order: 6, is_active: true,
    };
    const existingApc: Candidate = {
      id: 'cand-pres-apc', environment: 'production', contest_id: 'ct-pres', party_id: 'p-apc', candidate_code: 'INEC-2027-PRES-APC', full_name: 'EXISTING LINKED NAME', running_mate_name: 'EXISTING RM', candidate_status: 'active', is_eligible: true, is_active: true,
    };
    const protectedPreview = buildCandidateImportPreview({
      rows: [rows.find((r) => r.candidateCode === 'INEC-2027-PRES-APC')!],
      contests: mockContests,
      constituencies: mockConstituencies,
      parties: [apcParty],
      candidates: [existingApc],
      resultLinkedCandidateIds: new Set(['cand-pres-apc']),
    });
    assert.equal(protectedPreview.blockedCount, 1, 'Candidate linked to results must be blocked from silent bulk overwrite');
    assert.equal(protectedPreview.updateCount, 0);

    // Verify court_order_pending is excluded from standings/vote math but exposed transparently in unresolvedCandidates
    const accordParty: PoliticalParty = {
      id: 'p-a', environment: 'production', name: 'Accord', abbreviation: 'A', logo_url: null, color_hex: '#334155', ballot_order: 1, is_active: true,
    };
    const courtOrderCand: Candidate = {
      id: 'cand-pres-a', environment: 'production', contest_id: 'ct-pres', party_id: 'p-a', candidate_code: 'INEC-2027-PRES-A', full_name: 'Candidate Withheld (Court Order)', running_mate_name: null, candidate_status: 'court_order_pending', is_eligible: false, is_active: true, official_remarks: 'COURT ORDER',
    };
    const presAggWithCourtOrder = calculateContestAggregate({
      contest: presContest,
      areaCouncils: councils,
      contestGeoAssignments: geoAssignments,
      parties: [accordParty, ...parties],
      candidates: [courtOrderCand, ...candidates],
      registeredVoters,
      currentResults: [makeResult('ac-amac', [1000, 500, 500], 50, 2100, 500000)],
      declarations: [],
    });
    assert.equal(presAggWithCourtOrder.standings.length, 3, 'Unresolved court-order candidate must NOT enter eligible vote standings');
    assert.equal(presAggWithCourtOrder.unresolvedCandidates.length, 1, 'Unresolved court-order candidate must appear in unresolvedCandidates notice');
    assert.equal(presAggWithCourtOrder.unresolvedCandidates[0].partyAbbreviation, 'A');

    // Verify all 21 official INEC party logo raster binaries exist, match SQL, and have valid PNG/JPEG/WEBP magic bytes
    const logoEntries = Object.entries(OFFICIAL_INEC_PARTY_LOGOS);
    assert.equal(logoEntries.length, 21, 'All 21 official INEC political parties must have verified bundled logos');
    for (const [abbr, relPath] of logoEntries) {
      assert.ok(distinctParties.has(abbr), `Unexpected party abbreviation ${abbr} in OFFICIAL_INEC_PARTY_LOGOS`);
      assert.ok(sql.includes(`'${relPath}'`), `Migration 007 must reference verified logo path ${relPath} for ${abbr}`);
      assert.equal(validatePartyLogoUrl(relPath), relPath, `Verified bundled logo path ${relPath} must pass validator`);
      const diskPath = path.resolve(process.cwd(), 'public', relPath.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Bundled party logo file missing on disk: ${diskPath}`);
      const buf = fs.readFileSync(diskPath);
      assert.ok(buf.length > 500 && buf.length <= 2 * 1024 * 1024, `Logo ${relPath} size out of valid bounds (${buf.length} bytes)`);
      const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
      const isWebp = buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP';
      assert.ok(isPng || isJpg || isWebp, `Logo ${relPath} does not have valid PNG/JPEG/WEBP magic bytes`);
    }

    // Verify URL & party logo upload security guards
    assert.equal(validateHttpsUrl('https://inecnigeria.org/doc.pdf'), 'https://inecnigeria.org/doc.pdf');
    assert.equal(validatePartyLogoUrl('/party-logos/apc.jpg'), '/party-logos/apc.jpg');
    assert.equal(validatePartyLogoUrl('https://cdn.example.org/logo.png'), 'https://cdn.example.org/logo.png');
    assert.throws(() => validatePartyLogoUrl('/party-logos/../secret.png'));
    assert.throws(() => validatePartyLogoUrl('/party-logos/evil.svg'));
    assert.throws(() => validatePartyLogoUrl('//evil.example.com/logo.png'));
    assert.throws(() => validateHttpsUrl('javascript:alert(1)'));
    assert.throws(() => validateHttpsUrl('data:text/html,<script>alert(1)</script>'));
    assert.throws(() => validateHttpsUrl('http://insecure.example.com/logo.png'));
    assert.ok(validatePartyLogoFile({ name: 'evil.svg', type: 'image/svg+xml', size: 1200 }) !== null, 'SVG uploads must be blocked');
    assert.ok(validatePartyLogoFile({ name: 'huge.png', type: 'image/png', size: 3 * 1024 * 1024 }) !== null, 'Files > 2 MB must be blocked');
    assert.equal(validatePartyLogoFile({ name: 'apc.png', type: 'image/png', size: 120000 }), null, 'Valid PNG under 2 MB must pass');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
