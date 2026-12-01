import { parseLeagueAnswer, parseLeagueState } from '../schemas';
import { leagueState, team } from '../testing/fixtures';

describe('the state schema', () => {
  it('reads the full state the server sends', () => {
    const state = parseLeagueState(leagueState({ revision: 9, canEdit: true, results: { 1: [2, 1] }, champion: null }));

    expect(state.revision).toBe(9);
    expect(state.tournament).toMatchObject({
      name: 'Test National League 2026',
      stage_label: 'League stage',
      champion_team_id: null,
      matches_total: 17,
      matches_completed: 1,
      leader_team_id: 1,
    });
    expect(state.teams).toHaveLength(6);
    expect(state.teams[0]).toMatchObject({ id: 1, code: 'A', name: 'Team A', country_name: 'Maldives', logo_url: null });
    expect(state.matches).toHaveLength(17);
    expect(state.matches[0]).toMatchObject({
      id: 101,
      no: 1,
      label: 'Match 01',
      stage: 'league',
      status: 'completed',
      home_score: 2,
      away_score: 1,
      winner_team_id: 1,
      version: 1,
    });
    expect(state.standings[0]).toMatchObject({ team_id: 1, pos: 1, pts: 3, gd: 1, form: ['W'], zone: 'final' });
    expect(state.can_edit).toBe(true);
    expect(state.countries).toEqual({ mv: 'Maldives', lk: 'Sri Lanka' });
  });

  it('keeps a key it does not know, at the top and inside every object (the state comes straight from a server service)', () => {
    const raw = leagueState({ extra: { future_key: { a: 1 } }, tournament: { new_flag: true } });
    (raw.teams as Record<string, unknown>[])[0].motto = 'Test motto';
    (raw.matches as Record<string, unknown>[])[0].referee = 'Test Referee';

    const state = parseLeagueState(raw) as unknown as Record<string, unknown>;

    expect(state.future_key).toEqual({ a: 1 });
    expect((state.tournament as Record<string, unknown>).new_flag).toBe(true);
    expect(((state.teams as Record<string, unknown>[])[0]).motto).toBe('Test motto');
    expect(((state.matches as Record<string, unknown>[])[0]).referee).toBe('Test Referee');
  });

  it('gives a missing or null piece a plain default instead of failing the screen', () => {
    const state = parseLeagueState({
      revision: 2,
      tournament: { name: null },
      teams: [{ id: 1 }],
      matches: [{ id: 5, no: 1, status: 'upcoming', home_score: null, kickoff_at: undefined }],
      standings: [{ team_id: 1, code: 'A', form: null }],
    });

    expect(state.tournament).toMatchObject({
      name: '',
      stage_label: '',
      champion_team_id: null,
      trophy_url: null,
      league_complete: false,
      matches_total: 0,
      leader_team_id: null,
      tiebreak_order: [],
    });
    expect(state.teams[0]).toMatchObject({ id: 1, code: '', name: '', flag_url: null, logo_url: null });
    expect(state.matches[0]).toMatchObject({ home_team_id: null, home_score: null, kickoff_at: null, venue: null, extra_time: false, version: 0 });
    expect(state.standings[0]).toMatchObject({ p: 0, pts: 0, form: [], tied: false, zone: '' });
    expect(state.ties).toEqual([]);
    expect(state.raw_ties).toEqual([]);
    expect(state.can_edit).toBe(false);
    expect(state.countries).toBeNull();
  });

  it('treats a missing list as empty, so a half-built tournament shows an empty state', () => {
    const state = parseLeagueState({ revision: 1, tournament: {} });
    expect(state.teams).toEqual([]);
    expect(state.matches).toEqual([]);
    expect(state.standings).toEqual([]);
  });

  it('accepts numbers sent as digits and flags sent as 0 or 1', () => {
    const state = parseLeagueState({
      revision: '12',
      tournament: { name: 'Test', champion_team_id: '3', league_complete: 1, matches_total: '17' },
      teams: [{ id: '3', code: 'C' }],
      matches: [{ id: '8', no: '1', home_team_id: '3', home_score: '2', extra_time: 1, status: 'completed' }],
      standings: [],
      can_edit: 0,
    });

    expect(state.revision).toBe(12);
    expect(state.tournament.champion_team_id).toBe(3);
    expect(state.tournament.league_complete).toBe(true);
    expect(state.tournament.matches_total).toBe(17);
    expect(state.teams[0].id).toBe(3);
    expect(state.matches[0]).toMatchObject({ id: 8, no: 1, home_team_id: 3, home_score: 2, extra_time: true });
    expect(state.can_edit).toBe(false);
  });

  it('keeps a score of 0 (a goalless draw is a score, not a missing one)', () => {
    const state = parseLeagueState(leagueState({ results: { 1: [0, 0] } }));
    expect(state.matches[0]).toMatchObject({ home_score: 0, away_score: 0, status: 'completed' });
  });

  it.each([
    ['no revision', { tournament: {}, teams: [], matches: [], standings: [] }],
    ['no tournament', { revision: 1, teams: [], matches: [], standings: [] }],
    ['a revision that is not a number', { revision: 'soon', tournament: {} }],
    ['a team without an id', { revision: 1, tournament: {}, teams: [{ code: 'A' }] }],
    ['a list that is not a list', { revision: 1, tournament: {}, matches: 'none' }],
    ['text instead of an object', 'hello'],
    ['null', null],
  ])('refuses an answer with %s', (_name, data) => {
    expect(() => parseLeagueState(data)).toThrow();
  });
});

describe('the answer to GET /league', () => {
  it('reads {unchanged: true, revision} as "nothing new"', () => {
    expect(parseLeagueAnswer({ unchanged: true, revision: 7 })).toEqual({ unchanged: true, revision: 7 });
    expect(parseLeagueAnswer({ unchanged: true, revision: '7' })).toEqual({ unchanged: true, revision: 7 });
  });

  it('reads the full state otherwise', () => {
    const answer = parseLeagueAnswer(leagueState({ revision: 3 }));
    expect(answer.unchanged).toBe(false);
    if (!answer.unchanged) expect(answer.state.revision).toBe(3);
  });

  it('does not take "unchanged: false" for the state of nothing', () => {
    expect(() => parseLeagueAnswer({ unchanged: false })).toThrow();
  });

  it('refuses {unchanged: true} with no revision', () => {
    expect(() => parseLeagueAnswer({ unchanged: true })).toThrow();
  });

  it('builds the teams of the fixtures consistently', () => {
    expect(team(2)).toMatchObject({ id: 2, code: 'B', country_code: 'lk' });
  });
});
