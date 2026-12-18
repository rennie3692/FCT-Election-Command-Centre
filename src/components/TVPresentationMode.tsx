import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  FlaskConical,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  calculateContestAggregate,
  deriveElectionMode,
  formatPercent,
  formatVoteNumber,
  type CandidateStanding,
  type ContestAggregate,
} from '../lib/calculations';
import { formatWatDateTime, getElectionTargetDateWat } from '../lib/fctGeography';
import type {
  AreaCouncil,
  Candidate,
  Constituency,
  ContestCategory,
  DashboardSnapshot,
  ElectoralContest,
} from '../types/election';
import { PartyLogo } from './CivicPrimitives';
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
  label: string;
}

const POSITION_LABEL_BY_CATEGORY: Record<ContestCategory, string> = {
  presidential: 'President',
  senatorial: 'Senate',
  house_of_reps: 'House of Representatives',
  area_council_chairmanship: 'Area Council Chairman',
  area_council_councillorship: 'Councillor',
};

const TV_COUNCIL_STATUS_STYLES: Record<string, { label: string; cls: string }> = {
  not_started: { label: 'Not started', cls: 'text-white/65' },
  partial: { label: 'Partial', cls: 'text-[#38A9DB]' },
  complete: { label: 'Complete', cls: 'text-emerald-300' },
  disputed: { label: 'Disputed', cls: 'text-[#F87171]' },
  officially_declared: { label: 'Official', cls: 'text-emerald-300' },
  not_applicable: { label: 'N/A', cls: 'text-white/50' },
};

function formatOrdinal(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

function extractSafeCandidatePhotoUrl(candidate: Candidate | undefined): string | null {
  if (!candidate) return null;
  const record = candidate as unknown as Record<string, unknown>;
  const raw =
    record.photo_url ??
    record.photograph_url ??
    record.image_url ??
    record.avatar_url ??
    null;

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  return null;
}

function getInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0 && !p.endsWith('.'));
  if (parts.length === 0) return 'APC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function resolvePositionAndConstituency(params: {
  contest: ElectoralContest;
  constituencies: Constituency[];
  areaCouncils: AreaCouncil[];
  applicableCouncilIds: string[];
}): { positionLabel: string; constituencyLabel: string } {
  const { contest, constituencies, areaCouncils, applicableCouncilIds } = params;
  const positionLabel = POSITION_LABEL_BY_CATEGORY[contest.category] ?? contest.title;

  const constituency = constituencies.find((c) => c.id === contest.constituency_id) ?? null;
  const councilById = new Map(areaCouncils.map((ac) => [ac.id, ac]));

  const wardName = contest.ward_name?.trim() || constituency?.ward_name?.trim() || null;

  let baseConstituency = constituency?.name?.trim() || '';

  if (!baseConstituency && constituency?.area_council_id) {
    baseConstituency = councilById.get(constituency.area_council_id)?.name ?? '';
  }

  if (!baseConstituency && applicableCouncilIds.length > 0) {
    const names = applicableCouncilIds
      .map((id) => councilById.get(id)?.short_name)
      .filter((n): n is string => Boolean(n));
    if (names.length === areaCouncils.filter((ac) => ac.is_active).length && names.length >= 6) {
      baseConstituency = 'Federal Capital Territory (FCT)';
    } else if (names.length > 0) {
      baseConstituency = names.join(' / ');
    }
  }

  if (!baseConstituency) {
    baseConstituency = contest.title;
  }

  const constituencyLabel =
    wardName && !baseConstituency.toLowerCase().includes(wardName.toLowerCase())
      ? `${baseConstituency} · ${wardName}`
      : baseConstituency;

  return { positionLabel, constituencyLabel };
}

interface ApcMonitoringData {
  positionLabel: string;
  constituencyLabel: string;
  standing: CandidateStanding | null;
  photoUrl: string | null;
  hasResults: boolean;
  totalCandidates: number;
  actualRank: number | null;
  isTiedRank: boolean;
  leadingCompetitor: CandidateStanding | null;
  voteDifference: number | null;
  apcLogoUrl: string;
  apcPartyName: string;
  unresolvedRemarks: string | null;
}

