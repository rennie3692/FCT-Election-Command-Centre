import type {
  AreaCouncil,
  Candidate,
  ContestGeographicalAssignment,
  CurrentAcceptedResult,
  Election,
  ElectionOperationalMode,
  ElectoralContest,
  OfficialDeclaration,
  PoliticalParty,
  RegisteredVoterStatistic,
  ReportingStatus,
} from '../types/election';

export interface CandidateStanding {
  candidateId: string;
  partyId: string;
  candidateName: string;
  runningMateName: string | null;
  candidateStatus?: string;
  officialRemarks?: string | null;
  sourceDocument?: string | null;
  sourcePublicationDate?: string | null;
  partyName: string;
  partyAbbreviation: string;
  partyColor: string;
  partyLogoUrl: string | null;
  ballotOrder: number;
  votes: number;
  voteSharePercent: number | null; // null when total valid votes == 0
}

export interface UnresolvedCandidateNotice {
  candidateId: string;
  partyId: string;
  partyName: string;
  partyAbbreviation: string;
  partyColor: string;
  partyLogoUrl: string | null;
  ballotOrder: number;
  candidateName: string;
  candidateStatus: string;
  officialRemarks: string | null;
  sourceDocument: string | null;
  sourcePublicationDate: string | null;
}

export interface CouncilResultSummary {
  areaCouncil: AreaCouncil;
  isApplicable: boolean;
  hasAcceptedResult: boolean;
  isDisputed: boolean;
  reportingStatus: ReportingStatus | 'not_applicable';
  verificationLabel: 'Verified' | 'Provisional' | null;
  currentVersion: number;
  registeredVoters: number | null;
  accreditedVoters: number | null;
  validVotes: number | null;
  rejectedBallots: number | null;
  totalVotesCast: number | null;
  turnoutPercent: number | null;
  isPartialTurnout: boolean;
  standings: CandidateStanding[];
  leadingCandidates: CandidateStanding[]; // >1 means tied lead
  voteMargin: number | null;
  selectedPartyVotes: number | null;
  selectedPartyContributionPercent: number | null;
  lastUpdatedAt: string | null;
  isLocked: boolean;
  rawResult: CurrentAcceptedResult | null;
}

export interface ContestAggregate {
  contest: ElectoralContest;
  applicableCouncilIds: string[];
  applicableCouncilCount: number;
  reportedCouncilCount: number;
  disputedCouncilCount: number;
  reportingProgressPercent: number | null;
  isFinalTurnout: boolean;
  totalRegisteredVotersReporting: number;
  totalRegisteredVotersAllApplicable: number;
  totalAccreditedVoters: number;
  totalValidVotes: number;
  totalRejectedBallots: number;
  totalVotesCast: number;
  turnoutPercent: number | null;
  standings: CandidateStanding[]; // ordered by official ballot_order
  standingsByVotes: CandidateStanding[]; // descending for leader / margin calculation
  unresolvedCandidates: UnresolvedCandidateNotice[]; // e.g. INEC court-order pending (excluded from vote math)
  leadingCandidates: CandidateStanding[];
  isTie: boolean;
  voteMargin: number | null;
  councilSummaries: CouncilResultSummary[];
  disputedSummaries: CouncilResultSummary[];
  activeDeclaration: OfficialDeclaration | null;
  lastUpdatedAt: string | null;
}

export interface ValidationResult {
  isValid: boolean;
  calculatedValidVotes: number;
  discrepancies: string[];
  isDownwardCorrection: boolean;
  downwardDetails: string[];
}

export function isVerifiedResult(result: CurrentAcceptedResult | null): boolean {
  if (!result) return false;
  return Boolean(
    result.verified_by &&
      result.verified_at &&
      result.verified_version !== null &&
      result.verified_version === result.current_version
  );
}

export function safePercent(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return (numerator / denominator) * 100;
}

export function formatVoteNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return new Intl.NumberFormat('en-NG').format(Math.trunc(value));
}

export function formatPercent(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `${value.toFixed(digits)}%`;
}

