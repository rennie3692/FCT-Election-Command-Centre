import React from 'react';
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
  return (
    <section aria-label="Recent updates" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-semibold tracking-tight text-[#11211C]">Recent updates</h2>
        <span className="text-xs text-[#4C635B]">Live feed</span>
      </div>

      {events.length === 0 ? (
        <p className="py-4 text-sm text-[#4C635B]">No published updates yet.</p>
      ) : (
        <ul className="divide-y divide-[#E2EAE5] border-y border-[#E2EAE5]">
          {events.slice(0, 8).map((ev) => {
            const isFresh = highlightedIds.has(ev.id);
            return (
              <li
                key={ev.id}
                className={`py-4 transition-colors ${isFresh ? 'bg-[#F4FAF6] px-3 -mx-3 rounded-xl' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#4C635B]">
                  <span className="font-medium text-[#007A4D]">{EVENT_LABEL[ev.event_type]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#11211C]">{ev.area_council_name}</span>
                  {ev.contest_title && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{ev.contest_title}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <time className="font-data">{new Date(ev.event_time).toLocaleString('en-NG')}</time>
                </div>
                <p className="mt-1 text-sm text-[#11211C]">{ev.description}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
