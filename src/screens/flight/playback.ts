import { readSaved, writeSaved } from '../../app/core';
/** Speed is set on a continuous slider between these ends (log scale: 1× in the middle). */
export const RATE_MIN = 0.25;
export const RATE_MAX = 16;
export const clampRate = (rate: number) =>
  Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(rate * 100) / 100));
/** Slider position (log2) ↔ rate. */
export const rateOf = (position: number) => clampRate(2 ** position);
export const positionOf = (rate: number) => Math.log2(clampRate(rate));
export const rateText = (rate: number) =>
  (rate < 1 ? rate.toFixed(2) : rate < 10 ? rate.toFixed(1) : rate.toFixed(0)).replace(
    /\.0+$|(\.\d*[1-9])0+$/,
    '$1',
  ) + '×';
/** Presentation tempo only; the authoritative integrator still uses fixed small steps. */
export const playbackTempo = 1;
export function savedPlaybackRate(): number {
  const value = readSaved<number>('orbit-playback-rate-v1', 1);
  return Number.isFinite(value) ? clampRate(value) : 1;
}
export function savePlaybackRate(rate: number) {
  if (Number.isFinite(rate)) writeSaved('orbit-playback-rate-v1', clampRate(rate));
}
