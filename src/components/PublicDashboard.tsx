import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FlaskConical,
  WifiOff,
  X,
} from 'lucide-react';
import {
  calculateContestAggregate,
  deriveElectionMode,
  formatPercent,
  formatVoteNumber,
  type CandidateStanding,
  type CouncilResultSummary,
} from '../lib/calculations';
import type { ContestCategory, DashboardSnapshot, ElectoralContest } from '../types/election';
import { ActivityFeed } from './ActivityFeed';
import { CivicLegendNotice } from './CivicLegendNotice';
import { PartyLogo, StatusLabel } from './CivicPrimitives';
import { CouncilDetailModal } from './CouncilDetailModal';
import { ElectionCountdown } from './ElectionCountdown';

interface PublicDashboardProps {
  snapshot: DashboardSnapshot;
  highlightedEventIds: Set<string>;
  cachedTimestamp: string | null;
  isOnline?: boolean;
  realtimeStatus?: 'connecting' | 'connected' | 'offline' | 'error';
}

const CATEGORY_GROUP_LABEL: Record<ContestCategory, string> = {
  presidential: 'Presidential',
  senatorial: 'Senatorial',
  house_of_reps: 'House of Representatives',
  area_council_chairmanship: 'Area Council Chairmanship',
  area_council_councillorship: 'Area Council Councillorship',
};

const CATEGORY_ORDER: ContestCategory[] = [
  'presidential',
  'senatorial',
  'house_of_reps',
  'area_council_chairmanship',
  'area_council_councillorship',
];

function formatWatShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString('en-NG');
  }
}

function getCouncilDisplayName(code: string, name: string, shortName: string): string {
  if (code.toUpperCase() === 'AMAC') {
    return 'Abuja Municipal Area Council (AMAC)';
  }
  return shortName || name;
}

