import { memo, useEffect, useState } from 'react';

/** Seconds left, re-rendering only itself once per second. */
export const Countdown = memo(function Countdown({ deadline, offset }: { deadline: number; offset: number }) {
  const left = () => Math.max(0, Math.ceil((deadline - (Date.now() + offset)) / 1000));
  const [s, setS] = useState(left);
  useEffect(() => {
    setS(left());
    let t = 0;
    const tick = () => {
      const v = left();
      setS(v);
      if (v > 0) t = window.setTimeout(tick, ((deadline - (Date.now() + offset)) % 1000) + 20);
    };
    t = window.setTimeout(tick, ((deadline - (Date.now() + offset)) % 1000) + 20);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline, offset]);
  return <span className={`time${s <= 10 ? ' low' : ''}`}>{s}s</span>;
});

/**
 * Remaining time as a shrinking bar. Pure CSS animation of transform (compositor only): no
 * JavaScript runs while the clock is ticking.
 */
export const TimeBar = memo(function TimeBar({ deadline, total, offset }: { deadline: number; total: number; offset: number }) {
  const left = Math.max(0, (deadline - (Date.now() + offset)) / 1000);
  const elapsed = Math.max(0, total - left);
  return (
    <span className="time-bar" aria-hidden="true">
      <span
        key={deadline}
        style={{ animationDuration: `${total}s`, animationDelay: `-${elapsed.toFixed(2)}s` }}
      />
    </span>
  );
});
