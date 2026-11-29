import { useEffect, useMemo } from 'react';
import { wheelStatus, type WheelStatus } from '../../domain/assignments/wheel';
import { useApp } from '../../state/appStore';
import { useNow } from '../../state/useNow';

/** Zustand des Glücksrads aus App-Stand und Uhr; stößt die Ausgabe an, sobald die 24 Stunden um sind. */
export function useWheelStatus(): WheelStatus | null {
  const installId = useApp((s) => s.state?.installId);
  const assignments = useApp((s) => s.state?.assignments);
  const schedule = useApp((s) => s.state?.schedule);
  const tickNow = useApp((s) => s.tickNow);
  const now = useNow();
  const status = useMemo(
    () => (installId && assignments && schedule ? wheelStatus({ installId, assignments, schedule }, now) : null),
    [installId, assignments, schedule, now],
  );
  const due = status?.kind === 'due-auto';
  useEffect(() => {
    if (due) tickNow();
  }, [due, tickNow]);
  return status;
}
