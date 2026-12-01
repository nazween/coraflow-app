import { CHAMPION_TROPHY_KEY, TROPHY_KEY, buildPoster, isPosterType } from '../posterModel';
import { parseLeagueState, type LeagueState } from '../schemas';
import { leagueState, team } from '../testing/fixtures';

const parse = (options: Parameters<typeof leagueState>[0] = {}): LeagueState => parseLeagueState(leagueState(options));
/** 23 November 2026, 10:00 in Maldives. */
const NOW = Date.UTC(2026, 10, 23, 5, 0);

describe('isPosterType', () => {
  it('knows the two posters', () => {
    expect(isPosterType('fixtures')).toBe(true);
    expect(isPosterType('knockout')).toBe(true);
    expect(['Fixtures', 'results', '', undefined, null, 7].some(isPosterType)).toBe(false);
  });
});

describe('the fixtures poster', () => {
  const state = parse({ results: { 1: [2, 1], 2: [0, 0] }, live: { 3: [1, 0] }, statuses: { 4: 'postponed', 5: 'cancelled' } });
  const poster = buildPoster(state, 'fixtures', NOW);

  it('names itself: title, heading, date, intro and file', () => {
    expect(poster).toMatchObject({
      type: 'fixtures',
      title: 'Match fixtures',
      heading: 'Test National League 2026',
      updated: 'Updated 23 Nov 2026',
      fileName: 'national-league-fixtures.png',
    });
    expect(poster.intro).toBe('6 teams · single round robin · 15 league matches · win 3, draw 1, loss 0');
    expect(poster.summary).toBe('Test National League 2026 poster: 15 league matches');
  });

  it('lists the 15 league matches in order, and no knockout parts', () => {
    expect(poster.fixtures).toHaveLength(15);
    expect(poster.fixtures.map((m) => m.label).slice(0, 3)).toEqual(['MATCH 01', 'MATCH 02', 'MATCH 03']);
    expect(poster.places).toEqual([]);
    expect(poster.semifinal).toBeNull();
    expect(poster.final).toBeNull();
  });

  it('writes the score, the status word and the date of each match', () => {
    const [first, second, third, fourth, fifth, sixth] = poster.fixtures;
    expect(first).toMatchObject({ score: '2 – 1', homeScore: '2', awayScore: '1', status: 'FT', when: 'Mon 23 Nov · 18:00', winner: 'home' });
    expect(second).toMatchObject({ score: '0 – 0', status: 'FT', winner: null });
    expect(third).toMatchObject({ score: '1 – 0', status: 'LIVE', winner: null });
    expect(fourth).toMatchObject({ score: null, status: 'POSTPONED', homeScore: '', awayScore: '' });
    expect(fifth).toMatchObject({ status: 'CANCELLED' });
    expect(sixth).toMatchObject({ status: '', score: null });
  });

  it('names the sides', () => {
    expect(poster.fixtures[0].home).toMatchObject({ name: 'Team A', imageKey: 'match-101-home' });
    expect(poster.fixtures[0].away).toMatchObject({ name: 'Team B', imageKey: 'match-101-away' });
  });

  it('lists every picture it loads once: the trophy and one flag for each side of each match', () => {
    expect(poster.imageKeys).toHaveLength(1 + 15 * 2);
    expect(new Set(poster.imageKeys).size).toBe(poster.imageKeys.length);
    expect(poster.imageKeys).toContain(TROPHY_KEY);
    expect(poster.imageKeys).not.toContain(CHAMPION_TROPHY_KEY);
    expect(poster.trophyUri).toBe('https://portal.example.test/storage/league/trophy.png');
  });

  it('waits for no flag of a team that has none, and for no trophy that is not there', () => {
    const noFlag = parse({ trophy: null, teams: [team(1, { country_code: null, flag_url: null }), ...[2, 3, 4, 5, 6].map((n) => team(n))] });
    const built = buildPoster(noFlag, 'fixtures', NOW);
    expect(built.trophyUri).toBeNull();
    expect(built.imageKeys).not.toContain(TROPHY_KEY);
    // Team A plays in matches 1, 4, 7, 10 and 13: five sides with no flag.
    expect(built.imageKeys).toHaveLength(30 - 5);
    expect(built.fixtures[0].home.imageKey).toBeNull();
    expect(built.fixtures[0].away.imageKey).toBe('match-101-away');
  });
});

