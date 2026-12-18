import React, { useState } from 'react';
import type { PublicActivityEvent } from '../types/election';

interface ActivityFeedProps {
  events: PublicActivityEvent[];
  highlightedIds: Set<string>;
}

const EVENT_META: Record<
  PublicActivityEvent['event_type'],
  { label: string; tone: string }
> = {
  result_published: { label: 'Submission', tone: 'text-[#14532D]' },
  result_updated: { label: 'Update', tone: 'text-[#38A9DB]' },
  correction_approved: { label: 'Correction', tone: 'text-[#38A9DB]' },
  official_declaration: { label: 'Official declaration', tone: 'text-[#14532D]' },
  incident_published: { label: 'Incident', tone: 'text-[#D62828]' },
};

export const ActivityFeed: React.FC<ActivityFeedProps> = ({ events, highlightedIds }) => {
  const [expanded, setExpanded] = useState(false);

  const visibleEvents = expanded ? events.slice(0, 12) : events.slice(0, 4);

  return (
    <section aria-label="Live activity" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight text-[#172B24]">Live activity</h2>
        {events.length > 4 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center px-2 text-[12px] font-medium text-[#14532D] hover:underline"
          >
            {expanded ? 'Show fewer' : `View more (${events.length})`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E2E8EE] bg-white shadow-[0_1px_2px_rgba(23,43,36,0.04)]">
        {events.length === 0 ? (
          <div className="px-4 py-3.5 text-[13px] text-[#5C6E66]">
            No submissions, corrections, or incidents recorded yet. Live updates will appear here automatically.
          </div>
        ) : (
          <ul className="divide-y divide-[#E2E8EE]">
            {visibleEvents.map((ev) => {
              const isFresh = highlightedIds.has(ev.id);
              const meta = EVENT_META[ev.event_type];
              return (
                <li
                  key={ev.id}
                  className={`px-4 py-3 transition-colors ${isFresh ? 'bg-[#14532D]/5' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px] text-[#5C6E66]">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <span className={`font-semibold ${meta.tone}`}>{meta.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#172B24]">{ev.area_council_name}</span>
                      {ev.contest_title && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{ev.contest_title}</span>
                        </>
                      )}
                    </div>
                    <time className="font-data text-[11px] text-[#5C6E66]">
                      {new Date(ev.event_time).toLocaleTimeString('en-NG', {
                        timeZone: 'Africa/Lagos',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      WAT
                    </time>
                  </div>
                  <p className="mt-1 text-[13px] text-[#172B24]">{ev.description}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};
