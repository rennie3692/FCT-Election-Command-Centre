/**
 * FCT Election Command Centre (FCT-ECC) — Automated Core Integrity & Calculation Tests
 * Run with: npx tsx scripts/verify-calculations.ts
 */
import assert from 'node:assert/strict';
import {
  calculateContestAggregate,
  deriveElectionMode,
  isVerifiedResult,
  sanitisePublicText,
  validateResultSubmission,
} from '../src/lib/calculations.ts';
import type {
  AreaCouncil,
  Candidate,
  ContestGeographicalAssignment,
  CurrentAcceptedResult,
  Election,
  ElectoralContest,
  OfficialDeclaration,
  PoliticalParty,
} from '../src/types/election.ts';

const councils: AreaCouncil[] = [
  { id: 'c-amac', code: 'AMAC', name: 'Abuja Municipal Area Council (AMAC)', short_name: 'AMAC', display_order: 1, is_active: true },
  { id: 'c-bwari', code: 'BWARI', name: 'Bwari', short_name: 'Bwari', display_order: 2, is_active: true },
  { id: 'c-gwag', code: 'GWAGWALADA', name: 'Gwagwalada', short_name: 'Gwagwalada', display_order: 3, is_active: true },
  { id: 'c-kuje', code: 'KUJE', name: 'Kuje', short_name: 'Kuje', display_order: 4, is_active: true },
  { id: 'c-kwali', code: 'KWALI', name: 'Kwali', short_name: 'Kwali', display_order: 5, is_active: true },
  { id: 'c-abaji', code: 'ABAJI', name: 'Abaji', short_name: 'Abaji', display_order: 6, is_active: true },
];

const parties: PoliticalParty[] = [
  { id: 'p-1', environment: 'demo', name: 'Party One', abbreviation: 'P1', logo_url: null, color_hex: '#008753', ballot_order: 1, is_active: true },
  { id: 'p-2', environment: 'demo', name: 'Party Two', abbreviation: 'P2', logo_url: null, color_hex: '#1D4ED8', ballot_order: 2, is_active: true },
];

const horContest1: ElectoralContest = {
  id: 'ct-hor1',
  environment: 'demo',
  election_id: 'el-2027',
  constituency_id: 'con-hor1',
  category: 'house_of_reps',
  title: 'House of Representatives — AMAC / Bwari',
  ward_name: null,
  election_date: '2027-02-20',
  is_enabled: true,
  is_optional: false,
  display_order: 3,
};

const geoHor1: ContestGeographicalAssignment[] = [
  { id: 'g1', environment: 'demo', contest_id: 'ct-hor1', area_council_id: 'c-amac' },
  { id: 'g2', environment: 'demo', contest_id: 'ct-hor1', area_council_id: 'c-bwari' },
];

const candidates: Candidate[] = [
  { id: 'cand-1', environment: 'demo', contest_id: 'ct-hor1', party_id: 'p-1', full_name: 'Candidate One', running_mate_name: null, is_eligible: true, is_active: true },
  { id: 'cand-2', environment: 'demo', contest_id: 'ct-hor1', party_id: 'p-2', full_name: 'Candidate Two', running_mate_name: null, is_eligible: true, is_active: true },
];