export function sanitisePublicText(input: string): string {
  return input
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/(\+?\d[\d\s-]{8,16}\d)/g, '[redacted-phone]')
    .trim();
}

/**
 * Validates a manual cumulative result submission according to Section 11 rules.
 * Never mutates or silently alters user-entered numbers.
 */
export function validateResultSubmission(params: {
  registeredVoters: number;
  accreditedVoters: number;
  manualValidVotes: number;
  rejectedBallots: number;
  totalVotesCast: number;
  partyVotes: Array<{ candidate_id: string; votes: number }>;
  previousAccepted: CurrentAcceptedResult | null;
}): ValidationResult {
  const discrepancies: string[] = [];
  const downwardDetails: string[] = [];

  const fields = [
    { label: 'Registered voters', val: params.registeredVoters },
    { label: 'Accredited voters', val: params.accreditedVoters },
    { label: 'Manually entered valid votes', val: params.manualValidVotes },
    { label: 'Rejected ballots', val: params.rejectedBallots },
    { label: 'Total votes cast', val: params.totalVotesCast },
  ];

  for (const f of fields) {
    if (!Number.isInteger(f.val) || f.val < 0) {
      discrepancies.push(`${f.label} must be a non-negative whole number.`);
    }
  }

  let calculatedValidVotes = 0;
  for (const pv of params.partyVotes) {
    if (!Number.isInteger(pv.votes) || pv.votes < 0) {
      discrepancies.push('All candidate vote counts must be non-negative whole numbers.');
      break;
    }
    calculatedValidVotes += pv.votes;
  }

  if (calculatedValidVotes !== params.manualValidVotes) {
    discrepancies.push(
      `Sum of candidate votes (${formatVoteNumber(calculatedValidVotes)}) does not equal manually entered valid votes (${formatVoteNumber(params.manualValidVotes)}).`
    );
  }

  const expectedCast = params.manualValidVotes + params.rejectedBallots;
  if (expectedCast !== params.totalVotesCast) {
    discrepancies.push(
      `Valid votes (${formatVoteNumber(params.manualValidVotes)}) + rejected ballots (${formatVoteNumber(params.rejectedBallots)}) = ${formatVoteNumber(expectedCast)}, which does not equal total votes cast (${formatVoteNumber(params.totalVotesCast)}).`
    );
  }

  if (params.totalVotesCast > params.accreditedVoters) {
    discrepancies.push(
      `Total votes cast (${formatVoteNumber(params.totalVotesCast)}) exceeds accredited voters (${formatVoteNumber(params.accreditedVoters)}).`
    );
  }

  if (params.accreditedVoters > params.registeredVoters) {
    discrepancies.push(
      `Accredited voters (${formatVoteNumber(params.accreditedVoters)}) exceeds registered voters (${formatVoteNumber(params.registeredVoters)}).`
    );
  }

  // Downward cumulative figure check against current accepted version
  const prev = params.previousAccepted;
  if (prev) {
    if (params.manualValidVotes < prev.valid_votes) {
      downwardDetails.push(
        `Valid votes decreased from ${formatVoteNumber(prev.valid_votes)} to ${formatVoteNumber(params.manualValidVotes)}.`
      );
    }
    if (params.totalVotesCast < prev.total_votes_cast) {
      downwardDetails.push(
        `Total votes cast decreased from ${formatVoteNumber(prev.total_votes_cast)} to ${formatVoteNumber(params.totalVotesCast)}.`
      );
    }
    if (params.accreditedVoters < prev.accredited_voters) {
      downwardDetails.push(
        `Accredited voters decreased from ${formatVoteNumber(prev.accredited_voters)} to ${formatVoteNumber(params.accreditedVoters)}.`
      );
    }
    const prevMap = new Map(prev.party_votes.map((p) => [p.candidate_id, p.votes]));
    for (const pv of params.partyVotes) {
      const oldVotes = prevMap.get(pv.candidate_id) ?? 0;
      if (pv.votes < oldVotes) {
        downwardDetails.push(
          `A candidate's cumulative votes decreased from ${formatVoteNumber(oldVotes)} to ${formatVoteNumber(pv.votes)}.`
        );
      }
    }
  }

  return {
    isValid: discrepancies.length === 0,
    calculatedValidVotes,
    discrepancies,
    isDownwardCorrection: downwardDetails.length > 0,
    downwardDetails,
  };
}