function buildApcMonitoringData(params: {
  aggregate: ContestAggregate;
  rankedStandings: CandidateStanding[];
  snapshot: DashboardSnapshot;
}): ApcMonitoringData {
  const { aggregate, rankedStandings, snapshot } = params;
  const hasResults = aggregate.reportedCouncilCount > 0;

  const { positionLabel, constituencyLabel } = resolvePositionAndConstituency({
    contest: aggregate.contest,
    constituencies: snapshot.constituencies,
    areaCouncils: snapshot.areaCouncils,
    applicableCouncilIds: aggregate.applicableCouncilIds,
  });

  const apcParty = snapshot.parties.find(
    (p) => p.abbreviation.trim().toUpperCase() === 'APC'
  );
  const apcLogoUrl = apcParty?.logo_url || '/party-logos/apc.jpg';
  const apcPartyName = apcParty?.name || 'All Progressives Congress';

  const apcStanding =
    rankedStandings.find((s) => s.partyAbbreviation.trim().toUpperCase() === 'APC') ?? null;

  const unresolvedApc = !apcStanding
    ? aggregate.unresolvedCandidates.find(
        (uc) => uc.partyAbbreviation.trim().toUpperCase() === 'APC'
      ) ?? null
    : null;

  if (!apcStanding) {
    return {
      positionLabel,
      constituencyLabel,
      standing: null,
      photoUrl: null,
      hasResults,
      totalCandidates: rankedStandings.length,
      actualRank: null,
      isTiedRank: false,
      leadingCompetitor: null,
      voteDifference: null,
      apcLogoUrl,
      apcPartyName,
      unresolvedRemarks: unresolvedApc?.officialRemarks ?? null,
    };
  }

  const rawCandidate = snapshot.candidates.find((c) => c.id === apcStanding.candidateId);
  const photoUrl = extractSafeCandidatePhotoUrl(rawCandidate);

  // Standard competition ranking strictly by recorded votes
  let actualRank: number | null = null;
  let isTiedRank = false;
  if (hasResults) {
    const strictlyHigherCount = rankedStandings.filter((s) => s.votes > apcStanding.votes).length;
    const sameVotesCount = rankedStandings.filter((s) => s.votes === apcStanding.votes).length;
    actualRank = strictlyHigherCount + 1;
    isTiedRank = sameVotesCount > 1;
  }

  // Numerical vote difference relative to the leading competing candidate
  const competitors = rankedStandings
    .filter((s) => s.candidateId !== apcStanding.candidateId)
    .sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);

  const leadingCompetitor = competitors[0] ?? null;
  const voteDifference =
    hasResults && leadingCompetitor ? apcStanding.votes - leadingCompetitor.votes : null;

  return {
    positionLabel,
    constituencyLabel,
    standing: apcStanding,
    photoUrl,
    hasResults,
    totalCandidates: rankedStandings.length,
    actualRank,
    isTiedRank,
    leadingCompetitor,
    voteDifference,
    apcLogoUrl: apcStanding.partyLogoUrl || apcLogoUrl,
    apcPartyName: apcStanding.partyName || apcPartyName,
    unresolvedRemarks: null,
  };
}

/**
 * Uncropped responsive portrait frame: uses object-contain so portraits of any aspect
 * ratio are never clipped on mobile, tablet, or television screens.
 */
