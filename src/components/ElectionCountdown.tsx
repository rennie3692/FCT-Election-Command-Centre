import React from 'react';
import { Award, Calendar, Clock, Radio } from 'lucide-react';
import { formatWatDateTime, getElectionTargetDateWat } from '../lib/fctGeography';
import type { Election, ElectionOperationalMode, ElectoralContest } from '../types/election';

interface ElectionCountdownProps {
  election: Election | null;
  contest?: ElectoralContest | null;
  electionMode: ElectionOperationalMode;
  now: Date;
  reportedCouncilCount: number;
  applicableCouncilCount: number;
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isComplete: boolean;
}

export function getCountdownParts(target: Date, now: Date): CountdownParts {
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isComplete: true };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, isComplete: false };
}

export function padTwo(val: number): string {
  return String(val).padStart(2, '0');
}

export function formatCountdownCompact(parts: CountdownParts): string {
  return `${parts.days}d ${padTwo(parts.hours)}h ${padTwo(parts.minutes)}m ${padTwo(parts.seconds)}s`;
}

export function formatCurrentWatClock(now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(now);
  } catch {
    return now.toLocaleTimeString('en-NG');
  }
}

export const ElectionCountdown: React.FC<ElectionCountdownProps> = ({
  election,
  contest = null,
  electionMode,
  now,
  reportedCouncilCount,
  applicableCouncilCount,
}) => {
  const targetDate = getElectionTargetDateWat(election, contest);

  // Final Results Mode — compact deep-green official declaration banner
  if (electionMode === 'final') {
    return (
      <section
        aria-label="Election status"
        className="rounded-xl bg-[#14532D] px-4 py-3.5 text-white shadow-[0_1px_3px_rgba(20,83,45,0.18)] sm:px-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <Award className="h-4.5 w-4.5 shrink-0 text-[#38A9DB]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold tracking-tight text-white sm:text-[14px]">
                Officially declared · Final results
              </div>
              {targetDate && (
                <div className="truncate text-[12px] text-white/75">
                  {formatWatDateTime(targetDate)}
                </div>
              )}
            </div>
          </div>
          <div className="font-data shrink-0 text-[12px] font-medium text-white/90">
            {reportedCouncilCount}/{applicableCouncilCount} Area Councils reported
          </div>
        </div>
      </section>
    );
  }

  // Election Day / Live Reporting Mode — automatic transition to live election monitoring banner
  if (electionMode === 'live') {
    return (
      <section
        aria-label="Live election monitoring status"
        className="rounded-xl bg-[#14532D] px-4 py-3.5 text-white shadow-[0_1px_3px_rgba(20,83,45,0.18)] sm:px-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <Radio className="h-4.5 w-4.5 shrink-0 text-[#38A9DB]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[13px] font-semibold tracking-tight text-white sm:text-[14px]">
                  Live election monitoring
                </span>
                <span className="text-[11px] font-medium text-[#38A9DB]">· Live reporting</span>
              </div>
              {targetDate && (
                <div className="truncate text-[12px] text-white/75">
                  {formatWatDateTime(targetDate)}
                </div>
              )}
            </div>
          </div>
          <div className="font-data shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-semibold text-white">
            {reportedCouncilCount}/{applicableCouncilCount} Area Councils reporting
          </div>
        </div>
      </section>
    );
  }

  // Pre-election Mode with NO confirmed date configured
  if (!targetDate) {
    return (
      <section
        aria-label="Election schedule"
        className="rounded-xl bg-[#14532D] px-4 py-3.5 text-white shadow-[0_1px_3px_rgba(20,83,45,0.18)] sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0 text-[#38A9DB]" aria-hidden="true" />
            <span className="font-semibold">Election date pending</span>
            <span className="text-[12px] text-white/75">· Pre-election</span>
          </div>
          <span className="text-[12px] text-white/75">WAT (UTC+1)</span>
        </div>
      </section>
    );
  }

  // Pre-election Mode with confirmed WAT date — compact deep-green horizontal countdown banner
  const parts = getCountdownParts(targetDate, now);
  const units = [
    { label: 'Days', value: String(parts.days) },
    { label: 'Hours', value: padTwo(parts.hours) },
    { label: 'Minutes', value: padTwo(parts.minutes) },
    { label: 'Seconds', value: padTwo(parts.seconds) },
  ];

  return (
    <section
      aria-label="Election countdown"
      className="rounded-xl bg-[#14532D] px-3.5 py-3 text-white shadow-[0_1px_3px_rgba(20,83,45,0.18)] sm:px-5 sm:py-3.5"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-semibold tracking-wide text-white">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#38A9DB]" aria-hidden="true" />
              <span>Election countdown</span>
            </span>
            <span className="text-white/45" aria-hidden="true">·</span>
            <span className="font-medium text-[#38A9DB]">Pre-election</span>
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-white/80 sm:text-[13px]">
            {formatWatDateTime(targetDate)}
          </div>
        </div>

        <div
          className="grid grid-cols-4 divide-x divide-white/15 rounded-lg border border-white/15 bg-white/10 md:shrink-0"
          aria-live="off"
        >
          {units.map((unit) => (
            <div
              key={unit.label}
              className="px-1.5 py-1.5 text-center sm:min-w-[72px] sm:px-3"
            >
              <div className="font-data text-[17px] font-semibold leading-tight text-white sm:text-[21px]">
                {unit.value}
              </div>
              <div className="mt-0.5 text-[10px] font-medium text-white/75 sm:text-[11px]">
                {unit.label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
