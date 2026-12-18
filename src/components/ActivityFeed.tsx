import React, { useState } from 'react';
import type { PublicActivityEvent } from '../types/election';

interface ActivityFeedProps {
  events: PublicActivityEvent[];
  highlightedIds: Set<string>;
}

const EVENT_LABEL: Record<PublicActivityEvent['event_type'], string> = {
  result_published: 'Results published',
  result_updated: 'Results updated',
  correction_approved: 'Correction approved',
  official_declaration: 'Officially declared',
  incident_published: 'Incident update',
};

export const ActivityFeed: React.FC<ActivityFeedProps> = ({ events, highlightedIds }) => {
  const [expanded, setExpanded] = useState(false);

  if (events.length === 0) {
    return null;
  }

  const visibleEvents = expanded ? events.slice(0, 12) : events.slice(0, 3);

  return (
    <section aria-label="Recent election updates" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-[#14251F]">Recent updates</h2>
        {events.length > 3 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-[13px] font-medium text-[#075B43] hover:underline"
          >
            {expanded ? 'Show less' : `View all (${events.length})`}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-[10px] border border-[#DEE7E2] bg-white">
        <ul className="divide-y divide-[#DEE7E2]">
          {visibleEvents.map((ev) => {
            const isFresh = highlightedIds.has(ev.id);
            return (
              <li
                key={ev.id}
                className={`px-3.5 py-2.5 transition-colors ${isFresh ? 'bg-[#075B43]/5' : ''}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px] text-[#64766D]">
                  <div className="flex flex-wrap items-center gap-x-1.5">
                    <span className="font-medium text-[#075B43]">{EVENT_LABEL[ev.event_type]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#14251F]">{ev.area_council_name}</span>
                    {ev.contest_title && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{ev.contest_title}</span>
                      </>
                    )}
                  </div>
                  <time className="font-data text-[11px] text-[#64766D]">
                    {new Date(ev.event_time).toLocaleTimeString('en-NG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p className="mt-1 text-[13px] text-[#14251F]">{ev.description}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};
