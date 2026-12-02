import type { Trial } from '../../world/evidence';
import type { RoutePlan } from '../../world/types';

/** Optional owner-supplied history. Ordinary missions still own a fresh session. */
export type FlightSession = {
  plan?: RoutePlan;
  trials: Trial[];
  changed?: () => void;
  /** When this came from a saved mission (Ctrl+S), the time it was saved. */
  savedAt?: number;
};