export const PublicDashboard: React.FC<PublicDashboardProps> = ({
  snapshot,
  highlightedEventIds,
  cachedTimestamp,
  isOnline = true,
}) => {
  const enabledContests = useMemo(
    () =>
      snapshot.contests
        .filter((c) => c.is_enabled)
        .sort((a, b) => a.display_order - b.display_order),
    [snapshot.contests]
  );

  const defaultContestId = useMemo(() => {
    const presidential = enabledContests.find((c) => c.category === 'presidential');
    return presidential?.id ?? enabledContests[0]?.id ?? '';
  }, [enabledContests]);

  const [selectedContestId, setSelectedContestId] = useState<string>(defaultContestId);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [showMoreStats, setShowMoreStats] = useState(false);
  const [detailCouncil, setDetailCouncil] = useState<CouncilResultSummary | null>(null);
  const [detailParty, setDetailParty] = useState<CandidateStanding | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  // Sync default selection when contests load or change environment
  useEffect(() => {
    if (
      defaultContestId &&
      (!selectedContestId || !enabledContests.some((c) => c.id === selectedContestId))
    ) {
      setSelectedContestId(defaultContestId);
    }
  }, [defaultContestId, selectedContestId, enabledContests]);

  // 1-second timer for WAT countdown and automatic election-day transition
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!detailParty) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailParty(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailParty]);

  const activeContest: ElectoralContest | null = useMemo(() => {
    return (
      enabledContests.find((c) => c.id === selectedContestId) ??
      enabledContests[0] ??
      null
    );
  }, [enabledContests, selectedContestId]);

  const groupedContests = useMemo(() => {
    const groups: Array<{ category: ContestCategory; label: string; items: ElectoralContest[] }> = [];
    for (const cat of CATEGORY_ORDER) {
      const items = enabledContests.filter((c) => c.category === cat);
      if (items.length > 0) {
        groups.push({ category: cat, label: CATEGORY_GROUP_LABEL[cat], items });
      }
    }
    return groups;
  }, [enabledContests]);

  const electionMode = useMemo(
    () =>
      deriveElectionMode({
        election: snapshot.election,
        contests: snapshot.contests,
        declarations: snapshot.declarations,
        activeContest,
        now: nowTick,
      }),
    [snapshot.election, snapshot.contests, snapshot.declarations, activeContest, nowTick]
  );

  const aggregate = useMemo(() => {
    if (!activeContest) return null;
    return calculateContestAggregate({
      contest: activeContest,
      areaCouncils: snapshot.areaCouncils,
      contestGeoAssignments: snapshot.contestGeoAssignments,
      parties: snapshot.parties,
      candidates: snapshot.candidates,
      registeredVoters: snapshot.registeredVoters,
      currentResults: snapshot.currentResults,
      declarations: snapshot.declarations,
      selectedPartyId: detailParty?.partyId ?? null,
    });
  }, [activeContest, snapshot, detailParty]);

  // Alphabetical order: Abaji, AMAC, Bwari, Gwagwalada, Kuje, Kwali
  const orderedCouncils = useMemo(() => {
    if (!aggregate) return [];
    return [...aggregate.councilSummaries].sort((a, b) =>
      a.areaCouncil.short_name.localeCompare(b.areaCouncil.short_name)
    );
  }, [aggregate]);

  const hasResults = (aggregate?.reportedCouncilCount ?? 0) > 0;
  const isOfficiallyDeclared = Boolean(aggregate?.activeDeclaration);

  // Neutral ballot ordering before voting begins; strictly ranked by recorded votes once results exist
  const displayedStandings = useMemo(() => {
    if (!aggregate) return [];
    const list = [...aggregate.standings];
    if (!hasResults) {
      return list.sort((a, b) => a.ballotOrder - b.ballotOrder);
    }
    return list.sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
  }, [aggregate, hasResults]);

  const visibleStandings = useMemo(() => {
    if (showAllCandidates || displayedStandings.length <= 5) {
      return displayedStandings;
    }
    return displayedStandings.slice(0, 5);
  }, [displayedStandings, showAllCandidates]);

  // APC Performance Metrics (real database calculations; zero fabricated numbers)
  const apcPerformance = useMemo(() => {
    if (!aggregate) return null;
    const apcStanding =
      aggregate.standings.find(
        (s) => s.partyAbbreviation.trim().toUpperCase() === 'APC'
      ) ?? null;

    if (!apcStanding) return null;

    const competitors = aggregate.standings
      .filter((s) => s.candidateId !== apcStanding.candidateId)
      .sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);

    const topCompetitor = competitors[0] ?? null;
    const voteDifference =
      hasResults && topCompetitor ? apcStanding.votes - topCompetitor.votes : null;

    return {
      standing: apcStanding,
      topCompetitor,
      voteDifference,
    };
  }, [aggregate, hasResults]);

  // Distinguish actual results update timestamp vs routine data refresh
  const lastResultTimestamp = useMemo(() => {
    const timestamps: number[] = [];
    for (const r of snapshot.currentResults) {
      if (!activeContest || r.contest_id === activeContest.id) {
        const t = new Date(r.updated_at || r.published_at).getTime();
        if (!Number.isNaN(t)) timestamps.push(t);
      }
    }
    for (const d of snapshot.declarations) {
      if (d.is_active && (!activeContest || d.contest_id === activeContest.id)) {
        const t = new Date(d.declaration_time).getTime();
        if (!Number.isNaN(t)) timestamps.push(t);
      }
    }
    if (timestamps.length === 0) return null;
    return new Date(Math.max(...timestamps)).toISOString();
  }, [snapshot.currentResults, snapshot.declarations, activeContest]);

  const detailCouncilIncidents = useMemo(() => {
    if (!detailCouncil) return [];
    return snapshot.incidents.filter(
      (inc) =>
        inc.area_council_id === detailCouncil.areaCouncil.id &&
        inc.is_published &&
        (!inc.contest_id || !activeContest || inc.contest_id === activeContest.id)
    );
  }, [detailCouncil, snapshot.incidents, activeContest]);

  const lastUpdatedFooterNode = lastResultTimestamp ? (
    <span>
      Last result update:{' '}
      <strong className="font-data font-medium text-[#172B24]">
        {formatWatShort(lastResultTimestamp)} WAT
      </strong>
      <span aria-hidden="true"> · </span>
      Checked <span className="font-data">{formatWatShort(snapshot.fetchedAt)} WAT</span>
    </span>
  ) : (
    <span>
      Checked <span className="font-data">{formatWatShort(snapshot.fetchedAt)} WAT</span>
    </span>
  );

  return (
    <div className="space-y-4">
      {/* Practice Mode Notice (only when viewing isolated demo environment) */}
      {snapshot.environment === 'demo' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-[#B45309]/35 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-950"
        >
          <FlaskConical className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>
            <strong className="font-semibold">Practice Mode</strong> — Fictional training data. Separate from live election results.
          </span>
        </div>
      )}

      {/* Offline cached-results notice — shown ONLY when offline */}
      {(!isOnline || cachedTimestamp) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#B45309]/35 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-950"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>
            Offline — showing cached results
            {cachedTimestamp ? ` from ${formatWatShort(cachedTimestamp)} WAT` : ''}.
          </span>
        </div>
      )}

      {/* 1. ELECTION COUNTDOWN — Compact Deep-Green Banner */}
      <ElectionCountdown
        election={snapshot.election}
        contest={activeContest}
        electionMode={electionMode}
        now={nowTick}
        reportedCouncilCount={aggregate?.reportedCouncilCount ?? 0}
        applicableCouncilCount={aggregate?.applicableCouncilCount ?? 6}
      />

      {/* 2. ELECTION SELECTOR — Compact Full-Width Dropdown */}
      <section
        aria-label="Election selector"
        className="rounded-xl border border-[#E2E8EE] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(23,43,36,0.04)] sm:px-4"
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="public-contest-select"
              className="text-[12px] font-medium text-[#5C6E66]"
            >
              Election contest
            </label>
            {aggregate && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-[#5C6E66]">
                {aggregate.totalRegisteredVotersAllApplicable > 0 && (
                  <span>
                    Registered:{' '}
                    <strong className="font-data font-semibold text-[#172B24]">
                      {formatVoteNumber(aggregate.totalRegisteredVotersAllApplicable)}
                    </strong>
                  </span>
                )}
                {hasResults ? (
                  <span
                    className={`font-semibold ${
                      isOfficiallyDeclared ? 'text-[#14532D]' : 'text-[#38A9DB]'
                    }`}
                  >
                    {isOfficiallyDeclared ? 'Officially declared' : 'Provisional results'}
                  </span>
                ) : (
                  <span>
                    {displayedStandings.length > 0
                      ? `${displayedStandings.length} ${displayedStandings.length === 1 ? 'candidate' : 'candidates'}`
                      : 'Candidates pending'}
                  </span>
                )}
              </div>
            )}
          </div>

          {enabledContests.length > 0 ? (
            <select
              id="public-contest-select"
              value={activeContest?.id ?? ''}
              onChange={(e) => {
                setSelectedContestId(e.target.value);
                setShowAllCandidates(false);
                setDetailParty(null);
                setDetailCouncil(null);
              }}
              className="min-h-[44px] w-full rounded-lg border border-[#E2E8EE] bg-[#F4F6F8] px-3.5 py-2 text-[14px] font-semibold text-[#172B24] transition-colors focus:border-[#14532D] focus:bg-white focus:outline-none"
            >
              {groupedContests.length > 1
                ? groupedContests.map((grp) => (
                    <optgroup key={grp.category} label={grp.label}>
                      {grp.items.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                          {c.ward_name ? ` — ${c.ward_name}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))
                : enabledContests.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                      {c.ward_name ? ` — ${c.ward_name}` : ''}
                    </option>
                  ))}
            </select>
          ) : (
            <div className="min-h-[44px] flex items-center text-[14px] font-semibold text-[#172B24]">
              {snapshot.election?.title || '2027 FCT General Elections'}
            </div>
          )}
        </div>
      </section>

      {!aggregate ? (
        <div className="rounded-xl border border-[#E2E8EE] bg-white p-6 text-center text-[14px] text-[#5C6E66]">
          No active election configured.
        </div>
      ) : (
        <>
          {/* 3. KEY STATISTICS — Total Valid Votes, Voter Turnout, Area Councils Reporting */}
          <section aria-label="Key statistics" className="space-y-2">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* Total valid votes */}
              <div className="rounded-xl border border-[#E2E8EE] bg-white p-4 shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
                <div className="text-[12px] font-medium text-[#5C6E66]">Total valid votes</div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#172B24] sm:text-[26px]">
                  {hasResults ? formatVoteNumber(aggregate.totalValidVotes) : '—'}
                </div>
                {aggregate.disputedCouncilCount > 0 ? (
                  <div className="mt-1 text-[11px] font-medium text-[#D62828]">
                    {aggregate.disputedCouncilCount} disputed excluded
                  </div>
                ) : (
                  <div className="mt-1 text-[11px] text-[#5C6E66]">
                    {hasResults
                      ? isOfficiallyDeclared
                        ? 'Officially declared total'
                        : 'Provisional tally'
                      : 'Awaiting results'}
                  </div>
                )}
              </div>

              {/* Voter turnout */}
              <div className="rounded-xl border border-[#E2E8EE] bg-white p-4 shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
                <div className="flex items-center justify-between gap-1 text-[12px] font-medium text-[#5C6E66]">
                  <span>Voter turnout</span>
                  {hasResults && (
                    <span className="text-[11px] font-medium text-[#38A9DB]">
                      {aggregate.isFinalTurnout ? 'Final' : 'Partial'}
                    </span>
                  )}
                </div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#172B24] sm:text-[26px]">
                  {hasResults ? formatPercent(aggregate.turnoutPercent) : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[#5C6E66]">
                  {hasResults ? 'Based on reporting councils' : 'Available once reporting starts'}
                </div>
              </div>

              {/* Area councils reporting */}
              <div className="rounded-xl border border-[#E2E8EE] bg-white p-4 shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
                <div className="flex items-center justify-between gap-1 text-[12px] font-medium text-[#5C6E66]">
                  <span>Area councils reporting</span>
                  <span className="font-data text-[11px] font-semibold text-[#14532D]">
                    {hasResults ? formatPercent(aggregate.reportingProgressPercent, 0) : '0%'}
                  </span>
                </div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#172B24] sm:text-[26px]">
                  {aggregate.reportedCouncilCount}/{aggregate.applicableCouncilCount}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF2]">
                  <div
                    className="h-full rounded-full bg-[#14532D] transition-all"
                    style={{ width: `${Math.min(100, aggregate.reportingProgressPercent ?? 0)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Discreet Progressive Disclosure: Additional Statistics */}
            <div>
              <button
                type="button"
                onClick={() => setShowMoreStats((v) => !v)}
                aria-expanded={showMoreStats}
                className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-medium text-[#14532D] hover:underline"
              >
                <span>{showMoreStats ? 'Hide additional statistics' : 'Additional statistics'}</span>
                {showMoreStats ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {showMoreStats && (
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8EE] bg-white p-4 shadow-[0_1px_2px_rgba(23,43,36,0.04)] sm:grid-cols-4">
                  <div>
                    <div className="text-[12px] text-[#5C6E66]">Registered voters</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#172B24]">
                      {aggregate.totalRegisteredVotersAllApplicable > 0
                        ? formatVoteNumber(aggregate.totalRegisteredVotersAllApplicable)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#5C6E66]">Accredited voters</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#172B24]">
                      {hasResults ? formatVoteNumber(aggregate.totalAccreditedVoters) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#5C6E66]">Rejected ballots</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#172B24]">
                      {hasResults ? formatVoteNumber(aggregate.totalRejectedBallots) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#5C6E66]">Total votes cast</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#172B24]">
                      {hasResults ? formatVoteNumber(aggregate.totalVotesCast) : '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 4. APC PERFORMANCE PANEL */}
          <section
            aria-label="APC performance"
            className="overflow-hidden rounded-xl border border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.04)]"
          >
            {/* Subtle APC tri-colour hairline accent (solid non-gradient bands) */}
            <div className="grid h-[3px] w-full grid-cols-3" aria-hidden="true">
              <div className="bg-[#14532D]" />
              <div className="bg-[#38A9DB]" />
              <div className="bg-[#D62828]" />
            </div>

            {apcPerformance ? (
              <div className="p-4 sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  {/* APC Logo + Candidate Identity */}
                  <div className="flex min-w-0 items-center gap-3">
                    <PartyLogo
                      abbreviation={apcPerformance.standing.partyAbbreviation}
                      name={apcPerformance.standing.partyName}
                      logoUrl={apcPerformance.standing.partyLogoUrl || '/party-logos/apc.jpg'}
                      colorHex="#14532D"
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#14532D]">
                          APC Performance
                        </span>
                        <span className="text-[#CBD5DF]" aria-hidden="true">·</span>
                        <span className="text-[11px] font-medium text-[#5C6E66]">
                          {hasResults
                            ? isOfficiallyDeclared
                              ? 'Official'
                              : 'Provisional'
                            : 'Pre-election'}
                        </span>
                      </div>
                      <h2 className="mt-0.5 truncate text-[16px] font-semibold text-[#172B24] sm:text-[17px]">
                        {apcPerformance.standing.candidateName}
                      </h2>
                      <div className="truncate text-[12px] text-[#5C6E66]">
                        {apcPerformance.standing.runningMateName
                          ? `Running mate: ${apcPerformance.standing.runningMateName}`
                          : apcPerformance.standing.partyName}
                      </div>
                    </div>
                  </div>

                  {/* Three APC Performance Metrics */}
                  <div className="grid grid-cols-3 gap-3 border-t border-[#E2E8EE] pt-3 lg:border-t-0 lg:pt-0 lg:gap-6">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#5C6E66] sm:text-[12px]">
                        APC votes
                      </div>
                      <div className="font-data mt-0.5 truncate text-[18px] font-semibold text-[#172B24] sm:text-[22px]">
                        {hasResults ? formatVoteNumber(apcPerformance.standing.votes) : '—'}
                      </div>
                      {!hasResults && (
                        <div className="text-[11px] text-[#5C6E66]">Awaiting results</div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#5C6E66] sm:text-[12px]">
                        Vote share
                      </div>
                      <div className="font-data mt-0.5 truncate text-[18px] font-semibold text-[#14532D] sm:text-[22px]">
                        {hasResults
                          ? formatPercent(apcPerformance.standing.voteSharePercent)
                          : '—'}
                      </div>
                      {!hasResults && (
                        <div className="text-[11px] text-[#5C6E66]">Of valid votes</div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#5C6E66] sm:text-[12px]">
                        Margin
                      </div>
                      <div
                        className={`font-data mt-0.5 truncate text-[18px] font-semibold sm:text-[22px] ${
                          apcPerformance.voteDifference === null
                            ? 'text-[#172B24]'
                            : apcPerformance.voteDifference > 0
                              ? 'text-[#14532D]'
                              : apcPerformance.voteDifference < 0
                                ? 'text-[#D62828]'
                                : 'text-[#172B24]'
                        }`}
                      >
                        {apcPerformance.voteDifference === null
                          ? '—'
                          : apcPerformance.voteDifference > 0
                            ? `+${formatVoteNumber(apcPerformance.voteDifference)}`
                            : apcPerformance.voteDifference < 0
                              ? `-${formatVoteNumber(Math.abs(apcPerformance.voteDifference))}`
                              : '0'}
                      </div>
                      <div className="truncate text-[11px] text-[#5C6E66]">
                        {apcPerformance.voteDifference === null || !apcPerformance.topCompetitor
                          ? 'Vs leading rival'
                          : apcPerformance.voteDifference > 0
                            ? `Ahead of ${apcPerformance.topCompetitor.partyAbbreviation}`
                            : apcPerformance.voteDifference < 0
                              ? `Behind ${apcPerformance.topCompetitor.partyAbbreviation}`
                              : `Tied with ${apcPerformance.topCompetitor.partyAbbreviation}`}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Accurate Vote-Share Progress Bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[#5C6E66]">
                      {hasResults
                        ? 'APC share of total valid votes'
                        : 'APC vote share will update automatically once Area Council results are submitted'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDetailParty(apcPerformance.standing)}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-0.5 text-[12px] font-medium text-[#14532D] hover:underline"
                    >
                      <span>Council breakdown</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#E8EEF2]">
                    <div
                      className="h-full rounded-full bg-[#14532D] transition-all duration-300"
                      style={{
                        width: `${
                          hasResults
                            ? Math.min(100, Math.max(0, apcPerformance.standing.voteSharePercent ?? 0))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 p-4 text-[13px] text-[#5C6E66]">
                <img
                  src="/party-logos/apc.jpg"
                  alt="APC official logo"
                  className="h-9 w-9 shrink-0 rounded-lg border border-[#E2E8EE] bg-white object-contain p-0.5"
                />
                <span>No APC candidate is currently configured for this contest.</span>
              </div>
            )}
          </section>

          {/* 5. ELECTION STANDINGS & AREA COUNCILS — Side by Side on Desktop */}
          <div className="grid items-start gap-4 lg:grid-cols-12">
            {/* LEFT COLUMN: Election Standings */}
            <section aria-label="Election standings" className="space-y-2.5 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold tracking-tight text-[#172B24]">
                  Election standings
                </h2>
                <span className="text-[12px] text-[#5C6E66]">
                  {hasResults ? 'Ranked by recorded votes' : 'Official ballot order'}
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
                {!hasResults && (
                  <div className="border-b border-[#E2E8EE] bg-[#F4F6F8] px-4 py-2 text-[12px] text-[#5C6E66]">
                    Awaiting election results — candidates displayed in neutral ballot order.
                  </div>
                )}

                {visibleStandings.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[13px] text-[#5C6E66]">
                    Candidate list pending.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E2E8EE]">
                    {visibleStandings.map((st, idx) => {
                      const isApc = st.partyAbbreviation.trim().toUpperCase() === 'APC';
                      return (
                        <button
                          key={st.candidateId}
                          type="button"
                          onClick={() => setDetailParty(st)}
                          className="block min-h-[58px] w-full px-3.5 py-2.5 text-left transition-colors hover:bg-[#F4F6F8] sm:px-4"
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              {hasResults && (
                                <span className="font-data w-5 shrink-0 text-[12px] font-semibold text-[#5C6E66]">
                                  {idx + 1}
                                </span>
                              )}
                              <PartyLogo
                                abbreviation={st.partyAbbreviation}
                                name={st.partyName}
                                logoUrl={st.partyLogoUrl}
                                colorHex={st.partyColor}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-[13.5px] font-semibold text-[#172B24]">
                                  {st.candidateName}
                                </div>
                                {st.runningMateName && (
                                  <div className="truncate text-[11px] text-[#5C6E66]">
                                    Running mate: {st.runningMateName}
                                  </div>
                                )}
                                <div className="truncate text-[12px] text-[#5C6E66]">
                                  <span
                                    className={`font-semibold ${
                                      isApc ? 'text-[#14532D]' : 'text-[#172B24]'
                                    }`}
                                  >
                                    {st.partyAbbreviation}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{st.partyName}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              <div className="font-data text-right">
                                <div className="text-[13.5px] font-semibold text-[#172B24]">
                                  {hasResults ? formatVoteNumber(st.votes) : '—'}
                                </div>
                                <div className="text-[11px] text-[#5C6E66]">
                                  {hasResults
                                    ? formatPercent(st.voteSharePercent)
                                    : `Ballot #${st.ballotOrder}`}
                                </div>
                              </div>
                              <ChevronRight className="h-4 w-4 text-[#5C6E66]" aria-hidden="true" />
                            </div>
                          </div>

                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2F5]">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: `${
                                  hasResults
                                    ? Math.min(100, Math.max(0, st.voteSharePercent ?? 0))
                                    : 0
                                }%`,
                                backgroundColor: isApc ? '#14532D' : '#38A9DB',
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {displayedStandings.length > 5 && (
                  <div className="border-t border-[#E2E8EE] bg-[#F4F6F8]/60">
                    <button
                      type="button"
                      onClick={() => setShowAllCandidates((v) => !v)}
                      aria-expanded={showAllCandidates}
                      className="flex min-h-[44px] w-full items-center justify-center gap-1.5 px-4 text-[13px] font-medium text-[#14532D] transition-colors hover:bg-[#F4F6F8]"
                    >
                      <span>
                        {showAllCandidates
                          ? 'Show top 5 candidates'
                          : `View all ${displayedStandings.length} candidates`}
                      </span>
                      {showAllCandidates ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}

                {aggregate.unresolvedCandidates.length > 0 && (
                  <div className="border-t border-[#E2E8EE] bg-[#F4F6F8]/80 px-4 py-2.5 space-y-1.5">
                    {aggregate.unresolvedCandidates.map((uc) => (
                      <div
                        key={uc.candidateId}
                        className="flex items-start justify-between gap-2.5 text-[12px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <PartyLogo
                            abbreviation={uc.partyAbbreviation}
                            name={uc.partyName}
                            logoUrl={uc.partyLogoUrl}
                            colorHex={uc.partyColor}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#172B24]">
                              {uc.partyAbbreviation} ({uc.partyName}) — Names withheld under court order
                            </div>
                            <div className="text-[11px] text-[#5C6E66]">
                              {uc.officialRemarks ??
                                'Excluded from vote totals until officially resolved by INEC.'}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 rounded border border-[#B45309]/35 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          Court order
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {hasResults && !isOfficiallyDeclared && (
                  <div className="border-t border-[#E2E8EE] bg-[#F4F6F8] px-4 py-2 text-[12px] text-[#5C6E66]">
                    Provisional results are subject to official declaration by INEC.
                  </div>
                )}
              </div>

              {aggregate.disputedSummaries.length > 0 && (
                <div className="rounded-xl border border-[#D62828]/30 bg-red-50/70 px-4 py-3 text-[12px]">
                  <div className="flex items-center gap-2 font-semibold text-[#D62828]">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Disputed councils (excluded from totals)</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {aggregate.disputedSummaries.map((dc) => (
                      <button
                        key={dc.areaCouncil.id}
                        type="button"
                        onClick={() => setDetailCouncil(dc)}
                        className="min-h-[44px] rounded-lg border border-[#D62828]/30 bg-white px-3 text-[12px] font-medium text-[#D62828] hover:bg-red-50"
                      >
                        {dc.areaCouncil.short_name} · View
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* RIGHT COLUMN: Area Councils */}
            <section
              id="area-councils"
              aria-label="FCT Area Councils"
              className="scroll-mt-20 space-y-2.5 lg:col-span-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold tracking-tight text-[#172B24]">
                  Area Councils
                </h2>
                <span className="font-data text-[12px] font-medium text-[#5C6E66]">
                  {aggregate.reportedCouncilCount}/{aggregate.applicableCouncilCount} reporting
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
                {/* Desktop & Tablet Table View */}
                <div className="hidden sm:block">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[#E2E8EE] bg-[#F4F6F8] text-[12px] font-medium text-[#5C6E66]">
                        <th className="px-4 py-2.5 font-medium">Area Council</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 text-right font-medium">Valid votes</th>
                        <th className="px-3 py-2.5 text-right font-medium">Turnout</th>
                        <th className="px-4 py-2.5 font-medium">Leading</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8EE]">
                      {orderedCouncils.map((cs) => {
                        const leader = cs.leadingCandidates[0];
                        const isInteractive = cs.isApplicable;
                        const displayName = getCouncilDisplayName(
                          cs.areaCouncil.code,
                          cs.areaCouncil.name,
                          cs.areaCouncil.short_name
                        );
                        const leadingText =
                          !cs.isApplicable || !cs.hasAcceptedResult
                            ? '—'
                            : cs.leadingCandidates.length > 1
                              ? `Tied (${cs.leadingCandidates.map((l) => l.partyAbbreviation).join('/')})`
                              : leader
                                ? leader.partyAbbreviation
                                : '—';

                        return (
                          <tr
                            key={cs.areaCouncil.id}
                            onClick={isInteractive ? () => setDetailCouncil(cs) : undefined}
                            onKeyDown={
                              isInteractive
                                ? (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setDetailCouncil(cs);
                                    }
                                  }
                                : undefined
                            }
                            tabIndex={isInteractive ? 0 : undefined}
                            role={isInteractive ? 'button' : undefined}
                            className={
                              isInteractive
                                ? 'cursor-pointer transition-colors hover:bg-[#F4F6F8] focus-visible:bg-[#F4F6F8] focus-visible:outline-none'
                                : 'bg-[#F4F6F8]/60 text-[#5C6E66]'
                            }
                          >
                            <td className="px-4 py-3 font-medium text-[#172B24]">
                              <span>{displayName}</span>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {!cs.isApplicable ? (
                                <span className="text-[12px] text-[#5C6E66]">Not in constituency</span>
                              ) : (
                                <StatusLabel status={cs.reportingStatus} compact />
                              )}
                            </td>
                            <td className="font-data px-3 py-3 text-right font-medium text-[#172B24] whitespace-nowrap">
                              {cs.isApplicable && cs.hasAcceptedResult
                                ? formatVoteNumber(cs.validVotes)
                                : '—'}
                            </td>
                            <td className="font-data px-3 py-3 text-right text-[#172B24] whitespace-nowrap">
                              {cs.isApplicable && cs.hasAcceptedResult
                                ? formatPercent(cs.turnoutPercent)
                                : '—'}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-semibold ${
                                    leadingText === 'APC' ? 'text-[#14532D]' : 'text-[#172B24]'
                                  }`}
                                >
                                  {leadingText}
                                </span>
                                {isInteractive && (
                                  <ChevronRight
                                    className="h-4 w-4 shrink-0 text-[#5C6E66]"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Cards/Rows (zero horizontal overflow, 44px+ touch targets) */}
                <div className="divide-y divide-[#E2E8EE] sm:hidden">
                  {orderedCouncils.map((cs) => {
                    const leader = cs.leadingCandidates[0];
                    const isInteractive = cs.isApplicable;
                    const displayName = getCouncilDisplayName(
                      cs.areaCouncil.code,
                      cs.areaCouncil.name,
                      cs.areaCouncil.short_name
                    );
                    const leadingText =
                      !cs.isApplicable || !cs.hasAcceptedResult
                        ? '—'
                        : cs.leadingCandidates.length > 1
                          ? `Tied (${cs.leadingCandidates.map((l) => l.partyAbbreviation).join('/')})`
                          : leader
                            ? leader.partyAbbreviation
                            : '—';

                    const content = (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-semibold text-[#172B24]">
                            {displayName}
                          </span>
                          {isInteractive && (
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-[#5C6E66]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]">
                          {!cs.isApplicable ? (
                            <span className="text-[#5C6E66]">Not in constituency</span>
                          ) : (
                            <StatusLabel status={cs.reportingStatus} compact />
                          )}
                          <div className="font-data flex items-center gap-2 text-[#172B24]">
                            <span>
                              {cs.isApplicable && cs.hasAcceptedResult
                                ? `${formatVoteNumber(cs.validVotes)} votes`
                                : '—'}
                            </span>
                            {cs.isApplicable && cs.hasAcceptedResult && (
                              <>
                                <span className="text-[#CBD5DF]" aria-hidden="true">|</span>
                                <span>{formatPercent(cs.turnoutPercent)}</span>
                                <span className="text-[#CBD5DF]" aria-hidden="true">|</span>
                                <span
                                  className={`font-semibold ${
                                    leadingText === 'APC' ? 'text-[#14532D]' : 'text-[#172B24]'
                                  }`}
                                >
                                  {leadingText}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </>
                    );

                    return isInteractive ? (
                      <button
                        key={cs.areaCouncil.id}
                        type="button"
                        onClick={() => setDetailCouncil(cs)}
                        className="block min-h-[58px] w-full px-3.5 py-3 text-left transition-colors hover:bg-[#F4F6F8]"
                      >
                        {content}
                      </button>
                    ) : (
                      <div
                        key={cs.areaCouncil.id}
                        className="bg-[#F4F6F8]/60 px-3.5 py-3 text-[#5C6E66]"
                      >
                        {content}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          {/* 6. LIVE ACTIVITY — Submissions, Corrections & Reported Incidents */}
          <ActivityFeed events={snapshot.activityFeed} highlightedIds={highlightedEventIds} />
        </>
      )}

      {/* 7. FOOTER — Discreet Independent Monitoring Disclaimer */}
      <CivicLegendNotice
        disclaimer={snapshot.settings.public_disclaimer}
        lastUpdatedLabel={lastUpdatedFooterNode}
      />

      {/* Area Council Detail Modal */}
      <CouncilDetailModal
        summary={detailCouncil}
        contestTitle={aggregate?.contest.title ?? ''}
        incidents={detailCouncilIncidents}
        onClose={() => setDetailCouncil(null)}
      />

      {/* Political Party Area Council Breakdown Modal */}
      {detailParty && aggregate && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#172B24]/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-detail-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-xl border border-[#E2E8EE] bg-white p-4 shadow-xl sm:rounded-xl sm:p-5">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E2E8EE] sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8EE] pb-3.5">
              <div className="flex items-center gap-3">
                <PartyLogo
                  abbreviation={detailParty.partyAbbreviation}
                  name={detailParty.partyName}
                  logoUrl={detailParty.partyLogoUrl}
                  colorHex={detailParty.partyColor}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-[12px] text-[#5C6E66]">{aggregate.contest.title}</p>
                  <h2 id="party-detail-title" className="text-[16px] font-semibold text-[#172B24]">
                    {detailParty.candidateName}
                  </h2>
                  {detailParty.runningMateName && (
                    <p className="text-[12px] text-[#5C6E66]">
                      Running mate: {detailParty.runningMateName}
                    </p>
                  )}
                  <p className="text-[12px] text-[#5C6E66]">
                    {detailParty.partyAbbreviation} · {detailParty.partyName}
                    {detailParty.sourcePublicationDate
                      ? ` · INEC list (${detailParty.sourcePublicationDate})`
                      : ''}
                  </p>
                  {detailParty.officialRemarks && (
                    <p className="mt-0.5 text-[11px] text-[#5C6E66]">{detailParty.officialRemarks}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailParty(null)}
                className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-1 items-center justify-center rounded-lg text-[#5C6E66] hover:bg-[#F4F6F8] hover:text-[#172B24]"
                aria-label="Close party breakdown"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-3 border-b border-[#E2E8EE] pb-3.5">
              <div>
                <div className="text-[12px] text-[#5C6E66]">Total votes</div>
                <div className="font-data mt-0.5 text-[20px] font-semibold text-[#172B24]">
                  {hasResults ? formatVoteNumber(detailParty.votes) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#5C6E66]">Share of valid votes</div>
                <div className="font-data mt-0.5 text-[20px] font-semibold text-[#14532D]">
                  {hasResults ? formatPercent(detailParty.voteSharePercent) : '—'}
                </div>
              </div>
            </div>

            <div className="mt-3.5">
              <h3 className="text-[13px] font-semibold text-[#172B24]">Votes by Area Council</h3>
              <div className="mt-2 divide-y divide-[#E2E8EE]">
                {orderedCouncils
                  .filter((cs) => cs.isApplicable)
                  .map((cs) => (
                    <div
                      key={cs.areaCouncil.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                    >
                      <div>
                        <div className="font-medium text-[#172B24]">
                          {getCouncilDisplayName(
                            cs.areaCouncil.code,
                            cs.areaCouncil.name,
                            cs.areaCouncil.short_name
                          )}
                        </div>
                        <div className="text-[12px] text-[#5C6E66]">
                          {cs.isDisputed
                            ? 'Disputed (excluded)'
                            : cs.hasAcceptedResult
                              ? `${formatPercent(cs.selectedPartyContributionPercent)} of party total`
                              : 'Awaiting results'}
                        </div>
                      </div>
                      <div className="font-data font-semibold text-[#172B24]">
                        {cs.hasAcceptedResult ? formatVoteNumber(cs.selectedPartyVotes) : '—'}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
