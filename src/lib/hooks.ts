import { useEffect, useState } from 'react';
import type { TimeEntry } from '@shared/types';

export function liveElapsed(entry: Pick<TimeEntry, 'durationSec' | 'isRunning' | 'isPaused' | 'startTime'> | null | undefined, nowMs = Date.now()): number {
  if (!entry) return 0;
  let sec = Number(entry.durationSec) || 0;
  if (entry.isRunning && !entry.isPaused) {
    const start = new Date(entry.startTime).getTime();
    if (!Number.isNaN(start)) sec += Math.max(0, (nowMs - start) / 1000);
  }
  return sec;
}

export function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs]);
  return now;
}

export function useAsync<T>(loader: () => Promise<T>, deps: any[]): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loader()
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message ? String(e.message) : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  return { data, loading, error, reload: () => setNonce((n) => n + 1) };
}
