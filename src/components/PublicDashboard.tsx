import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FlaskConical,
  ShieldCheck,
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
import type { DashboardSnapshot } from '../types/election';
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

type PrimaryTab = 'presidential' | 'senatorial' | 'house_of_reps' | 'area_council';

export const PublicDashboard: React.FC<PublicDashboardProps> = ({
  snapshot,
  highlightedEventIds,
  cachedTimestamp,
  isOnline = true,
  realtimeStatus = 'connected',
}) => {
  const enabledContests = useMemo(
    () => snapshot.contests.filter((c) => c.is_enabled).sort((a, b) => a.display_order - b.display_order),
    [snapshot.contests]
  );

  const areaCouncilContests = useMemo(
    () =>
      enabledContests.filter(
        (c) => c.category === 'area_council_chairmanship' || c.category === 'area_council_councillorship'
      ),
    [enabledContests]
  );

  const horContests = useMemo(
    () => enabledContests.filter((c) => c.category === 'house_of_reps'),
    [enabledContests]
  );

  const [activeTab, setActiveTab] = useState<PrimaryTab>('presidential');
  const [selectedHorContestId, setSelectedHorContestId] = useState<string>('');
  const [selectedAcContestId, setSelectedAcContestId] = useState<string>('');
  const [detailCouncil, setDetailCouncil] = useState<CouncilResultSummary | null>(null);
  const [detailParty, setDetailParty] = useState<CandidateStanding | null>(null);
  const [showUpdates, setShowUpdates] = useState(false);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  // Tick every second so the Nigerian Time (WAT) countdown updates live and auto-transitions at zero
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!selectedHorContestId && horContests.length > 0) {
      setSelectedHorContestId(horContests[0].id);
    }
  }, [horContests, selectedHorContestId]);

  useEffect(() => {
    if (!selectedAcContestId && areaCouncilContests.length > 0) {
      setSelectedAcContestId(areaCouncilContests[0].id);
    }
  }, [areaCouncilContests, selectedAcContestId]);

  useEffect(() => {
    if (!detailParty) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailParty(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailParty]);

  const electionMode = useMemo(
    () =>
      deriveElectionMode({
        election: snapshot.election,
        contests: snapshot.contests,
        declarations: snapshot.declarations,
        now: nowTick,
      }),
    [snapshot.election, snapshot.contests, snapshot.declarations, nowTick]
  );

  const activeContest = useMemo(() => {
    if (activeTab === 'presidential') {
      return enabledContests.find((c) => c.category === 'presidential') ?? enabledContests[0] ?? null;
    }
    if (activeTab === 'senatorial') {
      return enabledContests.find((c) => c.category === 'senatorial') ?? null;
    }
    if (activeTab === 'house_of_reps') {
      return horContests.find((c) => c.id === selectedHorContestId) ?? horContests[0] ?? null;
    }
    return areaCouncilContests.find((c) => c.id === selectedAcContestId) ?? areaCouncilContests[0] ?? null;
  }, [activeTab, enabledContests, horContests, selectedHorContestId, areaCouncilContests, selectedAcContestId]);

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

  // Alphabetical order matching Abaji, AMAC, Bwari, Gwagwalada, Kuje, Kwali
  const orderedCouncils = useMemo(() => {
    if (!aggregate) return [];
    return [...aggregate.councilSummaries].sort((a, b) =>
      a.areaCouncil.short_name.localeCompare(b.areaCouncil.short_name)
    );
  }, [aggregate]);

  const tabs: Array<{ id: PrimaryTab; label: string }> = [
    { id: 'presidential', label: 'Presidential' },
    { id: 'senatorial', label: 'Senatorial' },
    { id: 'house_of_reps', label: 'House of Representatives' },
  ];
  if (areaCouncilContests.length > 0) {
    tabs.push({ id: 'area_council', label: 'Area Council' });
  }

  const overallStatus = useMemo(() => {
    if (!aggregate) return null;
    if (aggregate.activeDeclaration || electionMode === 'final') {
      return {
        label: 'Officially declared (INEC)',
        icon: <Award className="h-4 w-4 shrink-0" aria-hidden="true" />,
        cls: 'text-[#064E3B]',
      };
    }
    if (electionMode === 'pre_election' && aggregate.reportedCouncilCount === 0) {
      return {
        label: 'Pre-election preparation',
        icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
        cls: 'text-[#4C635B]',
      };
    }
    if (aggregate.reportedCouncilCount === 0) {
      return {
        label: 'Awaiting results',
        icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
        cls: 'text-[#4C635B]',
      };
    }
    const allReportedVerified = aggregate.councilSummaries
      .filter((c) => c.isApplicable && c.hasAcceptedResult && !c.isDisputed)
      .every((c) => c.verificationLabel === 'Verified');
    if (allReportedVerified) {
      return {
        label: 'Verified monitoring figures (not official INEC declaration)',
        icon: <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />,
        cls: 'text-[#007A4D]',
      };
    }
    return {
      label: 'Provisional monitoring figures (not official INEC declaration)',
      icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
      cls: 'text-amber-700',
    };
  }, [aggregate, electionMode]);

  const formattedLastSync = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-NG', {
        timeZone: 'Africa/Lagos',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date(snapshot.fetchedAt));
    } catch {
      return new Date(snapshot.fetchedAt).toLocaleString('en-NG');
    }
  }, [snapshot.fetchedAt]);

  return (
    <div className="space-y-10">
      {/* Unmistakable Practice Mode Banner whenever viewing demo data */}
      {snapshot.environment === 'demo' && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4 text-sm text-amber-950"
        >
          <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <div className="font-semibold text-amber-950">PRACTICE MODE — FICTIONAL DATA</div>
            <p className="mt-0.5 text-amber-900">
              These are simulated practice results for staff training only and are completely separate from live election data.
            </p>
          </div>
        </div>
      )}

      {/* Main Public Heading */}
      <section className="space-y-6">
        <div className="text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-balance text-[#11211C] sm:text-4xl">
            {snapshot.election?.title || '2027 FCT Election Results'}
          </h1>
          <p className="mx-auto mt-2.5 max-w-2xl text-sm leading-relaxed text-[#4C635B] sm:text-base">
            Independent public election monitoring across Abaji, AMAC, Bwari, Gwagwalada, Kuje, and Kwali.
          </p>
        </div>

        {/* Prominent 1-Second Nigerian Time (WAT, UTC+1) Election Countdown */}
        <ElectionCountdown
          election={snapshot.election}
          electionMode={electionMode}
          now={nowTick}
          reportedCouncilCount={aggregate?.reportedCouncilCount ?? 0}
          applicableCouncilCount={aggregate?.applicableCouncilCount ?? 6}
        />
      </section>

      {/* Quiet Offline Notice — shown ONLY when actually offline or viewing cached data */}
      {(!isOnline || cachedTimestamp) && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-3.5 text-sm text-amber-950"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            You are offline. Showing the last saved results
            {cachedTimestamp ? (
              <>
                {' '}from{' '}
                <strong className="font-data font-semibold">
                  {new Date(cachedTimestamp).toLocaleString('en-NG')}
                </strong>
              </>
            ) : null}
            .
          </span>
        </div>
      )}

      {/* Election Category Selector: Presidential · Senatorial · House of Representatives */}
      <section aria-label="Election category" className="space-y-4">
        <div
          className="grid grid-cols-1 gap-2 rounded-2xl bg-[#F2F6F4] p-1.5 sm:inline-flex sm:w-auto sm:flex-wrap"
          role="tablist"
          aria-label="Choose an election category"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={activeTab === tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setDetailParty(null);
              }}
              className={`min-h-[46px] rounded-xl px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[#007A4D] text-white'
                  : 'text-[#2B423B] hover:bg-white/80 hover:text-[#11211C]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* House of Representatives Constituency Picker (Never combined) */}
        {activeTab === 'house_of_reps' && horContests.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-medium text-[#4C635B]">Constituency:</span>
            {horContests.map((c) => {
              const active = activeContest?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedHorContestId(c.id);
                    setDetailParty(null);
                  }}
                  className={`min-h-[44px] rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'border-[#007A4D] bg-[#F4FAF6] text-[#064E3B]'
                      : 'border-[#DCE6E1] bg-white text-[#4C635B] hover:border-[#007A4D]/50 hover:text-[#11211C]'
                  }`}
                >
                  {c.title.replace('House of Representatives — ', '')}
                </button>
              );
            })}
          </div>
        )}

        {/* Optional Area Council Contest Picker (only if enabled by admin) */}
        {activeTab === 'area_council' && areaCouncilContests.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="ac-contest-select" className="text-sm font-medium text-[#4C635B]">
              Select race:
            </label>
            <select
              id="ac-contest-select"
              value={activeContest?.id ?? ''}
              onChange={(e) => {
                setSelectedAcContestId(e.target.value);
                setDetailParty(null);
              }}
              className="min-h-[46px] rounded-xl border border-[#C2D4CB] bg-white px-4 py-2 text-sm font-medium text-[#11211C]"
            >
              {areaCouncilContests.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} {c.ward_name ? `— ${c.ward_name}` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {!aggregate ? (
        <div className="rounded-2xl border border-[#DCE6E1] bg-white p-12 text-center text-base text-[#4C635B]">
          No election is active in this category yet.
        </div>
      ) : (
        <>
          {/* Clean Summary Strip — Status, Leader, Votes, and Reporting Progress */}
          <section
            aria-label="Election summary"
            className="border-y border-[#E2EAE5] py-7"
          >
            <div className="flex flex-col justify-between gap-2 pb-6 sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium">
                  {overallStatus && (
                    <span className={`inline-flex items-center gap-1.5 font-medium ${overallStatus.cls}`}>
                      {overallStatus.icon}
                      <span>{overallStatus.label}</span>
                    </span>
                  )}
                  <span aria-hidden="true" className="text-[#9CB2A8]">·</span>
                  <span className="font-normal text-[#4C635B]">{aggregate.contest.title}</span>
                </div>
              </div>
              <div className="text-xs text-[#4C635B]">
                {aggregate.activeDeclaration ? (
                  <span className="font-medium text-[#064E3B]">
                    Declared {new Date(aggregate.activeDeclaration.declaration_time).toLocaleString('en-NG')} · Source:{' '}
                    {aggregate.activeDeclaration.source_reference}
                  </span>
                ) : (
                  <span>
                    {realtimeStatus === 'connected' && isOnline ? 'Live updates · ' : ''}
                    Updated{' '}
                    <strong className="font-data font-medium text-[#11211C]">{formattedLastSync} WAT</strong>
                  </span>
                )}
              </div>
            </div>

            <div className="grid gap-8 md:grid-cols-3 md:divide-x md:divide-[#E2EAE5]">
              {/* Leading / Preparation */}
              <div>
                <div className="text-xs font-medium text-[#4C635B]">
                  {aggregate.activeDeclaration || electionMode === 'final'
                    ? 'Officially declared winner'
                    : electionMode === 'pre_election' && aggregate.reportedCouncilCount === 0
                      ? 'Election status'
                      : 'Currently leading'}
                </div>
                {aggregate.leadingCandidates.length === 0 ? (
                  <div className="mt-2 text-2xl font-semibold text-[#11211C]">
                    {electionMode === 'pre_election' ? 'Preparation in progress' : 'No results reported yet'}
                  </div>
                ) : aggregate.isTie ? (
                  <div className="mt-2">
                    <div className="text-2xl font-semibold text-amber-700">
                      Tied ({aggregate.leadingCandidates.map((c) => c.partyAbbreviation).join(' & ')})
                    </div>
                    <p className="font-data mt-1 text-sm text-[#4C635B]">
                      {formatVoteNumber(aggregate.leadingCandidates[0].votes)} votes each
                    </p>
                  </div>
                ) : (
                  <div className="mt-2.5 flex items-center gap-3.5">
                    <PartyLogo
                      abbreviation={aggregate.leadingCandidates[0].partyAbbreviation}
                      name={aggregate.leadingCandidates[0].partyName}
                      logoUrl={aggregate.leadingCandidates[0].partyLogoUrl}
                      colorHex={aggregate.leadingCandidates[0].partyColor}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xl font-semibold text-[#11211C]">
                        {aggregate.leadingCandidates[0].candidateName}
                      </div>
                      <div className="mt-0.5 text-sm text-[#4C635B]">
                        <span className="font-medium text-[#11211C]">
                          {aggregate.leadingCandidates[0].partyAbbreviation}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-data font-bold text-[#11211C]">
                          {formatVoteNumber(aggregate.leadingCandidates[0].votes)}
                        </span>{' '}
                        <span className="font-data">
                          ({formatPercent(aggregate.leadingCandidates[0].voteSharePercent)})
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                {!aggregate.activeDeclaration && aggregate.leadingCandidates.length > 0 && (
                  <p className="mt-2 text-xs text-[#4C635B]">
                    Lead margin:{' '}
                    <strong className="font-data font-semibold text-[#11211C]">{formatVoteNumber(aggregate.voteMargin)}</strong>
                  </p>
                )}
              </div>

              {/* Total Votes Reported */}
              <div className="md:pl-8">
                <div className="text-xs font-medium text-[#4C635B]">Valid votes reported</div>
                <div className="font-data mt-2 text-3xl font-bold tracking-tight text-[#11211C] sm:text-4xl">
                  {aggregate.reportedCouncilCount > 0 ? formatVoteNumber(aggregate.totalValidVotes) : '0'}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#4C635B]">
                  <span>
                    {aggregate.isFinalTurnout ? 'Turnout' : 'Partial turnout'}:{' '}
                    <strong className="font-data font-semibold text-[#007A4D]">{formatPercent(aggregate.turnoutPercent)}</strong>
                  </span>
                  {aggregate.reportedCouncilCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Rejected:{' '}
                        <strong className="font-data font-semibold text-[#11211C]">
                          {formatVoteNumber(aggregate.totalRejectedBallots)}
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Area Councils Reporting Progress */}
              <div className="md:pl-8">
                <div className="flex items-center justify-between text-xs font-medium text-[#4C635B]">
                  <span>Area councils reported</span>
                  <span className="font-data font-semibold text-[#007A4D]">
                    {formatPercent(aggregate.reportingProgressPercent, 0)}
                  </span>
                </div>
                <div className="font-data mt-2 text-3xl font-bold tracking-tight text-[#11211C] sm:text-4xl">
                  {aggregate.reportedCouncilCount}{' '}
                  <span className="text-xl font-normal text-[#4C635B]">
                    of {aggregate.applicableCouncilCount}
                  </span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E8EFEA]">
                  <div
                    className="h-full rounded-full bg-[#007A4D] transition-all duration-300"
                    style={{ width: `${Math.min(100, aggregate.reportingProgressPercent ?? 0)}%` }}
                  />
                </div>
                {aggregate.disputedCouncilCount > 0 && (
                  <p className="mt-2 text-xs font-medium text-red-700">
                    {aggregate.disputedCouncilCount} council marked disputed (excluded from totals)
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Candidates & Political Parties */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold tracking-tight text-[#11211C]">
                  {electionMode === 'pre_election' && aggregate.reportedCouncilCount === 0
                    ? 'Participating candidates and political parties'
                    : 'Results by candidate and political party'}
                </h2>
                <p className="mt-1 text-sm text-[#4C635B]">
                  Official ballot order · Select any party to view votes across area councils
                </p>
              </div>
              <span className="font-data text-xs font-medium text-[#4C635B]">
                {aggregate.standings.length} {aggregate.standings.length === 1 ? 'party' : 'parties'}
              </span>
            </div>

            {aggregate.standings.length === 0 ? (
              <div className="rounded-2xl border border-[#DCE6E1] bg-[#FAFCFB] py-12 text-center">
                <p className="text-base font-semibold text-[#11211C]">
                  Candidate list to be published
                </p>
                <p className="mt-1 text-sm text-[#4C635B]">
                  Participating political parties and candidates will appear here once configured.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E2EAE5] border-y border-[#E2EAE5]">
                {aggregate.standings.map((st) => (
                  <button
                    key={st.candidateId}
                    type="button"
                    onClick={() => setDetailParty(st)}
                    className="group block w-full py-4 text-left transition-colors hover:bg-[#F7FAF8] px-2 -mx-2 rounded-xl"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="font-data w-5 shrink-0 text-xs font-medium text-[#627870]">
                          {st.ballotOrder}
                        </span>
                        <PartyLogo
                          abbreviation={st.partyAbbreviation}
                          name={st.partyName}
                          logoUrl={st.partyLogoUrl}
                          colorHex={st.partyColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="text-base font-semibold text-[#11211C]">{st.candidateName}</span>
                            <span className="text-sm font-medium text-[#007A4D]">{st.partyAbbreviation}</span>
                          </div>
                          <div className="truncate text-xs text-[#4C635B]">
                            {st.partyName}
                            {st.runningMateName ? ` · Running mate: ${st.runningMateName}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="font-data text-right">
                          <div className="text-lg font-bold text-[#11211C]">
                            {aggregate.reportedCouncilCount > 0 ? formatVoteNumber(st.votes) : '—'}
                          </div>
                          <div className="text-xs font-normal text-[#4C635B]">
                            {aggregate.reportedCouncilCount > 0 ? formatPercent(st.voteSharePercent) : 'Awaiting'}
                          </div>
                        </div>
                        <ChevronRight
                          className="h-4 w-4 text-[#9CB2A8] transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </div>
                    </div>

                    {aggregate.reportedCouncilCount > 0 && (
                      <div className="mt-3 pl-8">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8EFEA]">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                              backgroundColor: st.partyColor || '#007A4D',
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}

            {aggregate.disputedSummaries.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Disputed area councils (excluded from overall totals)</span>
                </div>
                <div className="mt-3 divide-y divide-red-200/70">
                  {aggregate.disputedSummaries.map((dc) => (
                    <div key={dc.areaCouncil.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="font-medium text-[#11211C]">{dc.areaCouncil.name}</span>
                      <button
                        type="button"
                        onClick={() => setDetailCouncil(dc)}
                        className="font-medium text-red-700 underline underline-offset-4"
                      >
                        View details
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Six FCT Area Councils: Abaji, AMAC, Bwari, Gwagwalada, Kuje, Kwali */}
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[#11211C]">
                FCT area councils
              </h2>
              <p className="mt-1 text-sm text-[#4C635B]">
                Select any area council to view detailed vote counts, percentages, and turnout
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {orderedCouncils.map((cs) => {
                const leader = cs.leadingCandidates[0];
                const isInteractive = cs.isApplicable;

                const content = (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-semibold text-[#11211C]">
                        {cs.areaCouncil.short_name}
                      </h3>
                      {isInteractive && (
                        <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-[#9CB2A8]" aria-hidden="true" />
                      )}
                    </div>
                    {cs.areaCouncil.name !== cs.areaCouncil.short_name && (
                      <p className="mt-0.5 text-xs text-[#4C635B]">{cs.areaCouncil.name}</p>
                    )}

                    <div className="mt-2">
                      <StatusLabel status={cs.reportingStatus} verificationLabel={cs.verificationLabel} />
                    </div>

                    {!cs.isApplicable ? (
                      <p className="mt-5 text-sm text-[#627870]">Not in this constituency</p>
                    ) : !cs.hasAcceptedResult ? (
                      <p className="mt-5 text-sm text-[#4C635B]">Awaiting approved results</p>
                    ) : (
                      <div className="mt-5 flex items-end justify-between gap-4 border-t border-[#E8EFEA] pt-4">
                        <div className="min-w-0">
                          <div className="text-xs text-[#4C635B]">Leading</div>
                          <div className="mt-0.5 truncate text-sm font-semibold text-[#11211C]">
                            {cs.leadingCandidates.length > 1
                              ? `Tied (${cs.leadingCandidates.map((l) => l.partyAbbreviation).join('/')})`
                              : leader
                                ? `${leader.partyAbbreviation} · ${leader.candidateName}`
                                : '—'}
                          </div>
                        </div>
                        <div className="font-data shrink-0 text-right">
                          <div className="text-xs text-[#4C635B]">Valid votes</div>
                          <div className="mt-0.5 text-base font-bold text-[#11211C]">
                            {formatVoteNumber(cs.validVotes)}
                          </div>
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
                    className="flex flex-col justify-between rounded-2xl border border-[#DCE6E1] bg-white p-5 text-left transition-colors hover:border-[#007A4D] hover:bg-[#FAFCFB]"
                  >
                    {content}
                  </button>
                ) : (
                  <div
                    key={cs.areaCouncil.id}
                    className="flex flex-col justify-between rounded-2xl border border-[#E8EFEA] bg-[#F8FAF9] p-5 opacity-70"
                  >
                    {content}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Published Updates Feed — Progressive Disclosure to Keep Results Front and Centre */}
          {snapshot.activityFeed.length > 0 && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setShowUpdates((v) => !v)}
                aria-expanded={showUpdates}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE6E1] bg-white px-4 text-sm font-medium text-[#2B423B] transition-colors hover:border-[#007A4D] hover:text-[#11211C]"
              >
                <span>
                  {showUpdates ? 'Hide recent updates' : `Show recent updates (${snapshot.activityFeed.length})`}
                </span>
                {showUpdates ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showUpdates && (
                <ActivityFeed events={snapshot.activityFeed} highlightedIds={highlightedEventIds} />
              )}
            </div>
          )}
        </>
      )}

      {/* Clear Independent Platform Notice */}
      <CivicLegendNotice disclaimer={snapshot.settings.public_disclaimer} />

      {/* Area Council Detail Modal */}
      <CouncilDetailModal
        summary={detailCouncil}
        contestTitle={aggregate?.contest.title ?? ''}
        onClose={() => setDetailCouncil(null)}
      />

      {/* Political Party Detail Modal */}
      {detailParty && aggregate && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-detail-title"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-[#DCE6E1] bg-white p-6 shadow-2xl sm:rounded-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCE6E1] sm:hidden" aria-hidden="true" />
            <div className="flex items-start justify-between gap-4 border-b border-[#E8EFEA] pb-4">
              <div className="flex items-center gap-3.5">
                <PartyLogo
                  abbreviation={detailParty.partyAbbreviation}
                  name={detailParty.partyName}
                  logoUrl={detailParty.partyLogoUrl}
                  colorHex={detailParty.partyColor}
                  size="lg"
                />
                <div>
                  <p className="text-xs font-medium text-[#4C635B]">{aggregate.contest.title}</p>
                  <h2 id="party-detail-title" className="mt-0.5 text-xl font-semibold text-[#11211C]">
                    {detailParty.candidateName}
                  </h2>
                  <p className="text-xs text-[#4C635B]">
                    {detailParty.partyAbbreviation} · {detailParty.partyName}
                    {detailParty.runningMateName ? ` · Running mate: ${detailParty.runningMateName}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailParty(null)}
                className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-[#4C635B] hover:bg-[#F2F6F4]"
                aria-label="Close party breakdown"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 border-b border-[#E8EFEA] pb-5">
              <div>
                <div className="text-xs text-[#4C635B]">Total votes reported</div>
                <div className="font-data mt-1 text-2xl font-bold text-[#11211C]">
                  {aggregate.reportedCouncilCount > 0 ? formatVoteNumber(detailParty.votes) : '0'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#4C635B]">Share of valid votes</div>
                <div className="font-data mt-1 text-2xl font-bold text-[#007A4D]">
                  {aggregate.reportedCouncilCount > 0 ? formatPercent(detailParty.voteSharePercent) : '—'}
                </div>
              </div>
            </div>

            <div className="mt-5">
              <h3 className="text-sm font-semibold text-[#11211C]">Votes by area council</h3>
              <div className="mt-3 divide-y divide-[#E8EFEA]">
                {orderedCouncils
                  .filter((cs) => cs.isApplicable)
                  .map((cs) => (
                    <div key={cs.areaCouncil.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                      <div>
                        <div className="font-medium text-[#11211C]">{cs.areaCouncil.name}</div>
                        <div className="text-xs text-[#4C635B]">
                          {cs.isDisputed
                            ? 'Disputed (excluded from total)'
                            : cs.hasAcceptedResult
                              ? `${formatPercent(cs.selectedPartyContributionPercent)} of party total`
                              : 'Awaiting results'}
                        </div>
                      </div>
                      <div className="font-data font-bold text-[#11211C]">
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
