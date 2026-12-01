import { parseLeagueState, type LeagueMatch, type LeagueState } from '../schemas';
import {
  NO_DATE_HEADING,
  STATUS_LOOK,
  championOf,
  codeLabel,
  dayKey,
  decidedLine,
  decidedShort,
  fixturesOf,
  groupByDay,
  hasScore,
  headline,
  knockoutOf,
  leaderOf,
  matchStatus,
  ordinal,
  posLabel,
  progressLine,
  resultsOf,
  scoreLabel,
  scoreText,
  seedLabel,
  sideName,
  sideScoreText,
  sideTeam,
  signed,
  standingLabel,
  standingRows,
  teamIndex,
  whenText,
  zoneText,
} from '../state';
import { leagueState } from '../testing/fixtures';

const parse = (options: Parameters<typeof leagueState>[0] = {}): LeagueState => parseLeagueState(leagueState(options));
const matchOf = (state: LeagueState, no: number): LeagueMatch => state.matches.find((m) => m.no === no) as LeagueMatch;

describe('match status', () => {
  it.each([
    ['upcoming', 'Scheduled'],
    ['live', 'Live'],
    ['completed', 'Full time'],
    ['postponed', 'Postponed'],
    ['cancelled', 'Cancelled'],
  ])('says "%s" with the word %s, an icon and a tone, never a colour alone', (status, label) => {
    const look = STATUS_LOOK[matchStatus({ status })];
    expect(look.label).toBe(label);
    expect(look.icon).toBeTruthy();
    expect(look.tone).toBeTruthy();
  });

  it('reads a word it does not know as upcoming', () => {
    expect(matchStatus({ status: 'abandoned' })).toBe('upcoming');
    expect(matchStatus({ status: '' })).toBe('upcoming');
  });
});

describe('sides and names', () => {
  const state = parse({ knockout: { semifinal: { teams: [2, 3] } } });
  const teams = teamIndex(state);

  it('names a team by its name', () => {
    expect(sideName(matchOf(state, 1), 'home', teams)).toBe('Team A');
    expect(sideTeam(matchOf(state, 1), 'away', teams)?.code).toBe('B');
  });

  it('uses the server placeholder for a side that is not decided, and "To be decided" when there is none', () => {
    const final = matchOf(state, 17);
    expect(sideName(final, 'home', teams)).toBe('1st place');
    expect(sideName(final, 'away', teams)).toBe('Semifinal winner');
    expect(sideTeam(final, 'home', teams)).toBeNull();
    expect(sideName({ ...final, home_placeholder: null }, 'home', teams)).toBe('To be decided');
  });

  it('falls back to "Team <code>" for a team with no name', () => {
    const nameless = parse({ teams: [{ id: 1, code: 'A', name: '' }] });
    expect(sideName(matchOf(nameless, 1), 'home', teamIndex(nameless))).toBe('Team A');
  });

  it('shows the drawn letter under a team that now carries a country name, and nothing when the name already is the letter', () => {
    expect(codeLabel(teams.get(1) ?? null)).toBe('');
    expect(codeLabel({ ...(teams.get(1) as object), name: 'Maldives' } as never)).toBe('Team A');
    expect(codeLabel(null)).toBe('');
  });

  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
    ]);
    expect(ordinal(0)).toBe('–');
  });

  it('signs a goal difference', () => {
    expect([signed(3), signed(0), signed(-2)]).toEqual(['+3', '0', '-2']);
  });
});

