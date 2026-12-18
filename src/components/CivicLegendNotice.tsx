import React from 'react';

export const CivicLegendNotice: React.FC<{ disclaimer?: string }> = () => (
  <footer className="border-t border-[#DEE7E2] pt-4 text-[12px] leading-relaxed text-[#64766D]">
    <p className="font-medium text-[#14251F]">
      FCT Election Monitoring Dashboard.{' '}
      <span className="font-normal text-[#64766D]">
        Operated by FCT Election Command Centre monitoring team.
      </span>
    </p>
    <p className="mt-0.5">Provisional results are subject to official declaration by INEC.</p>
  </footer>
);
