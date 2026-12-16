import React from 'react';
import { ShieldAlert } from 'lucide-react';

export const CivicLegendNotice: React.FC<{ disclaimer: string }> = ({ disclaimer }) => (
  <footer className="border-t border-[#E2EAE5] pt-6 text-xs leading-relaxed text-[#4C635B]">
    <div className="flex items-start gap-3">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#007A4D]" aria-hidden="true" />
      <div className="space-y-1.5">
        <p className="font-semibold text-[#11211C]">
          Independent election monitoring platform — Not an official INEC website
        </p>
        <p>{disclaimer}</p>
        <p>
          Results marked <strong className="font-medium text-[#11211C]">Provisional</strong> or{' '}
          <strong className="font-medium text-[#11211C]">Verified</strong> come from independent area council
          monitoring. Only the Independent National Electoral Commission (INEC) declares official winners.
        </p>
      </div>
    </div>
  </footer>
);