describe('scores', () => {
  const state = parse({
    results: { 1: [2, 1], 2: [0, 0] },
    live: { 3: [1, 0] },
    knockout: {
      semifinal: { teams: [2, 3], score: [1, 1], extraTime: true, penalties: [4, 3] },
      final: { teams: [1, 2], score: [3, 2], extraTime: true },
    },
  });
  const teams = teamIndex(state);

  it('shows a score for a finished or a live match, and none before the match', () => {
    expect(hasScore(matchOf(state, 1))).toBe(true);
    expect(scoreText(matchOf(state, 1))).toBe('2 – 1');
    expect(scoreText(matchOf(state, 2))).toBe('0 – 0');
    expect(scoreText(matchOf(state, 3))).toBe('1 – 0');
    expect(hasScore(matchOf(state, 4))).toBe(false);
    expect(scoreText(matchOf(state, 4))).toBeNull();
  });

  it('does not show a score for a postponed or a cancelled match even if numbers are stored', () => {
    const cancelled = { ...matchOf(state, 1), status: 'cancelled' };
    expect(hasScore(cancelled)).toBe(false);
  });

  it('gives each screen reader label the teams, the score and the status: "Team A 2, Team B 1, full time"', () => {
    expect(scoreLabel(matchOf(state, 1), teams)).toBe('Team A 2, Team B 1, full time');
    expect(scoreLabel(matchOf(state, 3), teams)).toBe('Team E 1, Team F 0, live');
  });

  it('adds how a knockout match was decided', () => {
    expect(scoreLabel(matchOf(state, 16), teams)).toBe('Team B 1, Team C 1, full time, penalties 4 to 3');
    expect(scoreLabel(matchOf(state, 17), teams)).toBe('Team A 3, Team B 2, full time, after extra time');
  });

  it('says that a match with no score has none yet', () => {
    expect(scoreLabel(matchOf(state, 4), teams)).toBe('Team A versus Team C, no score yet, scheduled');
  });

  it('writes the short line under a score', () => {
    expect(decidedShort(matchOf(state, 1))).toBe('');
    expect(decidedShort(matchOf(state, 16))).toBe('Pens 4–3');
    expect(decidedShort(matchOf(state, 17))).toBe('After extra time');
    expect(decidedShort(matchOf(state, 3))).toBe('');
  });

  it('writes the full line for a finished knockout match, and none for a league match', () => {
    expect(decidedLine(matchOf(state, 16), teams)).toBe('Team B won 4–3 on penalties after extra time');
    expect(decidedLine(matchOf(state, 17), teams)).toBe('Team A won after extra time');
    expect(decidedLine(matchOf(state, 1), teams)).toBe('');
  });

  it('writes the penalty score of each side in brackets', () => {
    expect(sideScoreText(matchOf(state, 16), 'home')).toBe('1 (4)');
    expect(sideScoreText(matchOf(state, 16), 'away')).toBe('1 (3)');
    expect(sideScoreText(matchOf(state, 1), 'home')).toBe('2');
    expect(sideScoreText(matchOf(state, 4), 'home')).toBe('');
  });
});

describe('days', () => {
  it('reads the calendar day from the kick-off and never moves it', () => {
    expect(dayKey({ kickoff_at: '2026-11-23T23:30' } as LeagueMatch)).toBe('2026-11-23');
    expect(dayKey({ kickoff_at: null } as LeagueMatch)).toBeNull();
    expect(dayKey({ kickoff_at: 'soon' } as LeagueMatch)).toBeNull();
  });

  it('groups the matches by day in order, with a heading for each', () => {
    const state = parse();
    const groups = groupByDay(state.matches.filter((m) => m.stage === 'league'));
    expect(groups.map((g) => g.heading)).toEqual(['Mon, 23 Nov', 'Tue, 24 Nov', 'Wed, 25 Nov', 'Thu, 26 Nov', 'Fri, 27 Nov']);
    expect(groups.map((g) => g.matches.map((m) => m.no))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
      [10, 11, 12],
      [13, 14, 15],
    ]);
  });

  it('puts the newest day first for results, and the matches of a day newest first', () => {
    const state = parse({ results: { 1: [1, 0], 2: [1, 0], 4: [1, 0] } });
    const groups = groupByDay(resultsOf(state), 'desc');
    expect(groups.map((g) => g.heading)).toEqual(['Tue, 24 Nov', 'Mon, 23 Nov']);
    expect(groups[1].matches.map((m) => m.no)).toEqual([2, 1]);
  });

  it('puts the matches with no date in a last group, "Date to be announced", whichever way the days run', () => {
    const state = parse();
    const undated = state.matches.filter((m) => m.no === 16 || m.no === 1);
    for (const order of ['asc', 'desc'] as const) {
      const groups = groupByDay(undated, order);
      expect(groups.map((g) => g.heading)).toEqual(['Mon, 23 Nov', NO_DATE_HEADING]);
      expect(groups[1].matches.map((m) => m.no)).toEqual([16]);
    }
  });

  it('shows the kick-off as the server wrote it, or "Date to be announced"', () => {
    const state = parse();
    expect(whenText(matchOf(state, 1))).toBe('Mon 23 Nov · 18:00');
    expect(whenText(matchOf(state, 17))).toBe(NO_DATE_HEADING);
  });
});

