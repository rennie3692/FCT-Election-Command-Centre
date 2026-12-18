import React from 'react';

interface CivicLegendNoticeProps {
  disclaimer?: string;
  lastUpdatedLabel?: React.ReactNode;
}

export const CivicLegendNotice: React.FC<CivicLegendNoticeProps> = ({ lastUpdatedLabel }) => (
  <footer className="border-t border-[#E2E8EE] pt-4 pb-2 text-[12px] leading-relaxed text-[#5C6E66]">
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
      <p>
        <strong className="font-medium text-[#172B24]">FCT Election Command Centre</strong>
        <span aria-hidden="true"> · </span>
        <span>APC Support Group Initiative. Independent election monitoring platform, not an official INEC platform. Provisional results remain subject to official declaration by INEC.</span>
      </p>
      {lastUpdatedLabel && <div className="shrink-0 text-[12px] text-[#5C6E66]">{lastUpdatedLabel}</div>}
    </div>
  </footer>
);
