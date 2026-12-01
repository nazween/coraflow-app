/**
 * A fake National League for the editor's tests: the answers of `/league` as the portal gives them (wave D plan section 5.5,
 * D-BE-06), kept in memory over the made-up tournament of `../../testing/fixtures`. Tests only; the app never imports this folder.
 *
 * It keeps the rules the app has to live with: a write must carry the match's current `version` (409 `stale`), a confirmed
 * result is replaced only with `confirm_overwrite` (409), a change after the knockout began needs an `override_reason` of five
 * characters (409 `override_required`), the team picks can be locked (409 `teams_locked`), a reseed before the league is over
 * is refused (409 `not_ready`), and a revert that was done already or cannot be done is refused (409). Every successful write
 * answers `{changed, message, log_id, state}` with the state moved on by one revision. The standings are not worked out again:
 * the app does not do that either.
 */
import { apiError, forbidden, notFound, ok, validationFailed } from '@/testing/envelope';
import type { FakeRequest, FakeServer } from '@/testing/fakeServer';

import { leagueState, type LeagueStateOptions, type Raw } from '../../testing/fixtures';

/** The six countries the editors pick from. */
export const COUNTRIES: Record<string, string> = {
  mv: 'Maldives',
  lk: 'Sri Lanka',
  in: 'India',
  bd: 'Bangladesh',
  np: 'Nepal',
  pk: 'Pakistan',
};

export interface FakeLeagueOptions extends LeagueStateOptions {
  /** Default true: the person may edit. */
  canEdit?: boolean;
  /** The knockout has begun: a change to a league result needs a reason. */
  knockoutStarted?: boolean;
  /** The team picks are final. */
  teamsLocked?: boolean;
  /** Default false: a reseed answers 409 `not_ready`. */
  leagueComplete?: boolean;
  /** Teams that are level (their ids, best first as the table shows them), from..to place. */
  ties?: { team_ids: number[]; from: number; to: number; affects_qualification?: boolean }[];
  audit?: Raw[];
}

export interface FakeLeague {
  /** The live state. Change it, then call `bump()`, to play an edit made somewhere else. */
  state: Raw;
  audit: Raw[];
  flags: { knockoutStarted: boolean; teamsLocked: boolean; leagueComplete: boolean };
  /** Every `since` the app sent to `GET /league`. */
  sinces: (string | string[] | undefined)[];
  /** The parts of every multipart upload, by path. */
  uploads: { path: string; parts: string[] }[];
  /** Someone else saved a match: its version and the revision move, the app does not know yet. */
  saveElsewhere(matchNo: number, patch: Raw): void;
  /** Moves the revision on, as any write does. */
  bump(): void;
  match(no: number): Raw;
}

function matches(state: Raw): Raw[] {
  return state.matches as Raw[];
}

function teams(state: Raw): Raw[] {
  return state.teams as Raw[];
}

function tournament(state: Raw): Raw {
  return state.tournament as Raw;
}

const reasonOf = (body: Raw): string => String(body.override_reason ?? '').trim();