/**
 * Computes exact electoral aggregates for a single contest.
 * - Never combines different contests.
 * - Excludes disputed results from undisputed aggregate totals (displays separately).
 * - Calculates aggregate percentages from aggregate numerators & denominators.
 * - Defaults to official ballot_order and never collapses parties into "Others".
 */
export function calculateContestAggregate(params: {
  contest: ElectoralContest;
  areaCouncils: AreaCouncil[];
  contestGeoAssignments: ContestGeographicalAssignment[];
  parties: PoliticalParty[];
  candidates: Candidate[];
  registeredVoters: RegisteredVoterStatistic[];
  currentResults: CurrentAcceptedResult[];
  declarations: OfficialDeclaration[];
  selectedPartyId?: string | null;
}): ContestAggregate {
  const {
    contest,
    areaCouncils,
    contestGeoAssignments,
    parties,
    candidates,
    registeredVoters,
    currentResults,
    declarations,
    selectedPartyId = null,
  } = params;

  const sortedCouncils = [...areaCouncils]
    .filter((c) => c.is_active)
    .sort((a, b) => a.display_order - b.display_order);

  const applicableIds = new Set(
    contestGeoAssignments.filter((g) => g.contest_id === contest.id).map((g) => g.area_council_id)
  );

  const partyById = new Map(parties.map((p) => [p.id, p]));
  const contestCandidates = candidates
    .filter((c) => c.contest_id === contest.id && c.is_active && c.is_eligible)
    .map((c) => {
      const p = partyById.get(c.party_id);
      return {
        candidate: c,
        party: p,
        ballotOrder: p?.ballot_order ?? 9999,
      };
    })
    .filter((item): item is { candidate: Candidate; party: PoliticalParty; ballotOrder: number } => Boolean(item.party))
    .sort((a, b) => a.ballotOrder - b.ballotOrder);

  const unresolvedCandidates: UnresolvedCandidateNotice[] = candidates
    .filter(
      (c) =>
        c.contest_id === contest.id &&
        c.is_active &&
        !c.is_eligible &&
        c.candidate_status === 'court_order_pending'
    )
    .map((c): UnresolvedCandidateNotice | null => {
      const p = partyById.get(c.party_id);
      if (!p) return null;
      return {
        candidateId: c.id,
        partyId: p.id,
        partyName: p.name,
        partyAbbreviation: p.abbreviation,
        partyColor: p.color_hex,
        partyLogoUrl: p.logo_url,
        ballotOrder: p.ballot_order,
        candidateName: c.full_name,
        candidateStatus: c.candidate_status ?? 'court_order_pending',
        officialRemarks: c.official_remarks ?? null,
        sourceDocument: c.source_document ?? null,
        sourcePublicationDate: c.source_publication_date ?? null,
      };
    })
    .filter((item): item is UnresolvedCandidateNotice => item !== null)
    .sort((a, b) => a.ballotOrder - b.ballotOrder);

  const resultByCouncil = new Map<string, CurrentAcceptedResult>();
  for (const res of currentResults) {
    if (res.contest_id === contest.id && applicableIds.has(res.area_council_id)) {
      resultByCouncil.set(res.area_council_id, res);
    }
  }

  const regVoterByCouncil = new Map<string, number>();
  for (const rv of registeredVoters) {
    if (rv.election_id === contest.election_id) {
      regVoterByCouncil.set(rv.area_council_id, rv.registered_voters);
    }
  }

  // First pass: accumulate undisputed contest-wide totals
  const aggregateCandidateVotes = new Map<string, number>();
  for (const item of contestCandidates) {
    aggregateCandidateVotes.set(item.candidate.id, 0);
  }

  let totalRegisteredReporting = 0;
  let totalRegisteredAllApplicable = 0;
  let totalAccredited = 0;
  let totalValid = 0;
  let totalRejected = 0;
  let totalCast = 0;
  let reportedCount = 0;
  let disputedCount = 0;
  let completeOrDeclaredCount = 0;
  let lastUpdatedAt: string | null = null;

  for (const council of sortedCouncils) {
    if (!applicableIds.has(council.id)) continue;
    const res = resultByCouncil.get(council.id);
    const configuredReg = regVoterByCouncil.get(council.id);

    if (res) {
      totalRegisteredAllApplicable += res.registered_voters;
      if (!lastUpdatedAt || res.updated_at > lastUpdatedAt) {
        lastUpdatedAt = res.updated_at;
      }

      if (res.reporting_status === 'disputed') {
        disputedCount += 1;
        // Disputed figures are excluded from undisputed aggregate totals and shown separately
        continue;
      }

      reportedCount += 1;
      if (res.reporting_status === 'complete' || res.reporting_status === 'officially_declared') {
        completeOrDeclaredCount += 1;
      }

      totalRegisteredReporting += res.registered_voters;
      totalAccredited += res.accredited_voters;
      totalValid += res.valid_votes;
      totalRejected += res.rejected_ballots;
      totalCast += res.total_votes_cast;

      for (const pv of res.party_votes) {
        if (aggregateCandidateVotes.has(pv.candidate_id)) {
          aggregateCandidateVotes.set(
            pv.candidate_id,
            (aggregateCandidateVotes.get(pv.candidate_id) ?? 0) + pv.votes
          );
        }
      }
    } else if (configuredReg !== undefined) {
      totalRegisteredAllApplicable += configuredReg;
    }
  }

  const standings: CandidateStanding[] = contestCandidates.map(({ candidate, party }) => {
    const votes = aggregateCandidateVotes.get(candidate.id) ?? 0;
    return {
      candidateId: candidate.id,
      partyId: party.id,
      candidateName: candidate.full_name,
      runningMateName: candidate.running_mate_name,
      candidateStatus: candidate.candidate_status,
      officialRemarks: candidate.official_remarks ?? null,
      sourceDocument: candidate.source_document ?? null,
      sourcePublicationDate: candidate.source_publication_date ?? null,
      partyName: party.name,
      partyAbbreviation: party.abbreviation,
      partyColor: party.color_hex,
      partyLogoUrl: party.logo_url,
      ballotOrder: party.ballot_order,
      votes,
      voteSharePercent: totalValid > 0 ? safePercent(votes, totalValid) : null,
    };
  });

  const standingsByVotes = [...standings].sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
  const highestVotes = standingsByVotes.length > 0 ? standingsByVotes[0].votes : 0;
  const leadingCandidates =
    totalValid > 0 && highestVotes > 0
      ? standingsByVotes.filter((s) => s.votes === highestVotes)
      : [];
  const isTie = leadingCandidates.length > 1;
  const voteMargin =
    totalValid > 0 && standingsByVotes.length >= 2
      ? standingsByVotes[0].votes - standingsByVotes[1].votes
      : totalValid > 0 && standingsByVotes.length === 1
        ? standingsByVotes[0].votes
        : null;

  const selectedPartyContestTotal = selectedPartyId
    ? standings.find((s) => s.partyId === selectedPartyId)?.votes ?? 0
    : null;

  // Build per-council summary cards for all 6 councils (marking non-applicable councils clearly)
  const councilSummaries: CouncilResultSummary[] = sortedCouncils.map((council) => {
    const isApplicable = applicableIds.has(council.id);
    if (!isApplicable) {
      return {
        areaCouncil: council,
        isApplicable: false,
        hasAcceptedResult: false,
        isDisputed: false,
        reportingStatus: 'not_applicable',
        verificationLabel: null,
        currentVersion: 0,
        registeredVoters: null,
        accreditedVoters: null,
        validVotes: null,
        rejectedBallots: null,
        totalVotesCast: null,
        turnoutPercent: null,
        isPartialTurnout: false,
        standings: [],
        leadingCandidates: [],
        voteMargin: null,
        selectedPartyVotes: null,
        selectedPartyContributionPercent: null,
        lastUpdatedAt: null,
        isLocked: false,
        rawResult: null,
      };
    }

    const res = resultByCouncil.get(council.id) ?? null;
    const configuredReg = regVoterByCouncil.get(council.id) ?? null;

    if (!res) {
      return {
        areaCouncil: council,
        isApplicable: true,
        hasAcceptedResult: false,
        isDisputed: false,
        reportingStatus: 'not_started',
        verificationLabel: null,
        currentVersion: 0,
        registeredVoters: configuredReg,
        accreditedVoters: null,
        validVotes: null,
        rejectedBallots: null,
        totalVotesCast: null,
        turnoutPercent: null,
        isPartialTurnout: false,
        standings: contestCandidates.map(({ candidate, party }) => ({
          candidateId: candidate.id,
          partyId: party.id,
          candidateName: candidate.full_name,
          runningMateName: candidate.running_mate_name,
          partyName: party.name,
          partyAbbreviation: party.abbreviation,
          partyColor: party.color_hex,
          partyLogoUrl: party.logo_url,
          ballotOrder: party.ballot_order,
          votes: 0,
          voteSharePercent: null,
        })),
        leadingCandidates: [],
        voteMargin: null,
        selectedPartyVotes: null,
        selectedPartyContributionPercent: null,
        lastUpdatedAt: null,
        isLocked: false,
        rawResult: null,
      };
    }

    const resVoteMap = new Map(res.party_votes.map((pv) => [pv.candidate_id, pv.votes]));
    const councilStandings: CandidateStanding[] = contestCandidates.map(({ candidate, party }) => {
      const votes = resVoteMap.get(candidate.id) ?? 0;
      return {
        candidateId: candidate.id,
        partyId: party.id,
        candidateName: candidate.full_name,
        runningMateName: candidate.running_mate_name,
        partyName: party.name,
        partyAbbreviation: party.abbreviation,
        partyColor: party.color_hex,
        partyLogoUrl: party.logo_url,
        ballotOrder: party.ballot_order,
        votes,
        voteSharePercent: res.valid_votes > 0 ? safePercent(votes, res.valid_votes) : null,
      };
    });

    const sortedByVotes = [...councilStandings].sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
    const topVotes = sortedByVotes[0]?.votes ?? 0;
    const leaders = res.valid_votes > 0 && topVotes > 0 ? sortedByVotes.filter((s) => s.votes === topVotes) : [];
    const margin =
      res.valid_votes > 0 && sortedByVotes.length >= 2
        ? sortedByVotes[0].votes - sortedByVotes[1].votes
        : res.valid_votes > 0 && sortedByVotes.length === 1
          ? sortedByVotes[0].votes
          : null;

    const selPartyEntry = selectedPartyId
      ? councilStandings.find((s) => s.partyId === selectedPartyId) ?? null
      : null;

    const selPartyContrib =
      selPartyEntry &&
      selectedPartyContestTotal !== null &&
      selectedPartyContestTotal > 0 &&
      res.reporting_status !== 'disputed'
        ? safePercent(selPartyEntry.votes, selectedPartyContestTotal)
        : null;

    return {
      areaCouncil: council,
      isApplicable: true,
      hasAcceptedResult: true,
      isDisputed: res.reporting_status === 'disputed',
      reportingStatus: res.reporting_status,
      verificationLabel: isVerifiedResult(res) ? 'Verified' : 'Provisional',
      currentVersion: res.current_version,
      registeredVoters: res.registered_voters,
      accreditedVoters: res.accredited_voters,
      validVotes: res.valid_votes,
      rejectedBallots: res.rejected_ballots,
      totalVotesCast: res.total_votes_cast,
      turnoutPercent: safePercent(res.total_votes_cast, res.registered_voters),
      isPartialTurnout: res.reporting_status === 'partial',
      standings: councilStandings,
      leadingCandidates: leaders,
      voteMargin: margin,
      selectedPartyVotes: selPartyEntry ? selPartyEntry.votes : null,
      selectedPartyContributionPercent: selPartyContrib,
      lastUpdatedAt: res.updated_at,
      isLocked: res.is_locked,
      rawResult: res,
    };
  });

  const applicableCount = applicableIds.size;
  const activeDeclaration =
    declarations.find((d) => d.contest_id === contest.id && d.is_active && d.area_council_id === null) ??
    declarations.find((d) => d.contest_id === contest.id && d.is_active) ??
    null;

  const isFinalTurnout = applicableCount > 0 && completeOrDeclaredCount === applicableCount && disputedCount === 0;
  const turnoutDenominator = isFinalTurnout ? totalRegisteredAllApplicable : totalRegisteredReporting;

  return {
    contest,
    applicableCouncilIds: Array.from(applicableIds),
    applicableCouncilCount: applicableCount,
    reportedCouncilCount: reportedCount,
    disputedCouncilCount: disputedCount,
    reportingProgressPercent: safePercent(reportedCount, applicableCount),
    isFinalTurnout,
    totalRegisteredVotersReporting: totalRegisteredReporting,
    totalRegisteredVotersAllApplicable: totalRegisteredAllApplicable,
    totalAccreditedVoters: totalAccredited,
    totalValidVotes: totalValid,
    totalRejectedBallots: totalRejected,
    totalVotesCast: totalCast,
    turnoutPercent: safePercent(totalCast, turnoutDenominator),
    standings,
    standingsByVotes,
    unresolvedCandidates,
    leadingCandidates,
    isTie,
    voteMargin,
    councilSummaries,
    disputedSummaries: councilSummaries.filter((c) => c.isDisputed),
    activeDeclaration,
    lastUpdatedAt,
  };
}