const ApcCandidatePortrait: React.FC<{
  photoUrl: string | null;
  fullName: string | null;
}> = ({ photoUrl, fullName }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  if (photoUrl && !imgError) {
    return (
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/25 bg-white/95 p-0.5 sm:h-20 sm:w-20 lg:h-24 lg:w-24">
        <img
          src={photoUrl}
          alt={fullName ? `${fullName} portrait` : 'APC candidate portrait'}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="max-h-full max-w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-[#14532D]/75 text-white/90 sm:h-20 sm:w-20 lg:h-24 lg:w-24"
      aria-hidden="true"
    >
      {fullName ? (
        <span className="text-lg font-bold tracking-tight sm:text-xl lg:text-2xl">
          {getInitials(fullName)}
        </span>
      ) : (
        <User className="h-7 w-7 text-white/60 sm:h-9 sm:w-9" />
      )}
    </div>
  );
};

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
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
  });

  const supportsFullscreen = useMemo(() => {
    if (typeof document === 'undefined') return false;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    return Boolean(el.requestFullscreen || el.webkitRequestFullscreen);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const enabledContests = useMemo(
    () =>
      snapshot.contests
        .filter((c) => c.is_enabled)
        .sort((a, b) => a.display_order - b.display_order),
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

  const leadContest = useMemo(() => {
    return (
      enabledContests.find((c) => c.category === 'presidential') ??
      enabledContests[0] ??
      null
    );
  }, [enabledContests]);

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

  // Mobile-friendly timer: 1s tick during active countdown, 30s tick once live/final to conserve battery & CPU
  useEffect(() => {
    const stepMs = showCountdownSlide ? 1000 : 30000;
    const id = window.setInterval(() => setNowTick(new Date()), stepMs);
    return () => window.clearInterval(id);
  }, [showCountdownSlide]);

  // Order all configured contest slides first (Presidential default first), followed by countdown slide when pre-election
  const slides: TvSlide[] = useMemo(() => {
    const orderedAggs = [...aggregates].sort((a, b) => {
      const aPres = a.contest.category === 'presidential' ? 0 : 1;
      const bPres = b.contest.category === 'presidential' ? 0 : 1;
      if (aPres !== bPres) return aPres - bPres;
      return a.contest.display_order - b.contest.display_order;
    });

    const list: TvSlide[] = orderedAggs.map((agg) => ({
      id: `ov-${agg.contest.id}`,
      type: 'contest_overview',
      contestId: agg.contest.id,
      label: agg.contest.ward_name
        ? `${agg.contest.title} — ${agg.contest.ward_name}`
        : agg.contest.title,
    }));

    if (showCountdownSlide) {
      list.push({
        id: 'tv-countdown',
        type: 'countdown',
        label: 'Election Countdown',
      });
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

  // Strictly rank candidates by recorded votes once results are submitted; neutral ballot order pre-election
  const standings = useMemo(() => {
    if (!activeAgg) return [];
    const list = [...activeAgg.standings];
    if (activeAgg.reportedCouncilCount > 0) {
      return list.sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder);
    }
    return list.sort((a, b) => a.ballotOrder - b.ballotOrder);
  }, [activeAgg]);

  // Dynamic APC Candidate Monitoring Data for the active contest
  const apcMonitoring = useMemo(() => {
    if (!activeAgg) return null;
    return buildApcMonitoringData({
      aggregate: activeAgg,
      rankedStandings: standings,
      snapshot,
    });
  }, [activeAgg, standings, snapshot]);

  const leadAgg = useMemo(() => {
    return (
      aggregates.find((a) => a.contest.category === 'presidential') ??
      aggregates[0] ??
      null
    );
  }, [aggregates]);

  const leadApcMonitoring = useMemo(() => {
    if (!leadAgg) return null;
    const ranked =
      leadAgg.reportedCouncilCount > 0
        ? [...leadAgg.standings].sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder)
        : [...leadAgg.standings].sort((a, b) => a.ballotOrder - b.ballotOrder);
    return buildApcMonitoringData({
      aggregate: leadAgg,
      rankedStandings: ranked,
      snapshot,
    });
  }, [leadAgg, snapshot]);

  const requestFullScreen = () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const isCurrentlyFs = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    if (!isCurrentlyFs) {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (el.requestFullscreen) {
        void el.requestFullscreen().catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        void el.webkitRequestFullscreen();
      }
    } else if (document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {});
    } else if (doc.webkitExitFullscreen) {
      void doc.webkitExitFullscreen();
    }
  };

  const statusLabel =
    electionMode === 'final'
      ? 'Officially declared'
      : electionMode === 'live'
        ? 'Live reporting'
        : 'Pre-election';

  const fetchedWat = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-NG', {
        timeZone: 'Africa/Lagos',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(snapshot.fetchedAt));
    } catch {
      return new Date(snapshot.fetchedAt).toLocaleTimeString('en-NG', {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }, [snapshot.fetchedAt]);

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0B1E17] text-white">
      {/* Practice Mode Banner */}
      {snapshot.environment === 'demo' && (
        <div className="flex shrink-0 items-center justify-center gap-2 bg-[#B45309] px-3 py-1.5 text-center text-[12px] font-semibold text-white sm:text-[13px]">
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>PRACTICE MODE — Fictional training data</span>
        </div>
      )}

      {/* Responsive Broadcast Header Bar (320px portrait, mobile landscape, tablet, and TV) */}
      <header className="shrink-0 border-b border-white/10 bg-[#14532D] py-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] [@media(max-height:500px)]:py-1.5! sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] lg:pl-[max(1.5rem,env(safe-area-inset-left))] lg:pr-[max(1.5rem,env(safe-area-inset-right))]">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-3">
          {/* Row 1 on portrait mobile / Left brand block on landscape (md+) & TV */}
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/party-logos/apc.jpg"
                alt="APC official logo"
                loading="eager"
                decoding="async"
                className="h-8 w-8 shrink-0 rounded-lg border border-white/20 bg-white object-contain p-0.5 sm:h-9 sm:w-9"
              />
              <div className="min-w-0 leading-tight">
                <h1 className="truncate text-[14px] font-semibold tracking-tight text-white sm:text-[15px] lg:text-[17px]">
                  FCT Election Command Centre
                </h1>
                <div className="flex items-center gap-1.5 truncate text-[11px] text-white/80">
                  <span className="truncate">APC Support Group Initiative</span>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <span className="hidden shrink-0 sm:inline">{statusLabel}</span>
                </div>
              </div>
            </div>

            {/* Mobile-portrait right controls (Fullscreen + Exit) so Row 1 stays clean on 320px */}
            <div className="flex shrink-0 items-center gap-1.5 md:hidden">
              {supportsFullscreen && (
                <button
                  type="button"
                  onClick={requestFullScreen}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-black/15 text-white/90 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-white/15 px-3 text-[13px] font-medium text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                aria-label="Exit TV mode"
              >
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Exit</span>
              </button>
            </div>
          </div>

          {/* Row 2 on portrait mobile / Right Controls on md+ (landscape phones, tablets, TVs) */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            {/* Touch-friendly Contest / Constituency Selector (w-0 flex-1 prevents 320px overflow from long option labels) */}
            {slides.length > 0 && (
              <select
                aria-label="Select electoral contest for TV monitor"
                value={activeSlide?.id ?? ''}
                onChange={(e) => {
                  const nextIdx = slides.findIndex((s) => s.id === e.target.value);
                  if (nextIdx >= 0) setSlideIndex(nextIdx);
                }}
                className="min-h-[44px] w-0 min-w-[136px] max-w-full flex-1 truncate rounded-lg border border-white/20 bg-black/25 px-2.5 text-[13px] font-medium text-white focus:border-[#38A9DB] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB] md:w-[210px] md:flex-none lg:w-[270px] xl:w-[300px]"
              >
                {slides.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#0B1E17] text-white">
                    {s.label}
                  </option>
                ))}
              </select>
            )}

            {/* Touch-friendly Rotation Controls (44px targets) */}
            {slides.length > 1 && (
              <div className="flex shrink-0 items-center rounded-lg border border-white/15 bg-black/20">
                <button
                  type="button"
                  onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % slides.length)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-lg text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                  aria-label="Previous contest"
                >
                  <SkipBack className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                  aria-label={paused ? 'Resume rotation' : 'Pause rotation'}
                >
                  {paused ? (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Pause className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSlideIndex((i) => (i + 1) % slides.length)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-lg text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                  aria-label="Next contest"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="font-data hidden pr-2.5 text-[11px] text-white/75 lg:inline">
                  {safeIdx + 1}/{slides.length}
                </span>
              </div>
            )}

            {showCountdownSlide && countdownParts && activeSlide?.type !== 'countdown' && (
              <span className="font-data hidden min-h-[44px] items-center gap-1.5 rounded-lg bg-black/25 px-3 text-[12px] font-medium text-white xl:inline-flex">
                <Clock className="h-3.5 w-3.5 text-[#38A9DB]" aria-hidden="true" />
                <span>{formatCountdownCompact(countdownParts)}</span>
              </span>
            )}

            <span className="hidden min-h-[44px] items-center gap-1.5 rounded-lg bg-black/20 px-2.5 text-[12px] text-white/90 2xl:inline-flex">
              {!isOnline ? (
                <WifiOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              ) : (
                <Wifi className="h-3.5 w-3.5 text-[#38A9DB]" aria-hidden="true" />
              )}
              <span>
                {!isOnline ? 'Offline' : realtimeStatus === 'connected' ? 'Live sync' : 'Connected'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-data">{fetchedWat} WAT</span>
            </span>

            {/* Landscape phone (md+), Tablet & Desktop Fullscreen + Exit */}
            <div className="hidden shrink-0 items-center gap-1.5 md:flex">
              {supportsFullscreen && (
                <button
                  type="button"
                  onClick={requestFullScreen}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 bg-black/15 text-white/85 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB]"
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-white/15 px-3 text-[13px] font-medium text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38A9DB] lg:px-3.5"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>Exit</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Broadcast Stage — Vertically scrollable on mobile/landscape, fullscreen layout on TV */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain py-3.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] [@media(max-height:500px)]:py-2.5! sm:py-4 sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] lg:py-5 lg:pl-[max(1.5rem,env(safe-area-inset-left))] lg:pr-[max(1.5rem,env(safe-area-inset-right))]">
        {activeSlide?.type === 'countdown' && targetDate && countdownParts ? (
          <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col py-2 [@media(max-height:500px)]:py-1!">
            <div className="my-auto flex flex-col items-center gap-5 text-center [@media(max-height:500px)]:gap-3! sm:gap-7">
              <div className="w-full">
                <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38A9DB] sm:text-xs">
                  Election Countdown · Pre-Election
                </div>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-white [@media(max-height:500px)]:text-xl! sm:text-3xl lg:text-4xl">
                  {snapshot.election?.title || '2027 FCT General Elections'}
                </h2>
                <p className="mt-1 text-xs text-white/75 sm:text-base">
                  {formatWatDateTime(targetDate)}
                </p>
                <div className="mx-auto mt-4 grid max-w-3xl grid-cols-4 gap-2 [@media(max-height:500px)]:mt-2.5! sm:mt-6 sm:gap-5">
                  {[
                    { label: 'Days', value: String(countdownParts.days) },
                    { label: 'Hours', value: padTwo(countdownParts.hours) },
                    { label: 'Mins', value: padTwo(countdownParts.minutes) },
                    { label: 'Secs', value: padTwo(countdownParts.seconds) },
                  ].map((u) => (
                    <div
                      key={u.label}
                      className="rounded-xl border border-white/15 bg-[#14532D]/50 px-1.5 py-2.5 text-center [@media(max-height:500px)]:py-2! sm:px-4 sm:py-4"
                    >
                      <div className="font-data text-2xl font-bold tracking-tight text-white [@media(max-height:500px)]:text-2xl! sm:text-5xl lg:text-6xl">
                        {u.value}
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium text-white/75 sm:mt-1 sm:text-sm">
                        {u.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Lead Contest APC Candidate Preview on Countdown Slide */}
              {leadApcMonitoring && (
                <div className="w-full max-w-4xl overflow-hidden rounded-xl border border-white/15 bg-white/[0.06] text-left">
                  <div className="grid h-[3px] w-full grid-cols-3" aria-hidden="true">
                    <div className="bg-[#14532D]" />
                    <div className="bg-[#38A9DB]" />
                    <div className="bg-[#D62828]" />
                  </div>
                  <div className="flex flex-col gap-3.5 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                      <ApcCandidatePortrait
                        photoUrl={leadApcMonitoring.photoUrl}
                        fullName={leadApcMonitoring.standing?.candidateName ?? null}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <PartyLogo
                            abbreviation="APC"
                            name={leadApcMonitoring.apcPartyName}
                            logoUrl={leadApcMonitoring.apcLogoUrl}
                            colorHex="#14532D"
                            size="sm"
                          />
                          <span className="font-semibold text-[#38A9DB]">
                            {leadApcMonitoring.positionLabel}
                          </span>
                          <span className="text-white/40" aria-hidden="true">·</span>
                          <span className="break-words text-white/80">
                            {leadApcMonitoring.constituencyLabel}
                          </span>
                        </div>
                        <div className="mt-1 break-words text-lg font-bold leading-snug text-white sm:text-2xl">
                          {leadApcMonitoring.standing
                            ? leadApcMonitoring.standing.candidateName
                            : 'Candidate information pending'}
                        </div>
                        {leadApcMonitoring.standing?.runningMateName && (
                          <div className="mt-0.5 break-words text-xs text-white/70">
                            Running mate: {leadApcMonitoring.standing.runningMateName}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 border-t border-white/10 pt-2.5 text-left sm:border-t-0 sm:pt-0 sm:text-right">
                      <div className="text-[11px] font-medium text-white/65">Results status</div>
                      <div className="mt-0.5 text-sm font-semibold text-white sm:text-base">
                        Awaiting results
                      </div>
                      {leadAgg && leadAgg.totalRegisteredVotersAllApplicable > 0 && (
                        <div className="font-data mt-0.5 text-xs text-white/65">
                          {formatVoteNumber(leadAgg.totalRegisteredVotersAllApplicable)} registered voters
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : !activeAgg ? (
          <div className="flex h-full items-center justify-center text-center text-lg text-white/70 sm:text-xl">
            No active election configured.
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[1720px] space-y-4 lg:space-y-5">
            {/* 1. Contest Header + Clear Provisional vs Official Declaration Distinction */}
            <div className="flex flex-col gap-2 border-b border-white/10 pb-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center rounded px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider sm:text-[11px] ${
                      activeAgg.activeDeclaration
                        ? 'border border-emerald-400/40 bg-[#14532D] text-white'
                        : activeAgg.reportedCouncilCount > 0
                          ? 'border border-[#38A9DB]/40 bg-[#38A9DB]/20 text-[#38A9DB]'
                          : 'border border-white/15 bg-white/10 text-white/85'
                    }`}
                  >
                    {activeAgg.activeDeclaration
                      ? 'Officially declared'
                      : activeAgg.reportedCouncilCount > 0
                        ? 'Provisional results'
                        : 'Awaiting results'}
                  </span>
                  {apcMonitoring && (
                    <span className="text-xs font-medium text-white/75">
                      {apcMonitoring.positionLabel} · {apcMonitoring.constituencyLabel}
                    </span>
                  )}
                </div>
                <h2 className="mt-1 break-words text-lg font-semibold leading-snug tracking-tight text-white sm:text-2xl lg:text-3xl">
                  {activeAgg.contest.title}
                  {activeAgg.contest.ward_name ? ` — ${activeAgg.contest.ward_name}` : ''}
                </h2>
                <p className="mt-0.5 text-[11.5px] text-white/65 sm:text-xs">
                  {activeAgg.activeDeclaration
                    ? 'Officially declared final results.'
                    : activeAgg.reportedCouncilCount > 0
                      ? 'Provisional figures subject to official declaration by INEC.'
                      : 'Awaiting first Area Council results submission.'}
                </p>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 sm:block sm:shrink-0 sm:text-right">
                <div className="font-data text-sm font-semibold text-[#38A9DB] sm:text-lg">
                  {activeAgg.reportedCouncilCount}/{activeAgg.applicableCouncilCount} Area Councils reporting
                </div>
                <div className="font-data text-[11px] text-white/65 sm:text-[12px]">
                  {activeAgg.lastUpdatedAt
                    ? `Updated ${new Date(activeAgg.lastUpdatedAt).toLocaleString('en-NG', {
                        timeZone: 'Africa/Lagos',
                      })} WAT`
                    : `Live sync · ${fetchedWat} WAT`}
                </div>
              </div>
            </div>

            {/* 2. DYNAMIC APC CANDIDATE MONITORING PANEL */}
            {apcMonitoring && (
              <section
                aria-label="APC Candidate Monitoring Panel"
                className="overflow-hidden rounded-xl border border-white/15 bg-white/[0.06] shadow-lg"
              >
                {/* Solid APC Tri-Colour Top Broadcast Accent */}
                <div className="grid h-[4px] w-full grid-cols-3" aria-hidden="true">
                  <div className="bg-[#14532D]" />
                  <div className="bg-[#38A9DB]" />
                  <div className="bg-[#D62828]" />
                </div>

                <div className="p-3.5 sm:p-4 lg:p-5">
                  <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    {/* Candidate Photo + Name + APC Logo + Position & Constituency */}
                    <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-4">
                      <ApcCandidatePortrait
                        photoUrl={apcMonitoring.photoUrl}
                        fullName={apcMonitoring.standing?.candidateName ?? null}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <PartyLogo
                            abbreviation="APC"
                            name={apcMonitoring.apcPartyName}
                            logoUrl={apcMonitoring.apcLogoUrl}
                            colorHex="#14532D"
                            size="sm"
                          />
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#38A9DB] sm:text-xs">
                            APC Candidate
                          </span>
                          <span className="text-white/35" aria-hidden="true">·</span>
                          <span className="text-[11px] font-medium text-white/85 sm:text-xs">
                            {apcMonitoring.positionLabel}
                          </span>
                        </div>

                        <h3 className="mt-1 break-words text-lg font-bold leading-snug tracking-tight text-white sm:text-2xl lg:text-3xl">
                          {apcMonitoring.standing
                            ? apcMonitoring.standing.candidateName
                            : 'Candidate information pending'}
                        </h3>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/75 sm:text-sm">
                          <span className="break-words">{apcMonitoring.constituencyLabel}</span>
                          {apcMonitoring.standing?.runningMateName && (
                            <>
                              <span className="text-white/35" aria-hidden="true">·</span>
                              <span className="break-words">
                                Running mate: {apcMonitoring.standing.runningMateName}
                              </span>
                            </>
                          )}
                        </div>

                        {apcMonitoring.unresolvedRemarks && (
                          <div className="mt-1 text-xs text-amber-300">
                            {apcMonitoring.unresolvedRemarks}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 4 Responsive Broadcast KPI Readouts (2x2 on mobile portrait, 4-col on landscape/tablet/TV) */}
                    <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-3 sm:grid-cols-4 sm:gap-3 xl:min-w-[560px] xl:border-t-0 xl:pt-0">
                      {/* Total Recorded Votes */}
                      <div className="min-w-0 rounded-lg border border-white/10 bg-black/20 px-3 py-2 sm:px-3.5 sm:py-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wide text-white/65 sm:text-[11px]">
                          Recorded votes
                        </div>
                        <div className="font-data mt-0.5 break-words text-lg font-bold leading-tight text-white sm:text-2xl lg:text-3xl">
                          {apcMonitoring.standing && apcMonitoring.hasResults
                            ? formatVoteNumber(apcMonitoring.standing.votes)
                            : '—'}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-white/65 sm:text-[11px]">
                          {!apcMonitoring.standing
                            ? 'Candidate pending'
                            : apcMonitoring.hasResults
                              ? activeAgg.activeDeclaration
                                ? 'Official total'
                                : 'Provisional total'
                              : 'Awaiting results'}
                        </div>
                      </div>

                      {/* Percentage of Valid Votes */}
                      <div className="min-w-0 rounded-lg border border-white/10 bg-black/20 px-3 py-2 sm:px-3.5 sm:py-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wide text-white/65 sm:text-[11px]">
                          Valid vote share
                        </div>
                        <div className="font-data mt-0.5 break-words text-lg font-bold leading-tight text-[#38A9DB] sm:text-2xl lg:text-3xl">
                          {apcMonitoring.standing && apcMonitoring.hasResults
                            ? formatPercent(apcMonitoring.standing.voteSharePercent)
                            : '—'}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-white/65 sm:text-[11px]">
                          {apcMonitoring.standing && apcMonitoring.hasResults
                            ? 'Of valid votes'
                            : 'Awaiting results'}
                        </div>
                      </div>

                      {/* Actual Standing Position */}
                      <div className="min-w-0 rounded-lg border border-white/10 bg-black/20 px-3 py-2 sm:px-3.5 sm:py-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wide text-white/65 sm:text-[11px]">
                          Standing
                        </div>
                        <div className="font-data mt-0.5 break-words text-lg font-bold leading-tight text-white sm:text-2xl lg:text-3xl">
                          {apcMonitoring.actualRank !== null
                            ? `${apcMonitoring.isTiedRank ? 'T-' : ''}${formatOrdinal(apcMonitoring.actualRank)}`
                            : '—'}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-white/65 sm:text-[11px]">
                          {apcMonitoring.actualRank !== null
                            ? `Of ${apcMonitoring.totalCandidates} ${apcMonitoring.totalCandidates === 1 ? 'candidate' : 'candidates'}`
                            : 'Awaiting results'}
                        </div>
                      </div>

                      {/* Numerical Vote Difference vs Leading Competitor */}
                      <div className="min-w-0 rounded-lg border border-white/10 bg-black/20 px-3 py-2 sm:px-3.5 sm:py-2.5">
                        <div className="text-[10px] font-medium uppercase tracking-wide text-white/65 sm:text-[11px]">
                          Margin vs rival
                        </div>
                        <div
                          className={`font-data mt-0.5 break-words text-lg font-bold leading-tight sm:text-2xl lg:text-3xl ${
                            apcMonitoring.voteDifference === null
                              ? 'text-white'
                              : apcMonitoring.voteDifference > 0
                                ? 'text-emerald-400'
                                : apcMonitoring.voteDifference < 0
                                  ? 'text-[#F87171]'
                                  : 'text-white'
                          }`}
                        >
                          {apcMonitoring.voteDifference === null
                            ? '—'
                            : apcMonitoring.voteDifference > 0
                              ? `+${formatVoteNumber(apcMonitoring.voteDifference)}`
                              : apcMonitoring.voteDifference < 0
                                ? `-${formatVoteNumber(Math.abs(apcMonitoring.voteDifference))}`
                                : '0'}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-white/65 sm:text-[11px]">
                          {apcMonitoring.voteDifference === null || !apcMonitoring.leadingCompetitor
                            ? 'Awaiting results'
                            : apcMonitoring.voteDifference > 0
                              ? `Ahead of ${apcMonitoring.leadingCompetitor.partyAbbreviation}`
                              : apcMonitoring.voteDifference < 0
                                ? `Behind ${apcMonitoring.leadingCompetitor.partyAbbreviation}`
                                : `Tied with ${apcMonitoring.leadingCompetitor.partyAbbreviation}`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Proportional Vote Share Bar */}
                  <div className="mt-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/70">
                      <span>
                        {apcMonitoring.standing
                          ? apcMonitoring.hasResults
                            ? `APC share of valid votes (${formatVoteNumber(activeAgg.totalValidVotes)} total)`
                            : 'Awaiting results — updates automatically as Area Councils report'
                          : 'Candidate information pending for this electoral contest'}
                      </span>
                      <span className="font-data font-semibold text-white/90">
                        {apcMonitoring.standing && apcMonitoring.hasResults
                          ? formatPercent(apcMonitoring.standing.voteSharePercent)
                          : '0.00%'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#38A9DB] transition-all duration-300"
                        style={{
                          width: `${
                            apcMonitoring.standing && apcMonitoring.hasResults
                              ? Math.min(100, Math.max(0, apcMonitoring.standing.voteSharePercent ?? 0))
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 3. Compact Contest Key Statistics Strip (2+1 on 320px portrait, 3-col on sm+ and landscape) */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
              <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 sm:px-4 sm:py-3">
                <div className="text-[11px] text-white/65 sm:text-[12px]">Total valid votes</div>
                <div className="font-data mt-0.5 text-xl font-bold text-white sm:text-2xl lg:text-3xl">
                  {activeAgg.reportedCouncilCount > 0 ? formatVoteNumber(activeAgg.totalValidVotes) : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 sm:px-4 sm:py-3">
                <div className="text-[11px] text-white/65 sm:text-[12px]">
                  {activeAgg.isFinalTurnout ? 'Voter turnout' : 'Turnout (Partial)'}
                </div>
                <div className="font-data mt-0.5 text-xl font-bold text-white sm:text-2xl lg:text-3xl">
                  {activeAgg.reportedCouncilCount > 0 ? formatPercent(activeAgg.turnoutPercent) : '—'}
                </div>
              </div>
              <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 sm:col-span-1 sm:px-4 sm:py-3">
                <div className="text-[11px] text-white/65 sm:text-[12px]">Area Councils reporting</div>
                <div className="font-data mt-0.5 text-xl font-bold text-[#38A9DB] sm:text-2xl lg:text-3xl">
                  {activeAgg.reportedCouncilCount}/{activeAgg.applicableCouncilCount}
                </div>
              </div>
            </div>

            {/* 4. Complete Election Standings + Area Council Progress & Live Activity */}
            <div className="grid gap-4 lg:grid-cols-12 lg:gap-5">
              <div className="space-y-2.5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold tracking-tight text-white">
                    Complete election standings
                  </h3>
                  <span className="text-[11.5px] text-white/65 sm:text-[12px]">
                    {activeAgg.reportedCouncilCount > 0
                      ? 'Ranked strictly by recorded votes'
                      : 'Official ballot order · Awaiting results'}
                  </span>
                </div>

                {standings.length === 0 ? (
                  <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-center text-sm text-white/70">
                    Candidate information pending.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {standings.map((st, idx) => {
                      const isApc = st.partyAbbreviation.trim().toUpperCase() === 'APC';
                      return (
                        <div
                          key={st.candidateId}
                          className={`rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3 ${
                            isApc
                              ? 'border-[#38A9DB]/50 bg-[#14532D]/40'
                              : 'border-white/10 bg-white/5'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2.5 sm:items-center sm:gap-3">
                            <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
                              {activeAgg.reportedCouncilCount > 0 && (
                                <span className="font-data w-5 shrink-0 pt-0.5 text-xs font-bold text-white/70 sm:w-6 sm:pt-0 sm:text-sm">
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
                              <div className="min-w-0 flex-1">
                                <div className="break-words text-[14px] font-semibold leading-snug text-white sm:text-base lg:text-lg">
                                  {st.candidateName}
                                </div>
                                {st.runningMateName && (
                                  <div className="break-words text-[11px] text-white/65 sm:text-xs">
                                    Running mate: {st.runningMateName}
                                  </div>
                                )}
                                <div className="truncate text-[11px] text-white/75 sm:text-xs">
                                  <span
                                    className={`font-semibold ${
                                      isApc ? 'text-[#38A9DB]' : 'text-emerald-300'
                                    }`}
                                  >
                                    {st.partyAbbreviation}
                                  </span>{' '}
                                  · {st.partyName}
                                </div>
                              </div>
                            </div>
                            <div className="font-data shrink-0 text-right">
                              <div className="text-base font-bold text-white sm:text-xl lg:text-2xl">
                                {activeAgg.reportedCouncilCount > 0
                                  ? formatVoteNumber(st.votes)
                                  : '—'}
                              </div>
                              <div className="text-[11px] font-medium text-[#38A9DB] sm:text-sm">
                                {activeAgg.reportedCouncilCount > 0
                                  ? formatPercent(st.voteSharePercent)
                                  : `Ballot #${st.ballotOrder}`}
                              </div>
                            </div>
                          </div>
                          {activeAgg.reportedCouncilCount > 0 && (
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10 sm:h-2">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                                  backgroundColor: isApc ? '#38A9DB' : '#2E8B57',
                                }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeAgg.unresolvedCandidates.length > 0 && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
                    {activeAgg.unresolvedCandidates.map((uc) => (
                      <div key={uc.candidateId}>
                        <strong>{uc.partyAbbreviation}</strong> ({uc.partyName}) — Names withheld under court order. Excluded from vote totals until officially resolved by INEC.
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4 lg:col-span-5">
                {/* Area Council Reporting Progress (wraps cleanly on 320px portrait) */}
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-white">Area Council reporting</h3>
                    <span className="font-data text-xs text-white/65">
                      {activeAgg.reportedCouncilCount}/{activeAgg.applicableCouncilCount}
                    </span>
                  </div>
                  <div className="mt-2 divide-y divide-white/10">
                    {activeAgg.councilSummaries
                      .filter((c) => c.isApplicable)
                      .sort((a, b) =>
                        a.areaCouncil.short_name.localeCompare(b.areaCouncil.short_name)
                      )
                      .map((cs) => (
                        <div
                          key={cs.areaCouncil.id}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-[13.5px] sm:text-[14px]"
                        >
                          <span className="font-medium text-white">
                            {cs.areaCouncil.code === 'AMAC'
                              ? 'Abuja Municipal (AMAC)'
                              : cs.areaCouncil.short_name}
                          </span>
                          {cs.hasAcceptedResult ? (
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span
                                className={`text-xs font-medium ${
                                  TV_COUNCIL_STATUS_STYLES[cs.reportingStatus]?.cls ?? 'text-white/75'
                                }`}
                              >
                                {TV_COUNCIL_STATUS_STYLES[cs.reportingStatus]?.label ?? 'Reported'}
                              </span>
                              <span className="font-data text-xs text-white/85 sm:text-sm">
                                {formatVoteNumber(cs.validVotes)}
                              </span>
                              <span className="font-data text-xs font-semibold text-[#38A9DB] sm:text-sm">
                                {cs.leadingCandidates[0]?.partyAbbreviation ?? '—'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[12px] text-white/60">Awaiting results</span>
                          )}
                        </div>
                      ))}
                  </div>
                </div>

                {/* Latest Activity Updates */}
                {snapshot.activityFeed.length > 0 && (
                  <div className="rounded-xl border border-white/10 bg-white/5 p-3.5 sm:p-4">
                    <h3 className="text-[14px] font-semibold text-white">Live activity</h3>
                    <ul className="mt-2.5 space-y-2.5">
                      {snapshot.activityFeed.slice(0, 4).map((ev) => (
                        <li key={ev.id} className="text-[13px]">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#38A9DB]">
                            <span className="font-medium">{ev.area_council_name}</span>
                            <time className="font-data text-white/60">
                              {new Date(ev.event_time).toLocaleTimeString('en-NG', {
                                timeZone: 'Africa/Lagos',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              WAT
                            </time>
                          </div>
                          <p className="mt-0.5 break-words text-white/90">{ev.description}</p>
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

      <footer className="shrink-0 border-t border-white/10 py-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] text-center text-[11px] leading-snug text-white/65 pb-safe [@media(max-height:500px)]:py-1! sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] sm:text-[12px] lg:pl-[max(1.5rem,env(safe-area-inset-left))] lg:pr-[max(1.5rem,env(safe-area-inset-right))]">
        FCT Election Command Centre · APC Support Group Initiative · Independent election monitoring platform, not an official INEC platform.
      </footer>
    </div>
  );
};
