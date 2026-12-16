import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5E2DA] bg-white px-3 py-1.5 text-xs font-medium text-[#182C26] hover:bg-[#F5F7F5] whitespace-nowrap shrink-0 dark:border-[#233E34] dark:bg-[#13241E] dark:text-[#EDF4F0]"
      >
        <Download className="h-3.5 w-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5E2DA] bg-white px-3 py-1.5 text-xs font-medium text-[#182C26] hover:bg-[#F5F7F5] whitespace-nowrap shrink-0 dark:border-[#233E34] dark:bg-[#13241E] dark:text-[#EDF4F0]"
        >
          <Download className="h-3.5 w-3.5" />
          Add to Home
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-[#D5E2DA] bg-white p-6 shadow-xl dark:border-[#233E34] dark:bg-[#13241E]">
              <h3 className="text-base font-bold">Install FCT-ECC on iOS</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#4A645B] dark:text-[#9BB5AA]">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.<br />
                Note: Installation is optional; full mobile browser use is supported directly.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg bg-[#008753] py-2 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
