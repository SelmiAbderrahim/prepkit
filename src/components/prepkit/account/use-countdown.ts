"use client";

import * as React from "react";

/**
 * Whole-second countdown for rate-limit and resend waits. The deadline is a
 * timestamp, so a backgrounded tab resumes with the correct remaining time.
 * `total` keeps the full wait for a single screen-reader announcement.
 */
export function useCountdown() {
  const [deadline, setDeadline] = React.useState<number | null>(null);
  const [remaining, setRemaining] = React.useState(0);
  const [total, setTotal] = React.useState(0);

  React.useEffect(() => {
    if (deadline === null) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) setDeadline(null);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const start = React.useCallback((seconds: number) => {
    setTotal(seconds);
    setRemaining(seconds);
    setDeadline(Date.now() + seconds * 1000);
  }, []);

  return { remaining, total, start };
}