function run() {
  // 1. Validation: All arithmetic & bounds checks
  const validRes = validateResultSubmission({
    registeredVoters: 100000,
    accreditedVoters: 50000,
    manualValidVotes: 21000,
    rejectedBallots: 1000,
    totalVotesCast: 22000,
    partyVotes: [
      { candidate_id: 'cand-1', votes: 12000 },
      { candidate_id: 'cand-2', votes: 9000 },
    ],
    previousAccepted: null,
  });
  assert.equal(validRes.isValid, true);
  assert.equal(validRes.calculatedValidVotes, 21000);

  // 2. Discrepancy detection (candidate sum mismatch, cast > accredited, accredited > registered)
  const invalidRes = validateResultSubmission({
    registeredVoters: 10000,
    accreditedVoters: 12000,
    manualValidVotes: 15000,
    rejectedBallots: 500,
    totalVotesCast: 15000,
    partyVotes: [
      { candidate_id: 'cand-1', votes: 7000 },
      { candidate_id: 'cand-2', votes: 7000 },
    ],
    previousAccepted: null,
  });
  assert.equal(invalidRes.isValid, false);
  assert.equal(invalidRes.discrepancies.length, 4);

  // 3. Downward cumulative correction detection (21,000 -> 19,500)
  const prevResult: CurrentAcceptedResult = {
    id: 'res-1',
    environment: 'demo',
    contest_id: 'ct-hor1',
    area_council_id: 'c-amac',
    submission_id: 'sub-3',
    current_version: 3,
    reporting_status: 'partial',
    registered_voters: 100000,
    accredited_voters: 50000,
    valid_votes: 21000,
    rejected_ballots: 1000,
    total_votes_cast: 22000,
    party_votes: [
      { candidate_id: 'cand-1', party_id: 'p-1', candidate_name: 'Candidate One', party_abbreviation: 'P1', party_name: 'Party One', party_color: '#008753', party_logo_url: null, ballot_order: 1, votes: 12000 },
      { candidate_id: 'cand-2', party_id: 'p-2', candidate_name: 'Candidate Two', party_abbreviation: 'P2', party_name: 'Party Two', party_color: '#1D4ED8', party_logo_url: null, ballot_order: 2, votes: 9000 },
    ],
    verified_by: 'sa-1',
    verified_at: '2027-02-20T18:00:00Z',
    verified_version: 3,
    is_locked: false,
    locked_declaration_id: null,
    published_at: '2027-02-20T17:00:00Z',
    updated_at: '2027-02-20T17:00:00Z',
  };
  assert.equal(isVerifiedResult(prevResult), true);
  // Replacement version must NOT inherit verification
  assert.equal(isVerifiedResult({ ...prevResult, current_version: 4 }), false);

  const downward = validateResultSubmission({
    registeredVoters: 100000,
    accreditedVoters: 50000,
    manualValidVotes: 19500,
    rejectedBallots: 1000,
    totalVotesCast: 20500,
    partyVotes: [
      { candidate_id: 'cand-1', votes: 10500 },
      { candidate_id: 'cand-2', votes: 9000 },
    ],
    previousAccepted: prevResult,
  });
  assert.equal(downward.isValid, true);
  assert.equal(downward.isDownwardCorrection, true);

  // 4. Aggregate percentages from aggregate numerators/denominators (NEVER average percentages!)
  // AMAC: 22,000 / 100,000 = 22%; Bwari: 40,000 / 50,000 = 80%; Aggregate = 62,000 / 150,000 = 41.333% (NOT avg 51%)
  const bwariResult: CurrentAcceptedResult = {
    ...prevResult,
    id: 'res-2',
    area_council_id: 'c-bwari',
    reporting_status: 'complete',
    registered_voters: 50000,
    accredited_voters: 42000,
    valid_votes: 39000,
    rejected_ballots: 1000,
    total_votes_cast: 40000,
    party_votes: [
      { candidate_id: 'cand-1', party_id: 'p-1', candidate_name: 'Candidate One', party_abbreviation: 'P1', party_name: 'Party One', party_color: '#008753', party_logo_url: null, ballot_order: 1, votes: 18000 },
      { candidate_id: 'cand-2', party_id: 'p-2', candidate_name: 'Candidate Two', party_abbreviation: 'P2', party_name: 'Party Two', party_color: '#1D4ED8', party_logo_url: null, ballot_order: 2, votes: 21000 },
    ],
  };

  const agg = calculateContestAggregate({
    contest: horContest1,
    areaCouncils: councils,
    contestGeoAssignments: geoHor1,
    parties,
    candidates,
    registeredVoters: [],
    currentResults: [prevResult, bwariResult],
    declarations: [],
    selectedPartyId: 'p-1',
  });

  // 2 applicable councils (AMAC, Bwari), 4 Not Applicable (Gwagwalada, Kuje, Kwali, Abaji)
  assert.equal(agg.applicableCouncilCount, 2);
  assert.equal(agg.reportedCouncilCount, 2);
  assert.equal(agg.councilSummaries.filter((c) => !c.isApplicable).length, 4);

  // Aggregate valid votes = 21,000 + 39,000 = 60,000 (Tied 30,000 vs 30,000!)
  assert.equal(agg.totalValidVotes, 60000);
  assert.equal(agg.isTie, true);
  assert.equal(agg.voteMargin, 0);
  assert.ok(Math.abs((agg.turnoutPercent ?? 0) - (62000 / 150000) * 100) < 0.001);

  // AMAC contribution to P1 total (12,000 / 30,000 = 40%)
  const amacCard = agg.councilSummaries.find((c) => c.areaCouncil.id === 'c-amac')!;
  assert.equal(amacCard.selectedPartyContributionPercent, 40);

  // 5. Disputed results excluded from undisputed aggregate totals
  const aggDisputed = calculateContestAggregate({
    contest: horContest1,
    areaCouncils: councils,
    contestGeoAssignments: geoHor1,
    parties,
    candidates,
    registeredVoters: [],
    currentResults: [prevResult, { ...bwariResult, reporting_status: 'disputed' }],
    declarations: [],
  });
  assert.equal(aggDisputed.totalValidVotes, 21000);
  assert.equal(aggDisputed.disputedCouncilCount, 1);

  // 6. Final Results Mode strictly requires active declarations for ALL enabled contests
  const election: Election = {
    id: 'el-2027',
    environment: 'production',
    election_year: 2027,
    title: '2027 FCT General Elections',
    election_date: '2027-02-20',
    live_start_at: null,
    mode_override: 'live',
    is_enabled: true,
  };
  assert.equal(
    deriveElectionMode({ election, contests: [horContest1], declarations: [] }),
    'live'
  );
  const activeDecl: OfficialDeclaration = {
    id: 'decl-1',
    environment: 'production',
    contest_id: 'ct-hor1',
    area_council_id: null,
    declared_winner_candidate_id: 'cand-1',
    declared_figures: {},
    declaration_time: '2027-02-21T10:00:00Z',
    source_reference: 'INEC Form EC8E',
    declared_by: 'admin-1',
    is_active: true,
    reopened_by: null,
    reopened_at: null,
    reopen_reason: null,
  };
  assert.equal(
    deriveElectionMode({ election, contests: [horContest1], declarations: [activeDecl] }),
    'final'
  );
  // Reopened declaration reverts out of Final Mode
  assert.equal(
    deriveElectionMode({
      election,
      contests: [horContest1],
      declarations: [{ ...activeDecl, is_active: false, reopen_reason: 'Recount ordered' }],
    }),
    'live'
  );

  // 7. Public incident PII sanitisation
  const cleaned = sanitisePublicText('Call officer@example.org or +234 803 123 4567 about delay');
  assert.equal(cleaned.includes('officer@example.org'), false);
  assert.equal(cleaned.includes('803 123 4567'), false);

  console.log('ALL 7 CORE FCT-ECC INTEGRITY & CALCULATION TEST SUITES PASSED.');
}

run();
