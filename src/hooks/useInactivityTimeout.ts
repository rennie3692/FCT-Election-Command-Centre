import { useEffect, useRef } from 'react';

export function useInactivityTimeout(params: {
  enabled: boolean;
  timeoutMinutes: number;
  onTimeout: () => void;
}) {
  const { enabled, timeoutMinutes, onTimeout } = params;
  const timerRef = useRef<number | null>(null);
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  useEffect(() => {
    if (!enabled || timeoutMinutes <= 0) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      return;
    }

    const ms = Math.max(5, timeoutMinutes) * 60 * 1000;

    const resetTimer = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        onTimeoutRef.current();
      }, ms);
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
    ];

    resetTimer();
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [enabled, timeoutMinutes]);
}