/** Puts the routes of the league on `server`. The state is built by `leagueState` (`canEdit` defaults to true). */
export function installFakeLeague(server: FakeServer, options: FakeLeagueOptions = {}): FakeLeague {
  const { canEdit = true, knockoutStarted = false, teamsLocked = false, leagueComplete = false, ties = [], audit = [], ...rest } = options;
  const state = leagueState({
    canEdit,
    ...rest,
    extra: { ...(canEdit ? { countries: COUNTRIES } : {}), ...rest.extra },
    tournament: {
      teams_locked: teamsLocked,
      teams_locked_label: teamsLocked ? 'Team picks were locked on 20 Nov.' : null,
      league_complete: leagueComplete,
      ...rest.tournament,
    },
  });
  if (ties.length > 0) {
    state.raw_ties = ties.map((tie) => ({ affects_qualification: false, ...tie }));
    state.ties = state.raw_ties;
  }

  const fake: FakeLeague = {
    state,
    audit,
    flags: { knockoutStarted, teamsLocked, leagueComplete },
    sinces: [],
    uploads: [],
    bump() {
      state.revision = (state.revision as number) + 1;
    },
    match(no) {
      const found = matches(state).find((item) => item.no === no);
      if (!found) throw new Error(`No match ${no}`);
      return found;
    },
    saveElsewhere(matchNo, patch) {
      const found = fake.match(matchNo);
      Object.assign(found, patch, { version: (found.version as number) + 1 });
      fake.bump();
    },
  };

  let logId = 1000;
  const logWrite = (action: string, subject: string, before: unknown, after: unknown, reason: string | null = null, revertible = true): number => {
    logId += 1;
    fake.audit.unshift({
      id: logId,
      at: '2026-11-23T14:05:00+05:00',
      at_label: '23 Nov 2026 · 14:05',
      user_code: 'TP9001',
      user_name: 'Test Editor',
      action,
      subject,
      before,
      after,
      reason,
      reverted: false,
      revertible,
    });
    return logId;
  };

  const written = (message: string, id: number | null) => {
    fake.bump();
    return ok({ changed: true, message, log_id: id, state });
  };

  const needsOverride = (body: Raw): boolean => fake.flags.knockoutStarted && reasonOf(body).length < 5;
  const overrideConflict = () =>
    apiError('conflict', 'The knockout games have begun, so changing a league result can change who qualified. Give a reason to override; it is kept in the audit log.', 409, {
      reason: 'override_required',
      data: {},
    });
  const lockedConflict = () => apiError('conflict', 'The team picks are final: names, countries and logos can no longer change.', 409, { reason: 'teams_locked', data: {} });

  const editorOnly = (handler: (request: FakeRequest) => unknown) => (request: FakeRequest) => (canEdit ? handler(request) : forbidden('Only the approved tournament administrators can change the National League.'));

  server.get('/league', (request) => {
    const since = request.query.since;
    fake.sinces.push(since);
    const revision = state.revision as number;
    if (typeof since === 'string' && /^\d+$/.test(since) && Number(since) > 0 && Number(since) === revision) {
      return ok({ unchanged: true, revision });
    }
    return ok(state);
  });

  server.patch(
    '/league/matches/:id',
    editorOnly((request) => {
      const body = request.body as Raw;
      const found = matches(state).find((item) => item.id === Number(request.params.id));
      if (!found) return notFound();
      if (body.version !== found.version) {
        return apiError('stale', `${found.label} was changed by someone else a moment ago. The latest version is now on screen; check it and save again.`, 409, {
          reason: 'stale',
          data: { match_id: found.id },
        });
      }
      const keys = ['status', 'home_score', 'away_score', 'extra_time', 'home_penalties', 'away_penalties'];
      const resultChanged = keys.some((key) => body[key] !== found[key]);
      if (found.status === 'completed' && resultChanged && body.confirm_overwrite !== true) {
        return apiError('conflict', `${found.label} already has a confirmed result (${found.home_score}–${found.away_score}). Replace it?`, 409, {
          reason: 'confirm_overwrite',
          data: { current: { status: found.status, home_score: found.home_score, away_score: found.away_score } },
        });
      }
      if (found.stage === 'league' && resultChanged && needsOverride(body)) return overrideConflict();

      const before = Object.fromEntries(keys.map((key) => [key, found[key]]));
      const kickoff = body.kickoff_at === null || body.kickoff_at === undefined ? null : String(body.kickoff_at);
      Object.assign(found, {
        status: body.status,
        home_score: body.home_score,
        away_score: body.away_score,
        extra_time: body.extra_time,
        home_penalties: body.home_penalties,
        away_penalties: body.away_penalties,
        kickoff_at: kickoff,
        kickoff_label: kickoff === null ? null : `Set ${kickoff}`,
        venue: body.venue === '' ? null : body.venue,
        version: (found.version as number) + 1,
      });
      const after = Object.fromEntries(keys.map((key) => [key, found[key]]));
      const id = logWrite(fake.flags.knockoutStarted ? 'match.override' : 'match.update', `${found.label}`, before, after, reasonOf(body) || null);
      return written(`${found.label} saved.`, id);
    }),
    { idempotency: 'required' },
  );

  server.patch(
    '/league/teams/:id',
    editorOnly((request) => {
      const body = request.body as Raw;
      const found = teams(state).find((item) => item.id === Number(request.params.id));
      if (!found) return notFound();
      if (fake.flags.teamsLocked) return lockedConflict();
      const name = String(body.name ?? '').trim();
      if (name === '') return validationFailed({ name: ['Enter a team name.'] });
      const code = body.country_code === null || body.country_code === undefined ? null : String(body.country_code);
      if (code !== null && teams(state).some((item) => item.id !== found.id && item.country_code === code)) {
        return validationFailed({ country_code: ['That country already plays as another team.'] });
      }
      const before = { name: found.name, country_code: found.country_code };
      Object.assign(found, {
        name,
        country_code: code,
        country_name: code === null ? null : COUNTRIES[code],
        flag_url: code === null ? null : `https://portal.coracoraresorts.com/api/v1/league/flags/png/${code}`,
      });
      const id = logWrite('team.update', `Team ${found.code}`, before, { name, country_code: code });
      return written(`Team ${found.code} saved.`, id);
    }),
    { idempotency: 'required' },
  );

  server.post(
    '/league/teams/:id/logo',
    editorOnly((request) => {
      const found = teams(state).find((item) => item.id === Number(request.params.id));
      if (!found) return notFound();
      if (fake.flags.teamsLocked) return lockedConflict();
      fake.uploads.push({ path: request.path, parts: request.form ? [...request.form.keys()] : [] });
      found.logo_url = `https://portal.example.test/storage/league/logos/team-${found.code}.png`;
      const id = logWrite('team.logo', `Team ${found.code}`, { logo_path: null }, { logo_path: 'league/logos/x.png' });
      return written('Logo uploaded.', id);
    }),
    { idempotency: 'required' },
  );

  server.delete(
    '/league/teams/:id/logo',
    editorOnly((request) => {
      const found = teams(state).find((item) => item.id === Number(request.params.id));
      if (!found) return notFound();
      if (fake.flags.teamsLocked) return lockedConflict();
      found.logo_url = null;
      const id = logWrite('team.logo_removed', `Team ${found.code}`, { logo_path: 'league/logos/x.png' }, { logo_path: null });
      return written('Logo removed.', id);
    }),
    { idempotency: 'required' },
  );

  server.post(
    '/league/trophy',
    editorOnly((request) => {
      fake.uploads.push({ path: request.path, parts: request.form ? [...request.form.keys()] : [] });
      tournament(state).trophy_url = 'https://portal.example.test/storage/league/trophy-new.png';
      const id = logWrite('settings.trophy', 'Trophy photo', { trophy_image_path: null }, { trophy_image_path: 'league/trophy.png' });
      return written('Trophy photo uploaded.', id);
    }),
    { idempotency: 'required' },
  );

  server.delete(
    '/league/trophy',
    editorOnly(() => {
      tournament(state).trophy_url = null;
      const id = logWrite('settings.trophy_removed', 'Trophy photo', { trophy_image_path: 'league/trophy.png' }, { trophy_image_path: null });
      return written('Trophy photo removed.', id);
    }),
    { idempotency: 'required' },
  );

  server.patch(
    '/league/settings',
    editorOnly((request) => {
      const body = request.body as Raw;
      if (needsOverride(body)) return overrideConflict();
      const before = tournament(state).tiebreak_order;
      tournament(state).tiebreak_order = body.tiebreak_order;
      const id = logWrite('settings.tiebreaks', 'Tie-breakers', { tiebreak_order: before }, { tiebreak_order: body.tiebreak_order }, reasonOf(body) || null);
      return written('Tie-breakers saved.', id);
    }),
    { idempotency: 'required' },
  );

  server.post(
    '/league/ties',
    editorOnly((request) => {
      const body = request.body as Raw;
      const order = (body.order as number[]) ?? [];
      const known = (state.raw_ties as Raw[]).find((tie) => {
        const ids = tie.team_ids as number[];
        return ids.length === order.length && ids.every((id) => order.includes(id));
      });
      if (!known) return validationFailed({ order: ['Those teams are not level in the table right now.'] });
      if (needsOverride(body)) return overrideConflict();
      known.team_ids = order;
      const id = logWrite('tie.resolve', 'Tied teams', [], [{ order }], reasonOf(body) || null);
      return written('Tie order approved.', id);
    }),
    { idempotency: 'required' },
  );

  server.post(
    '/league/reseed',
    editorOnly((request) => {
      const body = request.body as Raw;
      if (body.confirm !== true) return validationFailed({ confirm: ['Confirm the reseed.'] });
      if (String(body.reason ?? '').trim().length < 5) return validationFailed({ reason: ['Give a reason of at least 5 characters.'] });
      if (!fake.flags.leagueComplete) {
        return apiError('conflict', 'Finish all 15 league matches before seeding the knockout.', 409, { reason: 'not_ready', data: {} });
      }
      const id = logWrite('knockout.reseed', 'Knockout games', { final: { home_team_id: null } }, { final: { home_team_id: 1 } }, String(body.reason));
      return written('Knockout seeded from the final table.', id);
    }),
    { idempotency: 'required' },
  );

  server.get('/league/audit', editorOnly(() => ok(fake.audit)));

  server.post(
    '/league/audit/:id/revert',
    editorOnly((request) => {
      const body = request.body as Raw;
      const entry = fake.audit.find((item) => item.id === Number(request.params.id));
      if (!entry) return notFound();
      if (entry.reverted === true) return apiError('conflict', 'That change was already undone.', 409, { reason: 'already_reverted', data: {} });
      if (entry.revertible !== true) return apiError('conflict', 'That kind of change cannot be undone from here.', 409, { reason: 'not_revertible', data: {} });
      if (fake.flags.knockoutStarted && ['match.update', 'match.override'].includes(String(entry.action)) && reasonOf(body).length < 5) return overrideConflict();
      entry.reverted = true;
      entry.revertible = false;
      const id = logWrite('match.revert', String(entry.subject ?? ''), entry.after, entry.before, reasonOf(body) || null, false);
      return written('Change undone.', id);
    }),
    { idempotency: 'required' },
  );

  return fake;
}

/** One entry of the change log, as `GET /league/audit` sends it. */
export function auditEntry(id: number, overrides: Raw = {}): Raw {
  return {
    id,
    at: '2026-11-22T14:05:00+05:00',
    at_label: '22 Nov 2026 · 14:05',
    user_code: 'TP9002',
    user_name: 'Test Scorer',
    action: 'match.update',
    subject: 'Match 01 · Team A v Team B',
    before: { status: 'upcoming', home_score: null, away_score: null },
    after: { status: 'completed', home_score: 2, away_score: 1 },
    reason: null,
    reverted: false,
    revertible: true,
    ...overrides,
  };
}
