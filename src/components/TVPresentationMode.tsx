import React, { useEffect, useMemo, useState } from 'react';
import { Clock, FlaskConical, Maximize2, Pause, Play, SkipBack, SkipForward, Wifi, WifiOff, X } from 'lucide-react';
import { calculateContestAggregate, deriveElectionMode, formatPercent, formatVoteNumber } from '../lib/calculations';
import { formatWatDateTime, getElectionTargetDateWat } from '../lib/fctGeography';
import type { DashboardSnapshot } from '../types/election';
import { PartyLogo, StatusLabel } from './CivicPrimitives';
import { formatCountdownCompact, getCountdownParts, padTwo } from './ElectionCountdown';

interface TVPresentationModeProps {
  snapshot: DashboardSnapshot;
  isOnline?: boolean;
  realtimeStatus?: 'connecting' | 'connected' | 'offline' | 'error';
  onClose: () => void;
}

interface TvSlide {
  id: string;
  type: 'countdown' | 'contest_overview';
  contestId?: string;
}

export const TVPresentationMode: React.FC<TVPresentationModeProps> = ({
  snapshot,
  isOnline = true,
  realtimeStatus = 'connected',
  onClose,
}) => {
  const intervalSeconds = Math.max(5, snapshot.settings.tv_rotation_interval_seconds || 15);
  const [paused, setPaused] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const enabledContests = useMemo(
    () => snapshot.contests.filter((c) => c.is_enabled).sort((a, b) => a.display_order - b.display_order),
    [snapshot.contests]
  );

  const aggregates = useMemo(
    () =>
      enabledContests.map((contest) =>
        calculateContestAggregate({
          contest,
          areaCouncils: snapshot.areaCouncils,
          contestGeoAssignments: snapshot.contestGeoAssignments,
          parties: snapshot.parties,
          candidates: snapshot.candidates,
          registeredVoters: snapshot.registeredVoters,
          currentResults: snapshot.currentResults,
          declarations: snapshot.declarations,
        })
      ),
    [enabledContests, snapshot]
  );

  const leadContest = enabledContests[0] ?? null;
  const targetDate = useMemo(
    () => getElectionTargetDateWat(snapshot.election, leadContest),
    [snapshot.election, leadContest]
  );
  const countdownParts = useMemo(
    () => (targetDate ? getCountdownParts(targetDate, nowTick) : null),
    [targetDate, nowTick]
  );
  const electionMode = useMemo(
    () =>
      deriveElectionMode({
        election: snapshot.election,
        contests: snapshot.contests,
        declarations: snapshot.declarations,
        activeContest: leadContest,
        now: nowTick,
      }),
    [snapshot.election, snapshot.contests, snapshot.declarations, leadContest, nowTick]
  );

  const showCountdownSlide = Boolean(
    electionMode === 'pre_election' && targetDate && countdownParts && !countdownParts.isComplete
  );

  const slides: TvSlide[] = useMemo(() => {
    const list: TvSlide[] = [];
    if (showCountdownSlide) {
      list.push({ id: 'tv-countdown', type: 'countdown' });
    }
    for (const agg of aggregates) {
      list.push({ id: `ov-${agg.contest.id}`, type: 'contest_overview', contestId: agg.contest.id });
    }
    return list;
  }, [aggregates, showCountdownSlide]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIndex((idx) => (idx + 1) % slides.length);
    }, intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, intervalSeconds]);

  const safeIdx = slides.length > 0 ? slideIndex % slides.length : 0;
  const activeSlide = slides[safeIdx] ?? null;
  const activeAgg = activeSlide?.contestId
    ? aggregates.find((a) => a.contest.id === activeSlide.contestId) ?? null
    : null;

  const standings = useMemo(() => {
    if (!activeAgg) return [];
    const list = [...activeAgg.standings];
    if (activeAgg.reportedCouncilCount > 0) {
      return list.sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
    }
    return list.sort((a, b) => a.ballotOrder - b.ballotOrder);
  }, [activeAgg]);

  const requestFullScreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0F1F1A] text-white">
      {/* Practice Mode Banner */}
      {snapshot.environment === 'demo' && (
        <div className="flex items-center justify-center gap-2 bg-[#D97706] px-4 py-1.5 text-[13px] font-semibold text-white">
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>PRACTICE MODE — Fictional training data</span>
        </div>
      )}

      {/* Minimal Top Broadcast Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#075B43] px-6 py-3">
        <div className="flex items-center gap-3">
          <img src="/icon.svg" alt="" className="h-8 w-8 rounded-md" />
          <div>
            <h1 className="text-[18px] font-semibold tracking-tight text-white">
              FCT Election Command Centre
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {showCountdownSlide && countdownParts && (
            <span className="font-data hidden items-center gap-1.5 rounded-lg bg-black/25 px-3 py-1.5 text-[12px] font-medium text-white sm:inline-flex">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{formatCountdownCompact(countdownParts)}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1.5 text-[12px] text-white/90">
            {!isOnline ? (
              <WifiOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            ) : (
              <Wifi className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
            )}
            <span>{!isOnline ? 'Offline' : realtimeStatus === 'connected' ? 'Live' : 'Connected'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-data">
              {new Date(snapshot.fetchedAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </span>

          {slides.length > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % slides.length)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="Previous slide"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label={paused ? 'Resume rotation' : 'Pause rotation'}
              >
                {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setSlideIndex((i) => (i + 1) % slides.length)}
                className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="Next slide"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={requestFullScreen}
            className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Toggle fullscreen"
          >
            <Maximize2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-white/25"
          >
            <X className="h-4 w-4" />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {/* Main Monitoring Room Stage */}
      <main className="flex-1 overflow-y-auto px-6 py-5">
        {activeSlide?.type === 'countdown' && targetDate && countdownParts ? (
          <div className="mx-auto flex h-full max-w-4xl flex-col items-center justify-center text-center">
            <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              {snapshot.election?.title || '2027 FCT Elections'}
            </h2>
            <p className="mt-2 text-base text-white/75">{formatWatDateTime(targetDate)}</p>
            <div className="mt-8 flex items-center gap-6 sm:gap-10">
              {[
                { label: 'Days', value: String(countdownParts.days) },
                { label: 'Hours', value: padTwo(countdownParts.hours) },
                { label: 'Minutes', value: padTwo(countdownParts.minutes) },
                { label: 'Seconds', value: padTwo(countdownParts.seconds) },
              ].map((u) => (
                <div key={u.label} className="text-center">
                  <div className="font-data text-5xl font-bold tracking-tight text-white sm:text-7xl">
                    {u.value}
                  </div>
                  <div className="mt-1 text-sm font-medium text-white/70">{u.label}</div>
                </div>
              ))}
            </div>
          </div>
        ) : !activeAgg ? (
          <div className="flex h-full items-center justify-center text-xl text-white/70">
            No active election configured.
          </div>
        ) : (
          <div className="mx-auto max-w-7xl space-y-5">
            {/* Contest Title + Reporting Status */}
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {activeAgg.contest.title}
                </h2>
              </div>
              <div className="text-right">
                <div className="font-data text-lg font-semibold text-emerald-300">
                  {activeAgg.reportedCouncilCount}/{activeAgg.applicableCouncilCount} councils reporting
                </div>
                <div className="font-data text-[12px] text-white/65">
                  {activeAgg.lastUpdatedAt
                    ? `Updated ${new Date(activeAgg.lastUpdatedAt).toLocaleString('en-NG')}`
                    : 'Awaiting results'}
                </div>
              </div>
            </div>

            {/* Key Stats Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                <div className="text-[12px] text-white/65">Valid votes</div>
                <div className="font-data mt-1 text-3xl font-bold text-white">
                  {activeAgg.reportedCouncilCount > 0 ? formatVoteNumber(activeAgg.totalValidVotes) : '0'}
                </div>
              </div>
              <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                <div className="text-[12px] text-white/65">
                  {activeAgg.isFinalTurnout ? 'Voter turnout' : 'Turnout (Partial)'}
                </div>
                <div className="font-data mt-1 text-3xl font-bold text-white">
                  {activeAgg.reportedCouncilCount > 0 ? formatPercent(activeAgg.turnoutPercent) : '—'}
                </div>
              </div>
              <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                <div className="text-[12px] text-white/65">Councils reporting</div>
                <div className="font-data mt-1 text-3xl font-bold text-emerald-300">
                  {activeAgg.reportedCouncilCount}/{activeAgg.applicableCouncilCount}
                </div>
              </div>
              <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                <div className="text-[12px] text-white/65">
                  {activeAgg.activeDeclaration ? 'Declared winner' : 'Leading'}
                </div>
                <div className="mt-1 truncate text-2xl font-bold text-white">
                  {activeAgg.reportedCouncilCount === 0 || activeAgg.leadingCandidates.length === 0
                    ? '—'
                    : activeAgg.isTie
                      ? 'Tied'
                      : activeAgg.leadingCandidates[0].partyAbbreviation}
                </div>
              </div>
            </div>

            {/* Main Grid: Candidate Standings + Area Council Progress & Latest Updates */}
            <div className="grid gap-5 xl:grid-cols-12">
              <div className="space-y-2.5 xl:col-span-8">
                {standings.length === 0 ? (
                  <div className="rounded-[10px] border border-white/10 bg-white/5 p-6 text-center text-white/70">
                    Candidate list pending.
                  </div>
                ) : (
                  standings.map((st) => (
                    <div
                      key={st.candidateId}
                      className="rounded-[10px] border border-white/10 bg-white/5 px-4 py-3.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <PartyLogo
                            abbreviation={st.partyAbbreviation}
                            name={st.partyName}
                            logoUrl={st.partyLogoUrl}
                            colorHex={st.partyColor}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-lg font-semibold text-white">
                              <span className="text-emerald-300">{st.partyAbbreviation}</span> · {st.candidateName}
                            </div>
                          </div>
                        </div>
                        <div className="font-data shrink-0 text-right">
                          <div className="text-2xl font-bold text-white">
                            {activeAgg.reportedCouncilCount > 0 ? formatVoteNumber(st.votes) : '—'}
                          </div>
                          <div className="text-sm font-medium text-emerald-300">
                            {activeAgg.reportedCouncilCount > 0 ? formatPercent(st.voteSharePercent) : 'Awaiting'}
                          </div>
                        </div>
                      </div>
                      {activeAgg.reportedCouncilCount > 0 && (
                        <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                              backgroundColor: st.partyColor || '#16845B',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-4 xl:col-span-4">
                {/* Area Council Progress */}
                <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wide text-white/70">
                    Area councils
                  </h3>
                  <div className="mt-2.5 divide-y divide-white/10">
                    {activeAgg.councilSummaries
                      .filter((c) => c.isApplicable)
                      .sort((a, b) => a.areaCouncil.short_name.localeCompare(b.areaCouncil.short_name))
                      .map((cs) => (
                        <div key={cs.areaCouncil.id} className="flex items-center justify-between gap-2 py-2 text-[14px]">
                          <span className="font-medium text-white">{cs.areaCouncil.short_name}</span>
                          {cs.hasAcceptedResult ? (
                            <div className="flex items-center gap-2">
                              <StatusLabel status={cs.reportingStatus} compact />
                              <span className="font-data font-semibold text-white">
                                {cs.leadingCandidates[0]?.partyAbbreviation ?? '—'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[12px] text-white/55">Awaiting</span>
                          )}
                        </div>
                      ))}
                  </div>
                </div>

                {/* Latest Meaningful Updates */}
                {snapshot.activityFeed.length > 0 && (
                  <div className="rounded-[10px] border border-white/10 bg-white/5 p-4">
                    <h3 className="text-[13px] font-semibold uppercase tracking-wide text-white/70">
                      Latest updates
                    </h3>
                    <ul className="mt-2.5 space-y-2.5">
                      {snapshot.activityFeed.slice(0, 4).map((ev) => (
                        <li key={ev.id} className="text-[13px]">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-300">
                            <span>{ev.area_council_name}</span>
                            <time className="font-data text-white/60">
                              {new Date(ev.event_time).toLocaleTimeString('en-NG', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </time>
                          </div>
                          <p className="mt-0.5 text-white/90">{ev.description}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-white/10 px-6 py-2 text-center text-[12px] text-white/60">
        FCT Election Monitoring Dashboard · Provisional results are subject to official declaration by INEC.
      </footer>
    </div>
  );
};
