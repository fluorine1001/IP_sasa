import { parseStage } from './validation';
import type { Stage } from '../world/types';
import { readSaved } from '../app/core';
import serverConfig from './server-config.json';
/**
 * The shipped missions are the campaign (their chapters and order live in code,
 * src/stages/chapters.ts); the shared server adds missions made in the workshop that the
 * build does not have. A server copy of a shipped mission is older than the build and is
 * not used (2026-11-23: the server's stale copies replaced the new campaign a moment after
 * the list opened).
 */
export async function liveCatalog(
  fallback: Stage[],
  signal?: AbortSignal,
  track: 'campaign' | 'tutorial' = 'campaign',
): Promise<Stage[]> {
  const request = new AbortController();
  const stop = () => request.abort();
  const timeout = setTimeout(stop, 6000);
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
  try {
    let base = readSaved<string>('orbit-stage-server-v1', serverConfig.url);
    if (location.protocol === 'file:' && !base) return fallback;
    if (!base) {
      const config = await fetch('/stage-server.json', { signal: request.signal }).catch(
        () => undefined,
      );
      if (config?.ok) base = (await config.json()).url ?? '';
    }
    const response = await fetch(base.replace(/\/$/, '') + '/api/stages', {
      signal: request.signal,
      cache: 'no-store',
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    const shipped = new Set(fallback.map((s) => s.id));
    const extra = data.stages
      .map((entry: { stage: unknown }) => parseStage(entry.stage))
      .filter(
        (stage: Stage) =>
          (stage.track ?? 'campaign') === track &&
          stage.published !== false &&
          !shipped.has(stage.id),
      );
    // Nothing new: the very same list, so the screen need not redraw.
    return extra.length ? [...fallback, ...extra] : fallback;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', stop);
  }
}
