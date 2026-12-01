/**
 * The words of the change log (NL-12): what an entry's action is called, and what changed in it, line by line.
 *
 * The wording follows the website's own script (`public/js/national-league.js`): "Result overridden", "Tie-breakers
 * changed", "Status: Scheduled to Full time". `before` and `after` are whatever the tournament service recorded, so they are
 * read defensively: an object of fields, a list of `{order: [teamId ...]}` for a tie, or (for a reseed) nested objects for
 * the semifinal and the final. Pure functions, no React: `format.test.ts`.
 */
import { STATUS_LOOK, matchStatus, type TeamIndex } from '../state';
import type { AuditEntry } from './schemas';

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  'match.update': 'Match updated',
  'match.override': 'Result overridden',
  'match.revert': 'Change undone',
  'team.update': 'Team updated',
  'team.revert': 'Team change undone',
  'team.logo': 'Logo uploaded',
  'team.logo_removed': 'Logo removed',
  'settings.trophy': 'Trophy photo uploaded',
  'settings.trophy_removed': 'Trophy photo removed',
  'settings.tiebreaks': 'Tie-breakers changed',
  'tie.resolve': 'Tie order approved',
  'teams.lock': 'Team picks locked',
  'knockout.progress': 'Knockout updated automatically',
  'knockout.reseed': 'Knockout reseeded',
};

/** The four tie-breakers, in the words of the website. Points always come first and are not in the list. */
export const TIEBREAK_LABELS: Readonly<Record<string, string>> = {
  goal_difference: 'Goal difference',
  goals_for: 'Goals scored',
  wins: 'Most wins',
  head_to_head: 'Head-to-head (two teams level)',
};

const FIELD_LABELS: Readonly<Record<string, string>> = {
  status: 'Status',
  home_score: 'Home goals',
  away_score: 'Away goals',
  extra_time: 'Extra time',
  home_penalties: 'Home pens',
  away_penalties: 'Away pens',
  winner_team_id: 'Winner',
  home_team_id: 'Home team',
  away_team_id: 'Away team',
  kickoff_at: 'Kick-off',
  venue: 'Venue',
  name: 'Name',
  country_code: 'Country',
  logo_path: 'Logo',
  trophy_image_path: 'Photo',
  sf_home: 'Semifinal home',
  sf_away: 'Semifinal away',
  final_home: 'Final home',
  final_away: 'Final away',
  champion: 'Champion',
  tiebreak_order: 'Order',
};

/** The name of a tie-breaker, or the key itself for one the app does not know. */
export function tiebreakLabel(key: string): string {
  return TIEBREAK_LABELS[key] ?? key;
}

/** "Match updated"; an action the app has no words for is made readable ("some.new_action" becomes "Some new action"). */
export function actionLabel(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const text = action.replace(/[._]+/g, ' ').trim();
  return text === '' ? 'Change' : text.charAt(0).toUpperCase() + text.slice(1);
}

/** Who made the change: the name and the staff code, or "System" for one the portal made itself. */
export function whoLine(entry: Pick<AuditEntry, 'user_name' | 'user_code'>): string {
  const name = (entry.user_name ?? '').trim() || 'Someone';
  const code = (entry.user_code ?? '').trim();
  return code !== '' && name !== 'System' ? `${name} · ${code}` : name;
}

export interface DiffContext {
  teams: TeamIndex;
  /** Country code to country name, when the state carries it (editors). */
  countries: Readonly<Record<string, string>> | null;
}

export interface DiffLine {
  label: string;
  before: string;
  after: string;
}

const NOTHING = '–';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function teamName(id: unknown, teams: TeamIndex): string | null {
  const key = typeof id === 'number' ? id : typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : null;
  if (key === null) return null;
  const team = teams.get(key);
  return team ? team.name || `Team ${team.code}` : null;
}

/** One recorded value as words: a team for a team id, "yes" or "no" for a flag, a country name for a code. */
export function formatValue(key: string, value: unknown, context: DiffContext): string {
  if (value === null || value === undefined || value === '') return NOTHING;
  if (/(team_id|_home|_away|champion)$/.test(key) || key === 'winner_team_id') {
    return teamName(value, context.teams) ?? String(value);
  }
  if (key === 'extra_time') return value === true || value === 1 || value === '1' ? 'yes' : 'no';
  if (key === 'status' && typeof value === 'string') return STATUS_LOOK[matchStatus({ status: value })].label;
  if (key === 'country_code') return context.countries?.[String(value)] ?? String(value).toUpperCase();
  if (key === 'kickoff_at' && typeof value === 'string') return value.replace('T', ' ');
  if (Array.isArray(value)) {
    return value.map((item) => TIEBREAK_LABELS[String(item)] ?? teamName(item, context.teams) ?? String(item)).join(' > ');
  }
  if (isRecord(value)) return JSON.stringify(value);
  return String(value);
}

/** A tie entry holds a list of `{order: [teamId ...]}`; this is those lists as "Team A > Team B; Team C > Team D". */
function orderText(list: unknown, context: DiffContext): string {
  if (!Array.isArray(list)) return NOTHING;
  const parts = list
    .map((item) => {
      const order = isRecord(item) && Array.isArray(item.order) ? item.order : [];
      return order.map((id) => teamName(id, context.teams) ?? String(id)).join(' > ');
    })
    .filter((part) => part !== '');
  return parts.length === 0 ? NOTHING : parts.join('; ');
}

const SEAT_FIELDS = ['home_team_id', 'away_team_id', 'status', 'home_score', 'away_score'] as const;

/** What changed in an entry, one line per field, in the order the service recorded the fields. */
export function diffLines(entry: Pick<AuditEntry, 'before' | 'after'>, context: DiffContext): DiffLine[] {
  const { before, after } = entry;
  if (Array.isArray(before) || Array.isArray(after)) {
    return [{ label: 'Order', before: orderText(before, context), after: orderText(after, context) }];
  }

  const b = isRecord(before) ? before : {};
  const a = isRecord(after) ? after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const lines: DiffLine[] = [];

  for (const key of keys) {
    if (key === 'semifinal' || key === 'final') {
      const x = isRecord(b[key]) ? (b[key] as Record<string, unknown>) : {};
      const y = isRecord(a[key]) ? (a[key] as Record<string, unknown>) : {};
      for (const field of SEAT_FIELDS) {
        if (JSON.stringify(x[field]) === JSON.stringify(y[field])) continue;
        const label = `${key === 'final' ? 'Final' : 'Semi'} ${(FIELD_LABELS[field] ?? field).toLowerCase()}`;
        lines.push({ label, before: formatValue(field, x[field], context), after: formatValue(field, y[field], context) });
      }
      continue;
    }
    if (JSON.stringify(b[key]) !== JSON.stringify(a[key])) {
      lines.push({ label: FIELD_LABELS[key] ?? key, before: formatValue(key, b[key], context), after: formatValue(key, a[key], context) });
    }
  }
  return lines;
}

/** The sentence of the confirm before a revert. */
export function revertQuestion(entry: Pick<AuditEntry, 'subject' | 'user_name' | 'at_label'>): string {
  const what = (entry.subject ?? '').trim() || 'This change';
  const who = (entry.user_name ?? '').trim() || 'someone';
  const when = (entry.at_label ?? '').trim();
  return `${what} goes back to how it was before ${who} changed it${when ? ` on ${when}` : ''}.`;
}
