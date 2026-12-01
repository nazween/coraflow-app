import { normaliseSpread, toVersion } from './versions';
import type { ChangeNotice } from './types';

/** The Pusher event name of a change notice. */
export const CHANGE_EVENT = 'change';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads the data of a `change` event: `{version, spread, notices: [{module, entity, id, action}]}`.
 * Every notice takes the event's version and spread (spread clamped to 1-60, 3 when missing). The data
 * usually arrives already parsed; a JSON string is parsed here. Anything malformed is skipped, never thrown:
 * an event without a usable version gives no notices (a notice cannot be told apart without one), and a notice
 * without a module, an entity or an action is left out of the list.
 */
export function parseChangeEvent(data: unknown): ChangeNotice[] {
  let payload = data;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return [];
    }
  }
  if (!isRecord(payload) || !Array.isArray(payload.notices)) return [];
  const version = toVersion(payload.version);
  if (version === null) return [];
  const spread = normaliseSpread(payload.spread);

  const out: ChangeNotice[] = [];
  for (const raw of payload.notices) {
    if (!isRecord(raw)) continue;
    const { module, entity, action, id } = raw;
    if (typeof module !== 'string' || module === '') continue;
    if (typeof entity !== 'string' || entity === '') continue;
    if (typeof action !== 'string' || action === '') continue;
    const usableId = typeof id === 'number' ? Number.isFinite(id) : typeof id === 'string';
    out.push({ module, entity, id: usableId ? (id as number | string) : null, action, version, spread });
  }
  return out;
}
