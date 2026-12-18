import React from 'react';
import { Award, Calendar, Clock } from 'lucide-react';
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

  // Final Results Mode — compact single-line status strip
  if (electionMode === 'final') {
    return (
      <section
        aria-label="Election status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#075B43]/30 bg-white px-4 py-2.5 text-[13px]"
      >
        <div className="flex items-center gap-2 font-medium text-[#075B43]">
          <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Officially declared · Final results</span>
        </div>
        {targetDate && (
          <span className="font-data text-[12px] text-[#64766D]">{formatWatDateTime(targetDate)}</span>
        )}
      </section>
    );
  }

  // Election Day / Live Reporting Mode — no countdown, crisp live status strip
  if (electionMode === 'live') {
    return (
      <section
        aria-label="Live election status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#16845B]/30 bg-white px-4 py-2.5 text-[13px]"
      >
        <div className="flex items-center gap-2 font-medium text-[#16845B]">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#16845B]" aria-hidden="true" />
          <span>Live reporting</span>
        </div>
        <span className="font-data text-[12px] font-medium text-[#14251F]">
          {reportedCouncilCount}/{applicableCouncilCount} councils reporting
        </span>
      </section>
    );
  }

  // Pre-election Mode with NO confirmed date configured
  if (!targetDate) {
    return (
      <section
        aria-label="Election schedule"
        className="flex items-center gap-2 rounded-[10px] border border-[#DEE7E2] bg-white px-4 py-2.5 text-[13px] text-[#64766D]"
      >
        <Calendar className="h-4 w-4 shrink-0 text-[#075B43]" aria-hidden="true" />
        <span className="font-medium text-[#14251F]">Election date pending</span>
      </section>
    );
  }

  // Pre-election Mode with confirmed WAT date — single compact horizontal card
  const parts = getCountdownParts(targetDate, now);
  const units = [
    { label: 'Days', value: String(parts.days) },
    { label: 'Hrs', value: padTwo(parts.hours) },
    { label: 'Min', value: padTwo(parts.minutes) },
    { label: 'Sec', value: padTwo(parts.seconds) },
  ];

  return (
    <section
      aria-label="Election countdown"
      className="flex flex-col gap-3 rounded-[10px] border border-[#DEE7E2] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#075B43]">
          <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Countdown to polls</span>
        </div>
        <div className="mt-0.5 truncate text-[13px] text-[#64766D]">
          {formatWatDateTime(targetDate)}
        </div>
      </div>

      <div
        className="flex items-center gap-3 sm:gap-4"
        aria-live="off"
      >
        {units.map((unit, idx) => (
          <React.Fragment key={unit.label}>
            {idx > 0 && (
              <span className="text-[#DEE7E2]" aria-hidden="true">
                ·
              </span>
            )}
            <div className="text-center">
              <div className="font-data text-[20px] font-semibold leading-tight text-[#14251F] sm:text-[22px]">
                {unit.value}
              </div>
              <div className="text-[11px] font-medium text-[#64766D]">{unit.label}</div>
            </div>
          </React.Fragment>
        ))}
      </div>
    </section>
  );
};