describe('the knockout poster', () => {
  it('shows the places as placeholders until a league match is played', () => {
    const poster = buildPoster(parse(), 'knockout', NOW);
    expect(poster).toMatchObject({ type: 'knockout', title: 'Knockout stage', fileName: 'national-league-knockout.png' });
    expect(poster.intro).toBe('League qualification · provisional');
    expect(poster.places.map((p) => p.name)).toEqual(['1st place', '2nd place', '3rd place']);
    expect(poster.places.map((p) => p.team)).toEqual([null, null, null]);
    expect(poster.places.map((p) => p.note)).toEqual(['Direct to the Grand Final', 'Semifinal', 'Semifinal']);
    expect(poster.fixtures).toEqual([]);
  });

  it('names the three places with their points once the league has started, and drops "provisional" when it is over', () => {
    const results = Object.fromEntries(Array.from({ length: 15 }, (_, index) => [index + 1, [1, 0] as const]));
    const started = buildPoster(parse({ results: { 1: [2, 1] } }), 'knockout', NOW);
    expect(started.places[0]).toMatchObject({ name: 'Team A', note: 'Direct to the Grand Final · 3 pts', imageKey: 'place-1' });
    expect(started.intro).toBe('League qualification · provisional');
    expect(buildPoster(parse({ results }), 'knockout', NOW).intro).toBe('League qualification');
  });

  it('draws the semifinal and the final, with the score, the winner and how it was decided', () => {
    const state = parse({
      results: { 1: [2, 1] },
      knockout: {
        semifinal: { teams: [2, 3], score: [1, 1], extraTime: true, penalties: [4, 3] },
        final: { teams: [1, 2], status: 'live', score: [0, 0] },
      },
    });
    const poster = buildPoster(state, 'knockout', NOW);

    expect(poster.semifinal).toMatchObject({
      label: 'SEMIFINAL',
      score: '1 – 1',
      homeScore: '1 (4)',
      awayScore: '1 (3)',
      decided: 'Pens 4–3',
      winner: 'home',
      status: 'FT',
    });
    expect(poster.semifinal?.home.name).toBe('Team B');
    expect(poster.final).toMatchObject({ label: 'GRAND FINAL', status: 'LIVE', score: '0 – 0', winner: null });
  });

  it('shows the placeholders for a knockout match with no teams yet', () => {
    const poster = buildPoster(parse(), 'knockout', NOW);
    expect(poster.semifinal?.home).toMatchObject({ name: '2nd place', team: null, imageKey: null });
    expect(poster.final?.away).toMatchObject({ name: 'Semifinal winner', team: null });
    expect(poster.semifinal?.when).toBe('Date to be announced');
  });

  it('says who is champion, or that nobody is yet', () => {
    expect(buildPoster(parse(), 'knockout', NOW).champion).toMatchObject({ team: null, name: 'To be crowned', imageKey: null });
    const crowned = buildPoster(parse({ champion: 3 }), 'knockout', NOW);
    expect(crowned.champion).toMatchObject({ name: 'Team C', imageKey: 'champion' });
    expect(crowned.summary).toBe('Test National League 2026 poster: the knockout stage, champion Team C');
  });

  it('lists the trophy twice (header and champion box), and each flag it loads', () => {
    const state = parse({
      results: { 1: [2, 1] },
      champion: 3,
      knockout: { semifinal: { teams: [2, 3], score: [1, 0] }, final: { teams: [1, 3], score: [0, 1] } },
    });
    const poster = buildPoster(state, 'knockout', NOW);
    expect(poster.imageKeys).toEqual(
      expect.arrayContaining([TROPHY_KEY, CHAMPION_TROPHY_KEY, 'place-1', 'place-2', 'place-3', 'champion', 'match-116-home', 'match-117-away']),
    );
    expect(new Set(poster.imageKeys).size).toBe(poster.imageKeys.length);
  });

  it('has no trophy keys when there is no trophy picture', () => {
    const poster = buildPoster(parse({ trophy: null }), 'knockout', NOW);
    expect(poster.imageKeys).not.toContain(TROPHY_KEY);
    expect(poster.imageKeys).not.toContain(CHAMPION_TROPHY_KEY);
  });
});

describe('imageSignature', () => {
  it('names each picture with its address, so a new flag or trophy changes it and a new score does not', () => {
    const base = buildPoster(parse(), 'fixtures', NOW);
    expect(base.imageSignature.split('\n')).toHaveLength(base.imageKeys.length);
    expect(base.imageSignature).toContain(`${TROPHY_KEY}=https://portal.example.test/storage/league/trophy.png`);

    expect(buildPoster(parse({ results: { 1: [3, 0] } }), 'fixtures', NOW).imageSignature).toBe(base.imageSignature);

    const teams = [1, 2, 3, 4, 5, 6].map((n) => (n === 1 ? team(1, { flag_url: 'https://portal.example.test/api/v1/flags/np' }) : team(n)));
    expect(buildPoster(parse({ teams }), 'fixtures', NOW).imageSignature).not.toBe(base.imageSignature);
    expect(buildPoster(parse({ trophy: 'https://portal.example.test/storage/league/new.png' }), 'fixtures', NOW).imageSignature).not.toBe(
      base.imageSignature,
    );
  });
});
