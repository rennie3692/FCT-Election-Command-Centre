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
  const [sortMode, setSortMode] = useState<'votes' | 'ballot'>('votes');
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

  // Ballot order before results; switchable between By votes & Ballot order once results exist
  const displayedStandings = useMemo(() => {
    if (!aggregate) return [];
    const list = [...aggregate.standings];
    if (!hasResults || sortMode === 'ballot') {
      return list.sort((a, b) => a.ballotOrder - b.ballotOrder);
    }
    return list.sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
  }, [aggregate, hasResults, sortMode]);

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

  const showActivityFeed = useMemo(() => {
    if (snapshot.activityFeed.length === 0) return false;
    if (electionMode !== 'pre_election' || hasResults) return true;
    return snapshot.activityFeed.some(
      (ev) => ev.event_type === 'official_declaration' || ev.event_type === 'incident_published'
    );
  }, [snapshot.activityFeed, electionMode, hasResults]);

  const leaderCardValue = useMemo(() => {
    if (!aggregate || !hasResults || aggregate.leadingCandidates.length === 0) {
      return { primary: '—', secondary: null as string | null, isTie: false };
    }
    if (aggregate.isTie) {
      return {
        primary: `Tied (${aggregate.leadingCandidates.map((c) => c.partyAbbreviation).join('/')})`,
        secondary: `${formatVoteNumber(aggregate.leadingCandidates[0].votes)} votes each`,
        isTie: true,
      };
    }
    const leader = aggregate.leadingCandidates[0];
    return {
      primary: leader.partyAbbreviation,
      secondary: `${leader.candidateName} · ${formatPercent(leader.voteSharePercent)}`,
      isTie: false,
    };
  }, [aggregate, hasResults]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 1. Practice Mode Notice (only when viewing isolated demo environment) */}
      {snapshot.environment === 'demo' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[10px] border border-[#D97706]/40 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-950"
        >
          <FlaskConical className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>
            <strong className="font-semibold">Practice Mode</strong> — Fictional training data. Separate from live election results.
          </span>
        </div>
      )}

      {/* Offline cached-results notice — shown ONLY when offline */}
      {(!isOnline || cachedTimestamp) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[10px] border border-[#D97706]/40 bg-amber-50 px-3.5 py-2 text-[13px] text-amber-950"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>
            Offline — showing cached results
            {cachedTimestamp ? ` from ${formatWatShort(cachedTimestamp)} WAT` : ''}.
          </span>
        </div>
      )}

      {/* 2. Compact Election Countdown / Phase Status Strip */}
      <ElectionCountdown
        election={snapshot.election}
        contest={activeContest}
        electionMode={electionMode}
        now={nowTick}
        reportedCouncilCount={aggregate?.reportedCouncilCount ?? 0}
        applicableCouncilCount={aggregate?.applicableCouncilCount ?? 6}
      />

      {/* 3. Single Compact Election Selector Dropdown */}
      <section aria-label="Election selection" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[22px] font-semibold tracking-tight text-[#14251F] sm:text-[24px]">
          {activeContest?.title || snapshot.election?.title || '2027 FCT Elections'}
        </h1>

        {enabledContests.length > 0 && (
          <div className="w-full sm:w-auto sm:min-w-[260px]">
            <label htmlFor="public-contest-select" className="sr-only">
              Select election
            </label>
            <select
              id="public-contest-select"
              value={activeContest?.id ?? ''}
              onChange={(e) => {
                setSelectedContestId(e.target.value);
                setDetailParty(null);
                setDetailCouncil(null);
              }}
              className="min-h-[42px] w-full rounded-[10px] border border-[#DEE7E2] bg-white px-3 py-2 text-[14px] font-medium text-[#14251F] focus:border-[#075B43] focus:outline-none"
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
          </div>
        )}
      </section>

      {!aggregate ? (
        <div className="rounded-[10px] border border-[#DEE7E2] bg-white p-6 text-center text-[14px] text-[#64766D]">
          No active election configured.
        </div>
      ) : (
        <>
          {/* 4. Compact 2×2 (mobile) / 4-column (desktop) KPI Summary Grid */}
          <section aria-label="Key election metrics" className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
              {/* Valid votes */}
              <div className="rounded-[10px] border border-[#DEE7E2] bg-white p-3 sm:p-4">
                <div className="text-[12px] font-medium text-[#64766D]">Valid votes</div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#14251F] sm:text-[28px]">
                  {hasResults ? formatVoteNumber(aggregate.totalValidVotes) : '0'}
                </div>
                {aggregate.disputedCouncilCount > 0 && (
                  <div className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {aggregate.disputedCouncilCount} disputed excl.
                  </div>
                )}
              </div>

              {/* Voter turnout */}
              <div className="rounded-[10px] border border-[#DEE7E2] bg-white p-3 sm:p-4">
                <div className="flex items-center justify-between gap-1 text-[12px] font-medium text-[#64766D]">
                  <span>Voter turnout</span>
                  {hasResults && (
                    <span className="text-[11px] font-normal text-[#64766D]">
                      {aggregate.isFinalTurnout ? 'Final' : 'Partial'}
                    </span>
                  )}
                </div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#14251F] sm:text-[28px]">
                  {hasResults ? formatPercent(aggregate.turnoutPercent) : '—'}
                </div>
              </div>

              {/* Councils reporting */}
              <div className="rounded-[10px] border border-[#DEE7E2] bg-white p-3 sm:p-4">
                <div className="flex items-center justify-between gap-1 text-[12px] font-medium text-[#64766D]">
                  <span>Councils reporting</span>
                  {hasResults && (
                    <span className="font-data text-[11px] font-medium text-[#075B43]">
                      {formatPercent(aggregate.reportingProgressPercent, 0)}
                    </span>
                  )}
                </div>
                <div className="font-data mt-1 text-[24px] font-semibold leading-tight text-[#14251F] sm:text-[28px]">
                  {aggregate.reportedCouncilCount}/{aggregate.applicableCouncilCount}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#DEE7E2]">
                  <div
                    className="h-full rounded-full bg-[#075B43] transition-all duration-300"
                    style={{ width: `${Math.min(100, aggregate.reportingProgressPercent ?? 0)}%` }}
                  />
                </div>
              </div>

              {/* Leading candidate / Declared winner */}
              <div className="rounded-[10px] border border-[#DEE7E2] bg-white p-3 sm:p-4">
                <div className="text-[12px] font-medium text-[#64766D]">
                  {isOfficiallyDeclared ? 'Declared winner' : 'Leading candidate'}
                </div>
                <div
                  className={`mt-1 truncate text-[22px] font-semibold leading-tight sm:text-[26px] ${
                    leaderCardValue.isTie ? 'text-[#D97706]' : isOfficiallyDeclared ? 'text-[#075B43]' : 'text-[#14251F]'
                  }`}
                >
                  {leaderCardValue.primary}
                </div>
                {leaderCardValue.secondary && (
                  <div className="mt-1 truncate text-[12px] text-[#64766D]">
                    {leaderCardValue.secondary}
                  </div>
                )}
              </div>
            </div>

            {/* Progressive disclosure: More statistics */}
            <div>
              <button
                type="button"
                onClick={() => setShowMoreStats((v) => !v)}
                aria-expanded={showMoreStats}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-[13px] font-medium text-[#075B43] hover:underline"
              >
                <span>{showMoreStats ? 'Hide statistics' : 'More statistics'}</span>
                {showMoreStats ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {showMoreStats && (
                <div className="mt-2 grid grid-cols-2 gap-2.5 rounded-[10px] border border-[#DEE7E2] bg-white p-3 sm:grid-cols-4 sm:gap-3 sm:p-4">
                  <div>
                    <div className="text-[12px] text-[#64766D]">Registered voters</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#14251F]">
                      {aggregate.totalRegisteredVotersAllApplicable > 0
                        ? formatVoteNumber(aggregate.totalRegisteredVotersAllApplicable)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#64766D]">Accredited voters</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#14251F]">
                      {hasResults ? formatVoteNumber(aggregate.totalAccreditedVoters) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#64766D]">Rejected ballots</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#14251F]">
                      {hasResults ? formatVoteNumber(aggregate.totalRejectedBallots) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#64766D]">Total votes cast</div>
                    <div className="font-data mt-0.5 text-[15px] font-semibold text-[#14251F]">
                      {hasResults ? formatVoteNumber(aggregate.totalVotesCast) : '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 5. Candidate Standings */}
          <section aria-label="Candidate standings" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-[#14251F] sm:text-[18px]">
                Candidate standings
              </h2>

              {hasResults && displayedStandings.length > 1 && (
                <div
                  className="inline-flex rounded-lg border border-[#DEE7E2] bg-white p-0.5 text-[12px]"
                  role="group"
                  aria-label="Sort candidate standings"
                >
                  <button
                    type="button"
                    onClick={() => setSortMode('votes')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      sortMode === 'votes'
                        ? 'bg-[#075B43] text-white'
                        : 'text-[#64766D] hover:text-[#14251F]'
                    }`}
                  >
                    By votes
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortMode('ballot')}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      sortMode === 'ballot'
                        ? 'bg-[#075B43] text-white'
                        : 'text-[#64766D] hover:text-[#14251F]'
                    }`}
                  >
                    Ballot order
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-[10px] border border-[#DEE7E2] bg-white">
              {displayedStandings.length === 0 ? (
                <div className="px-4 py-6 text-center text-[14px] text-[#64766D]">
                  Candidate list pending.
                </div>
              ) : (
                <div className="divide-y divide-[#DEE7E2]">
                  {displayedStandings.map((st) => (
                    <button
                      key={st.candidateId}
                      type="button"
                      onClick={() => setDetailParty(st)}
                      className="block w-full px-3.5 py-3 text-left transition-colors hover:bg-[#F6F8F7] sm:px-4"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                          <PartyLogo
                            abbreviation={st.partyAbbreviation}
                            name={st.partyName}
                            logoUrl={st.partyLogoUrl}
                            colorHex={st.partyColor}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-[13px] font-semibold text-[#075B43]">
                                {st.partyAbbreviation}
                              </span>
                              <span className="truncate text-[14px] font-medium text-[#14251F]">
                                {st.candidateName}
                              </span>
                            </div>
                            {st.runningMateName && (
                              <div className="hidden truncate text-[12px] text-[#64766D] sm:block">
                                {st.runningMateName}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <div className="font-data text-right">
                            <div className="text-[14px] font-semibold text-[#14251F]">
                              {hasResults ? formatVoteNumber(st.votes) : '—'}
                            </div>
                            <div className="text-[12px] text-[#64766D]">
                              {hasResults ? formatPercent(st.voteSharePercent) : 'Ballot #' + st.ballotOrder}
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 text-[#64766D]" aria-hidden="true" />
                        </div>
                      </div>

                      {hasResults && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F6F8F7]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                              backgroundColor: st.partyColor || '#075B43',
                            }}
                          />
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {hasResults && !isOfficiallyDeclared && (
                <div className="border-t border-[#DEE7E2] bg-[#F6F8F7] px-3.5 py-2 text-[12px] text-[#64766D] sm:px-4">
                  Provisional results are subject to official declaration by INEC.
                </div>
              )}
            </div>

            {aggregate.disputedSummaries.length > 0 && (
              <div className="rounded-[10px] border border-[#DC2626]/30 bg-red-50/70 px-3.5 py-2.5 text-[13px]">
                <div className="flex items-center gap-2 font-medium text-[#DC2626]">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Disputed councils (excluded from totals)</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {aggregate.disputedSummaries.map((dc) => (
                    <button
                      key={dc.areaCouncil.id}
                      type="button"
                      onClick={() => setDetailCouncil(dc)}
                      className="rounded-lg border border-[#DC2626]/30 bg-white px-2.5 py-1 text-[12px] font-medium text-[#DC2626] hover:bg-red-50"
                    >
                      {dc.areaCouncil.short_name} · View
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 6. Six FCT Area Councils (2-column mobile / 3-column desktop) */}
          <section id="area-councils" aria-label="FCT Area Councils" className="scroll-mt-20 space-y-2.5">
            <h2 className="text-[16px] font-semibold text-[#14251F] sm:text-[18px]">
              Area councils
            </h2>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
              {orderedCouncils.map((cs) => {
                const leader = cs.leadingCandidates[0];
                const isInteractive = cs.isApplicable;

                const body = (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-[14px] font-semibold text-[#14251F] sm:text-[15px]">
                        {cs.areaCouncil.short_name}
                      </h3>
                      {isInteractive && (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#64766D]" aria-hidden="true" />
                      )}
                    </div>

                    {!cs.isApplicable ? (
                      <p className="mt-2 text-[12px] text-[#64766D]">Not in constituency</p>
                    ) : !cs.hasAcceptedResult ? (
                      <p className="mt-2 text-[12px] text-[#64766D]">Awaiting results.</p>
                    ) : (
                      <div className="mt-2 space-y-1.5">
                        <StatusLabel status={cs.reportingStatus} compact />
                        <div className="flex items-baseline justify-between gap-2 border-t border-[#DEE7E2] pt-2">
                          <span className="truncate text-[12px] font-medium text-[#14251F]">
                            {cs.leadingCandidates.length > 1
                              ? `Tied (${cs.leadingCandidates.map((l) => l.partyAbbreviation).join('/')})`
                              : leader
                                ? leader.partyAbbreviation
                                : '—'}
                          </span>
                          <span className="font-data shrink-0 text-[13px] font-semibold text-[#14251F]">
                            {formatVoteNumber(cs.validVotes)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                );

                return isInteractive ? (
                  <button
                    key={cs.areaCouncil.id}
                    type="button"
                    onClick={() => setDetailCouncil(cs)}
                    className="flex flex-col justify-between rounded-[10px] border border-[#DEE7E2] bg-white p-3 text-left transition-colors hover:border-[#075B43] sm:p-3.5"
                  >
                    {body}
                  </button>
                ) : (
                  <div
                    key={cs.areaCouncil.id}
                    className="flex flex-col justify-between rounded-[10px] border border-[#DEE7E2] bg-[#F6F8F7] p-3 opacity-70 sm:p-3.5"
                  >
                    {body}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 7. Recent Election Updates (hidden when empty or pre-election with no meaningful updates) */}
          {showActivityFeed && (
            <ActivityFeed events={snapshot.activityFeed} highlightedIds={highlightedEventIds} />
          )}
        </>
      )}

      {/* 8. Concise Last-Updated Timestamp Line */}
      <div className="text-[12px] text-[#64766D]">
        {lastResultTimestamp ? (
          <span>
            Last result update:{' '}
            <strong className="font-data font-medium text-[#14251F]">
              {formatWatShort(lastResultTimestamp)} WAT
            </strong>
            <span aria-hidden="true"> · </span>
            Checked <span className="font-data">{formatWatShort(snapshot.fetchedAt)} WAT</span>
          </span>
        ) : (
          <span>
            No results reported yet
            <span aria-hidden="true"> · </span>
            Checked <span className="font-data">{formatWatShort(snapshot.fetchedAt)} WAT</span>
          </span>
        )}
      </div>

      {/* Neutral Civic Footer */}
      <CivicLegendNotice disclaimer={snapshot.settings.public_disclaimer} />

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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-detail-title"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-[#DEE7E2] bg-white p-4 sm:rounded-xl sm:p-5">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DEE7E2] sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3 border-b border-[#DEE7E2] pb-3.5">
              <div className="flex items-center gap-3">
                <PartyLogo
                  abbreviation={detailParty.partyAbbreviation}
                  name={detailParty.partyName}
                  logoUrl={detailParty.partyLogoUrl}
                  colorHex={detailParty.partyColor}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-[12px] text-[#64766D]">{aggregate.contest.title}</p>
                  <h2 id="party-detail-title" className="text-[17px] font-semibold text-[#14251F]">
                    {detailParty.candidateName}
                  </h2>
                  <p className="text-[12px] text-[#64766D]">
                    {detailParty.partyAbbreviation} · {detailParty.partyName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailParty(null)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64766D] hover:bg-[#F6F8F7]"
                aria-label="Close party breakdown"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-3 border-b border-[#DEE7E2] pb-3.5">
              <div>
                <div className="text-[12px] text-[#64766D]">Total votes</div>
                <div className="font-data mt-0.5 text-[22px] font-semibold text-[#14251F]">
                  {hasResults ? formatVoteNumber(detailParty.votes) : '0'}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[#64766D]">Share of valid votes</div>
                <div className="font-data mt-0.5 text-[22px] font-semibold text-[#075B43]">
                  {hasResults ? formatPercent(detailParty.voteSharePercent) : '—'}
                </div>
              </div>
            </div>

            <div className="mt-3.5">
              <h3 className="text-[13px] font-semibold text-[#14251F]">Votes by area council</h3>
              <div className="mt-2 divide-y divide-[#DEE7E2]">
                {orderedCouncils
                  .filter((cs) => cs.isApplicable)
                  .map((cs) => (
                    <div key={cs.areaCouncil.id} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                      <div>
                        <div className="font-medium text-[#14251F]">{cs.areaCouncil.short_name}</div>
                        <div className="text-[12px] text-[#64766D]">
                          {cs.isDisputed
                            ? 'Disputed (excluded)'
                            : cs.hasAcceptedResult
                              ? `${formatPercent(cs.selectedPartyContributionPercent)} of party total`
                              : 'Awaiting results'}
                        </div>
                      </div>
                      <div className="font-data font-semibold text-[#14251F]">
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
