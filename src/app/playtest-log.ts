/**
 * Play-test log (plan v2, decision 4, 2026-12-03): with the setting on, every finished
 * flight adds one line here, on this device only; Settings → 데이터 exports or clears it.
 * Nothing is sent anywhere. Used to see where first-time players stop: tries before the
 * first success, time spent, and what kind of change came before each try.
 */
export const PLAYTEST_KEY = 'apollo-playtest-v1';

export type PlaytestEntry = {
  /** Wall-clock time of the flight's end (ms since 1970). */
  at: number;
  stage: string;
  title: string;
  attempt: number;
  outcome: 'won' | 'failed';
  reason: string;
  /** Flight time, s. */
  flight: number;
  /** Seconds since the mission screen opened. */
  sinceOpen: number;
  /** How many settings differ from the previous flight (planChanges length). */
  changes: number;
};

export function readPlaytest(): PlaytestEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(PLAYTEST_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function addPlaytest(entry: PlaytestEntry) {
  try {
    const all = readPlaytest();
    all.push(entry);
    // A long play test stays bounded.
    localStorage.setItem(PLAYTEST_KEY, JSON.stringify(all.slice(-5000)));
  } catch {
    // Storage full or blocked: the log is a convenience, never in the way of play.
  }
}

export function clearPlaytest() {
  try {
    localStorage.removeItem(PLAYTEST_KEY);
  } catch {}
}