/**
 * Determines Pre-Election, Live Election, or Final Results Mode (Sections 22-24).
 * - Automatically switches to 'final' ONLY when every enabled contest has an active official declaration.
 * - Never switches to 'final' simply because councils have submitted partial/complete results.
 * - If any declaration is reopened by a Super Admin, automatically drops out of 'final'.
 */
export function deriveElectionMode(params: {
  election: Election | null;
  contests: ElectoralContest[];
  declarations: OfficialDeclaration[];
  activeContest?: ElectoralContest | null;
  now?: Date;
}): ElectionOperationalMode {
  const { election, contests, declarations, activeContest = null, now = new Date() } = params;
  if (!election) return 'pre_election';

  const enabledContests = contests.filter((c) => c.is_enabled);
  const activeDeclaredContestIds = new Set(
    declarations.filter((d) => d.is_active).map((d) => d.contest_id)
  );

  // If evaluating a specific selected contest, transition to final once its declaration is active
  if (activeContest && activeDeclaredContestIds.has(activeContest.id)) {
    return 'final';
  }

  const allEnabledDeclared =
    enabledContests.length > 0 &&
    enabledContests.every((c) => activeDeclaredContestIds.has(c.id));

  if (allEnabledDeclared || election.mode_override === 'final') {
    return 'final';
  }

  if (election.mode_override === 'pre_election' || election.mode_override === 'live') {
    return election.mode_override;
  }

  // Contest-specific schedule takes priority if configured
  if (activeContest?.election_date) {
    const contestPollsOpenWat = new Date(`${activeContest.election_date}T08:00:00+01:00`);
    if (!Number.isNaN(contestPollsOpenWat.getTime())) {
      return now >= contestPollsOpenWat ? 'live' : 'pre_election';
    }
  }

  // Election-level schedule (WAT, UTC+1)
  if (election.live_start_at) {
    return now >= new Date(election.live_start_at) ? 'live' : 'pre_election';
  }
  if (election.election_date) {
    const pollsOpenWat = new Date(`${election.election_date}T08:00:00+01:00`);
    return now >= pollsOpenWat ? 'live' : 'pre_election';
  }

  return 'pre_election';
}
