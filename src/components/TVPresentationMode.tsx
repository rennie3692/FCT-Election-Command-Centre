import React, { useEffect, useMemo, useState } from 'react';
import { Clock, FlaskConical, Maximize2, Pause, Play, SkipBack, SkipForward, Wifi, WifiOff, X } from 'lucide-react';
import { calculateContestAggregate, deriveElectionMode, formatPercent, formatVoteNumber } from '../lib/calculations';
import { formatWatDateTime, getElectionTargetDateWat } from '../lib/fctGeography';
import type { DashboardSnapshot } from '../types/election';
import { PartyLogo, StatusLabel } from './CivicPrimitives';
import { formatCountdownCompact, formatCurrentWatClock, getCountdownParts, padTwo } from './ElectionCountdown';

interface TVPresentationModeProps {
  snapshot: DashboardSnapshot;
  isOnline?: boolean;
  realtimeStatus?: 'connecting' | 'connected' | 'offline' | 'error';
  onClose: () => void;
}

interface TvSlide {
  id: string;
  type: 'countdown' | 'contest_overview' | 'council_focus';
  contestId?: string;
  councilId?: string;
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

  const targetDate = useMemo(() => getElectionTargetDateWat(snapshot.election), [snapshot.election]);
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
        now: nowTick,
      }),
    [snapshot.election, snapshot.contests, snapshot.declarations, nowTick]
  );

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

  const hasFutureCountdown = Boolean(targetDate && countdownParts && !countdownParts.isComplete && electionMode !== 'final');

  const slides: TvSlide[] = useMemo(() => {
    const list: TvSlide[] = [];
    if (hasFutureCountdown) {
      list.push({ id: 'tv-countdown', type: 'countdown' });
    }
    for (const agg of aggregates) {
      list.push({ id: `ov-${agg.contest.id}`, type: 'contest_overview', contestId: agg.contest.id });
      for (const cs of agg.councilSummaries) {
        if (cs.isApplicable && cs.hasAcceptedResult) {
          list.push({
            id: `ac-${agg.contest.id}-${cs.areaCouncil.id}`,
            type: 'council_focus',
            contestId: agg.contest.id,
            councilId: cs.areaCouncil.id,
          });
        }
      }
    }
    return list;
  }, [aggregates, hasFutureCountdown]);

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIndex((idx) => (idx + 1) % slides.length);
    }, intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, intervalSeconds]);

  const safeIdx = slides.length > 0 ? slideIndex % slides.length : 0;
  const activeSlide = slides[safeIdx] ?? null;
  const activeAgg = activeSlide ? aggregates.find((a) => a.contest.id === activeSlide.contestId) ?? null : null;
  const activeCouncil =
    activeSlide?.type === 'council_focus' && activeAgg
      ? activeAgg.councilSummaries.find((c) => c.areaCouncil.id === activeSlide.councilId) ?? null
      : null;

  const requestFullScreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0D1915] text-[#EDF4F0]">
      {/* High-Visibility Practice Mode Banner */}
      {snapshot.environment === 'demo' && (
        <div className="flex items-center justify-center gap-2.5 bg-amber-400 px-6 py-2 text-sm font-bold tracking-wide text-amber-950">
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>PRACTICE MODE — FICTIONAL TRAINING DATA ONLY (NOT LIVE ELECTION RESULTS)</span>
        </div>
      )}

      {/* Top Broadcast Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#233E34] bg-[#064E3B] px-8 py-4">
        <div className="flex items-center gap-4">
          <img src="/icon.svg" alt="FCT-ECC" className="h-11 w-11 rounded-lg" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              FCT Election Command Centre
              {snapshot.environment === 'demo' ? ' — PRACTICE MODE' : ''}
            </h1>
            <p className="text-sm text-[#C7DCD0]">
              2027 Federal Capital Territory election monitoring · Independent platform (not INEC)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasFutureCountdown && countdownParts && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D1915]/60 px-3 py-1.5 text-xs font-semibold text-[#34D399] tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Polls in {formatCountdownCompact(countdownParts)}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-[#EDF4F0]">
            {!isOnline ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span>Offline</span>
              </>
            ) : (
              <>
                <Wifi className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                <span>{realtimeStatus === 'connected' ? 'Live' : 'Connected'}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Synced {new Date(snapshot.fetchedAt).toLocaleTimeString('en-NG')}
            </span>
          </span>
          <span className="text-sm tabular-nums text-[#C7DCD0]">
            Slide {slides.length > 0 ? safeIdx + 1 : 0} / {slides.length} · Auto {intervalSeconds}s
          </span>
          <button
            type="button"
            onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % Math.max(1, slides.length))}
            className="rounded-lg border border-white/20 p-2 hover:bg-white/10"
            aria-label="Previous slide"
          >
            <SkipBack className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="rounded-lg border border-white/20 p-2 hover:bg-white/10"
            aria-label={paused ? 'Resume rotation' : 'Pause rotation'}
          >
            {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => setSlideIndex((i) => (i + 1) % Math.max(1, slides.length))}
            className="rounded-lg border border-white/20 p-2 hover:bg-white/10"
            aria-label="Next slide"
          >
            <SkipForward className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={requestFullScreen}
            className="rounded-lg border border-white/20 p-2 hover:bg-white/10"
            aria-label="Toggle fullscreen"
          >
            <Maximize2 className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-medium text-[#064E3B] hover:bg-[#F5F7F5]"
          >
            <X className="h-4 w-4" />
            Exit TV mode
          </button>
        </div>
      </header>

      {/* Main Broadcast Stage */}
      <main className="flex-1 overflow-y-auto px-8 py-6">
        {activeSlide?.type === 'countdown' && targetDate && countdownParts ? (
          <div className="mx-auto flex h-full max-w-5xl flex-col items-center justify-center py-10 text-center">
            <div className="inline-flex items-center gap-2 text-base font-medium text-[#34D399]">
              <Clock className="h-5 w-5" aria-hidden="true" />
              <span>Countdown to polls · Nigerian time (WAT, UTC+1)</span>
            </div>
            <h2 className="mt-3 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
              {snapshot.election?.title || '2027 FCT General Elections'}
            </h2>
            <div className="mt-10 grid w-full grid-cols-4 gap-4 sm:gap-6">
              {[
                { label: 'Days', value: String(countdownParts.days) },
                { label: 'Hours', value: padTwo(countdownParts.hours) },
                { label: 'Minutes', value: padTwo(countdownParts.minutes) },
                { label: 'Seconds', value: padTwo(countdownParts.seconds) },
              ].map((u) => (
                <div
                  key={u.label}
                  className="rounded-2xl border border-[#233E34] bg-[#13241E] px-4 py-8 sm:py-10"
                >
                  <div className="font-data text-5xl font-bold tracking-tight text-white sm:text-7xl">
                    {u.value}
                  </div>
                  <div className="mt-3 text-sm font-medium text-[#9BB5AA] sm:text-base">{u.label}</div>
                </div>
              ))}
            </div>
            <p className="mt-8 text-lg font-medium text-[#EDF4F0]">{formatWatDateTime(targetDate)}</p>
            <p className="mt-2 text-sm text-[#9BB5AA]">
              Current Nigerian time: <span className="font-data text-white">{formatCurrentWatClock(nowTick)} WAT</span>
            </p>
          </div>
        ) : !activeAgg ? (
          <div className="flex h-full items-center justify-center text-2xl text-[#9BB5AA]">
            Awaiting configured electoral contests...
          </div>
        ) : (
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#233E34] pb-5">
              <div>
                <p className="text-sm font-medium text-[#34D399]">
                  {activeCouncil ? `Area council focus · ${activeCouncil.areaCouncil.name}` : 'Contest overview'}
                </p>
                <h2 className="mt-1 text-4xl font-semibold tracking-tight text-white">
                  {activeCouncil ? `${activeCouncil.areaCouncil.name} — ${activeAgg.contest.title}` : activeAgg.contest.title}
                </h2>
              </div>
              <div className="text-right tabular-nums">
                {activeCouncil ? (
                  <StatusLabel
                    status={activeCouncil.reportingStatus}
                    verificationLabel={activeCouncil.verificationLabel}
                  />
                ) : (
                  <div className="text-lg font-semibold text-[#34D399]">
                    Reporting: {activeAgg.reportedCouncilCount} / {activeAgg.applicableCouncilCount} area councils (
                    {formatPercent(activeAgg.reportingProgressPercent, 1)})
                  </div>
                )}
                <div className="mt-1 text-sm text-[#9BB5AA]">
                  Last updated:{' '}
                  {(activeCouncil?.lastUpdatedAt ?? activeAgg.lastUpdatedAt)
                    ? new Date((activeCouncil?.lastUpdatedAt ?? activeAgg.lastUpdatedAt)!).toLocaleString('en-NG')
                    : 'Awaiting results'}
                </div>
              </div>
            </div>

            {/* Key TV Metrics */}
            <div className="grid gap-5 md:grid-cols-3">
              <div className="rounded-xl border border-[#233E34] bg-[#13241E] p-6">
                <div className="text-sm font-medium text-[#9BB5AA]">Valid votes</div>
                <div className="mt-2 text-5xl font-bold tabular-nums text-white">
                  {formatVoteNumber(activeCouncil ? activeCouncil.validVotes : activeAgg.totalValidVotes)}
                </div>
              </div>
              <div className="rounded-xl border border-[#233E34] bg-[#13241E] p-6">
                <div className="text-sm font-medium text-[#9BB5AA]">Current reported vote margin</div>
                <div className="mt-2 text-5xl font-bold tabular-nums text-[#34D399]">
                  {formatVoteNumber(activeCouncil ? activeCouncil.voteMargin : activeAgg.voteMargin)}
                </div>
              </div>
              <div className="rounded-xl border border-[#233E34] bg-[#13241E] p-6">
                <div className="text-sm font-medium text-[#9BB5AA]">
                  {(activeCouncil ? activeCouncil.isPartialTurnout : !activeAgg.isFinalTurnout)
                    ? 'Partial voter turnout'
                    : 'Final voter turnout'}
                </div>
                <div className="mt-2 text-5xl font-bold tabular-nums text-white">
                  {formatPercent(activeCouncil ? activeCouncil.turnoutPercent : activeAgg.turnoutPercent)}
                </div>
              </div>
            </div>

            {/* Large Party Result Bars */}
            <div className="space-y-4">
              {(activeCouncil ? activeCouncil.standings : activeAgg.standings).map((st) => (
                <div
                  key={st.candidateId}
                  className="rounded-xl border border-[#233E34] bg-[#13241E] p-5"
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <PartyLogo
                        abbreviation={st.partyAbbreviation}
                        name={st.partyName}
                        logoUrl={st.partyLogoUrl}
                        colorHex={st.partyColor}
                        size="lg"
                      />
                      <div>
                        <div className="text-2xl font-semibold text-white">
                          {st.partyAbbreviation} — {st.candidateName}
                        </div>
                        <div className="text-sm text-[#9BB5AA]">{st.partyName}</div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-3xl font-bold text-white">{formatVoteNumber(st.votes)}</div>
                      <div className="text-lg font-medium text-[#34D399]">
                        {formatPercent(st.voteSharePercent)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 h-4 w-full overflow-hidden rounded-full bg-[#1C332B]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                        backgroundColor: st.partyColor || '#008753',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