describe('what each tab shows', () => {
  it('shows the matches still to play under Fixtures and the finished ones under Results', () => {
    const state = parse({ results: { 1: [1, 0], 2: [0, 0] }, live: { 3: [0, 0] }, statuses: { 4: 'postponed', 5: 'cancelled' } });
    expect(fixturesOf(state).map((m) => m.no)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(resultsOf(state).map((m) => m.no)).toEqual([1, 2]);
  });

  it('leaves a knockout match without teams to the Knockout tab, and lists it once its teams are known', () => {
    expect(fixturesOf(parse()).map((m) => m.stage)).not.toContain('semifinal');
    const set = parse({ knockout: { semifinal: { teams: [2, 3] } } });
    expect(fixturesOf(set).map((m) => m.no)).toContain(16);
    expect(fixturesOf(set).map((m) => m.no)).not.toContain(17);
  });

  it('finds the semifinal and the final', () => {
    const knockout = knockoutOf(parse());
    expect(knockout.semifinals.map((m) => m.no)).toEqual([16]);
    expect(knockout.final?.no).toBe(17);
    expect(knockoutOf(parse({ extra: { matches: [] } }))).toEqual({ semifinals: [], final: null });
  });

  it('says where a side of a knockout match comes from', () => {
    const open = parse();
    const teams = teamIndex(open);
    expect(seedLabel(matchOf(open, 16), 'home', open, teams)).toBe('Decided by the league');
    expect(seedLabel(matchOf(open, 17), 'away', open, teams)).toBe('Winner of the semifinal');

    const started = parse({ results: { 1: [3, 0], 2: [0, 1] } });
    expect(seedLabel(matchOf(started, 17), 'home', started, teamIndex(started))).toBe('Currently Team A (provisional)');

    const set = parse({ knockout: { semifinal: { teams: [2, 3] }, final: { teams: [1, 2] } } });
    expect(seedLabel(matchOf(set, 16), 'home', set, teamIndex(set))).toBe('2nd in the league');
    expect(seedLabel(matchOf(set, 16), 'away', set, teamIndex(set))).toBe('3rd in the league');
    expect(seedLabel(matchOf(set, 17), 'home', set, teamIndex(set))).toBe('1st in the league');
    expect(seedLabel(matchOf(set, 17), 'away', set, teamIndex(set))).toBe('Semifinal winner');
  });
});

describe('the table', () => {
  const state = parse({ results: { 1: [2, 1], 2: [1, 1], 3: [0, 3] } });
  const teams = teamIndex(state);

  it('lists the rows in table order', () => {
    expect(standingRows(state).map((r) => r.code)).toEqual(['F', 'A', 'C', 'D', 'B', 'E']);
  });

  it('shows the position, or the shared one with = once games have been played', () => {
    const rows = standingRows(state);
    expect(posLabel(rows[0], state)).toBe('1');
    expect(posLabel({ ...rows[2], tied: true, shared_pos: 2 }, state)).toBe('=2');
    const fresh = parse();
    expect(posLabel({ ...standingRows(fresh)[2], tied: true, shared_pos: 1 }, fresh)).toBe('3');
  });

  it('says what a place means for the knockout', () => {
    const rows = standingRows(state);
    expect([zoneText(rows[0]), zoneText(rows[1]), zoneText(rows[2]), zoneText(rows[3])]).toEqual([
      'Grand Final place',
      'Semifinal place',
      'Semifinal place',
      'Outside the knockout places',
    ]);
  });

  it('reads a row as one sentence for a screen reader', () => {
    const [leader] = standingRows(state);
    expect(standingLabel(leader, teams.get(leader.team_id) ?? null, state)).toBe(
      '1st, Team F, 3 points, played 1, won 1, drawn 0, lost 0, goals for 3, against 0, goal difference +3, grand final place',
    );
    const fresh = parse();
    const first = standingRows(fresh)[0];
    expect(standingLabel(first, teamIndex(fresh).get(first.team_id) ?? null, fresh)).toBe(
      '1st, Team A, 0 points, played 0, won 0, drawn 0, lost 0, goals for 0, against 0, goal difference 0',
    );
  });

  it('says "joint" for a team that shares a place', () => {
    const row = { ...standingRows(state)[1], tied: true, shared_pos: 2 };
    expect(standingLabel(row, teams.get(row.team_id) ?? null, state)).toMatch(/^joint 2nd, /);
  });
});

describe('the header', () => {
  it('names the leader while the league runs', () => {
    const state = parse({ results: { 1: [2, 1] } });
    const teams = teamIndex(state);
    expect(leaderOf(state, teams)?.code).toBe('A');
    expect(headline(state, teams)).toMatchObject({ kind: 'leader', team: { code: 'A' } });
  });

  it('names the champion once there is one, before the leader', () => {
    const state = parse({ results: { 1: [2, 1] }, champion: 3 });
    const teams = teamIndex(state);
    expect(championOf(state, teams)?.code).toBe('C');
    expect(headline(state, teams)).toMatchObject({ kind: 'champion', team: { code: 'C' } });
  });

  it('says there is no leader when teams are level, and when nothing has been played', () => {
    const level = parse({ results: { 1: [1, 1] }, tournament: { leader_team_id: null } });
    expect(headline(level, teamIndex(level)).kind).toBe('tied');
    const fresh = parse();
    expect(headline(fresh, teamIndex(fresh)).kind).toBe('none');
  });

  it('counts the matches played', () => {
    expect(progressLine(parse())).toBe('0 of 17 matches played');
    expect(progressLine(parse({ results: { 1: [1, 0], 2: [1, 0] } }))).toBe('2 of 17 matches played');
    expect(progressLine(parse({ tournament: { matches_total: 1, matches_completed: 1 } }))).toBe('1 of 1 match played');
  });
});
