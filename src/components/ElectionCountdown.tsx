import React from 'react';
import { Award, Calendar, CheckCircle2, Clock } from 'lucide-react';
import { formatWatDateTime, getElectionTargetDateWat } from '../lib/fctGeography';
import type { Election, ElectionOperationalMode } from '../types/election';

interface ElectionCountdownProps {
  election: Election | null;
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
  electionMode,
  now,
  reportedCouncilCount,
  applicableCouncilCount,
}) => {
  const targetDate = getElectionTargetDateWat(election);
  const futureParts = targetDate ? getCountdownParts(targetDate, now) : null;
  const currentWatTime = formatCurrentWatClock(now);

  // Final Results Mode Banner
  if (electionMode === 'final') {
    return (
      <section
        aria-label="Final election results status"
        className="rounded-2xl border border-[#007A4D]/25 bg-[#F4FAF6] px-6 py-7 sm:px-8"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-sm font-medium text-[#064E3B]">
              <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Final results mode</span>
            </div>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#11211C] sm:text-3xl">
              Consolidated official results
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#4C635B]">
              Authorised administrators have confirmed that official declarations are complete across active elections.
            </p>
          </div>
          {targetDate && (
            <div className="text-sm text-[#4C635B] sm:text-right">
              <div className="font-medium text-[#11211C]">Election date</div>
              <div className="font-data mt-0.5">{formatWatDateTime(targetDate)}</div>
            </div>
          )}
        </div>
      </section>
    );
  }

  // Election Day Mode Banner (auto-switched when countdown reaches zero or enabled by admin)
  if (electionMode === 'live') {
    return (
      <section
        aria-label="Election day live status"
        className="rounded-2xl border border-[#007A4D]/25 bg-[#F4FAF6] px-6 py-7 sm:px-8"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-sm font-medium text-[#007A4D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Election day mode · {currentWatTime} WAT</span>
            </div>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#11211C] sm:text-3xl">
              Live reporting in progress
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#4C635B]">
              Approved results update automatically as area council reports are published.
            </p>
            {futureParts && !futureParts.isComplete && targetDate && (
              <p className="mt-2 text-xs text-[#2B423B]">
                Countdown to scheduled date ({formatWatDateTime(targetDate)}):{' '}
                <strong className="font-data font-semibold text-[#064E3B]">
                  {formatCountdownCompact(futureParts)}
                </strong>
              </p>
            )}
          </div>
          <div className="flex flex-col items-start sm:items-end">
            <div className="text-xs font-medium text-[#4C635B]">Reporting progress</div>
            <div className="font-data mt-1 text-2xl font-bold text-[#064E3B] sm:text-3xl">
              {reportedCouncilCount} of {applicableCouncilCount}
            </div>
            <div className="text-xs text-[#4C635B]">Area councils reported</div>
          </div>
        </div>
      </section>
    );
  }

  // Pre-Election Mode: No date configured yet
  if (!targetDate) {
    return (
      <section
        aria-label="Election countdown"
        className="rounded-2xl border border-[#DCE6E1] bg-[#F7FAF8] px-6 py-8 text-center sm:px-10 sm:py-10"
      >
        <div className="inline-flex items-center gap-2 text-sm font-medium text-[#007A4D]">
          <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Pre-election mode · 2027 FCT elections</span>
        </div>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#11211C] sm:text-3xl">
          Election date to be announced.
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-[#4C635B]">
          Preparation is underway across all six FCT area councils. Once the official date is configured in Settings,
          the live countdown to polls will appear here automatically.
        </p>
        <p className="font-data mt-4 text-xs text-[#4C635B]">
          Nigerian time: <strong className="font-medium text-[#11211C]">{currentWatTime} WAT (UTC+1)</strong>
        </p>
      </section>
    );
  }

  // Pre-Election Mode: Active 1-second Nigerian Time (WAT, UTC+1) Countdown
  const parts = futureParts ?? getCountdownParts(targetDate, now);
  const units = [
    { label: 'Days', value: String(parts.days) },
    { label: 'Hours', value: padTwo(parts.hours) },
    { label: 'Minutes', value: padTwo(parts.minutes) },
    { label: 'Seconds', value: padTwo(parts.seconds) },
  ];

  return (
    <section
      aria-label="Election countdown"
      className="rounded-2xl border border-[#DCE6E1] bg-[#F7FAF8] px-5 py-7 sm:px-8 sm:py-9"
    >
      <div className="flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-[#007A4D]">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Pre-election mode · Countdown to polls</span>
        </div>

        <div
          className="mt-5 grid w-full max-w-2xl grid-cols-4 gap-2.5 sm:gap-5"
          aria-live="off"
        >
          {units.map((unit) => (
            <div
              key={unit.label}
              className="rounded-xl border border-[#DCE6E1] bg-white px-2 py-4 sm:px-4 sm:py-6"
            >
              <div className="font-data text-3xl font-bold tracking-tight text-[#064E3B] sm:text-5xl">
                {unit.value}
              </div>
              <div className="mt-1.5 text-xs font-medium text-[#4C635B] sm:text-sm">
                {unit.label}
              </div>
            </div>
          ))}
        </div>

        <p className="mt-5 text-sm font-medium text-[#11211C]">
          {formatWatDateTime(targetDate)}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#4C635B]">
          Current time: <span className="font-data font-medium text-[#11211C]">{currentWatTime} WAT</span> · Automatically switches to election day mode at zero.
        </p>
      </div>
    </section>
  );
};
