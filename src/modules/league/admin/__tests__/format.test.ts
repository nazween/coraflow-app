import { parseLeagueState } from '../../schemas';
import { teamIndex } from '../../state';
import { leagueState } from '../../testing/fixtures';
import { actionLabel, diffLines, formatValue, revertQuestion, tiebreakLabel, whoLine, type DiffContext } from '../format';

const teams = teamIndex(parseLeagueState(leagueState()));
const context: DiffContext = { teams, countries: { mv: 'Maldives', lk: 'Sri Lanka' } };

describe('actionLabel', () => {
  it('uses the words of the website', () => {
    expect(actionLabel('match.update')).toBe('Match updated');
    expect(actionLabel('match.override')).toBe('Result overridden');
    expect(actionLabel('settings.tiebreaks')).toBe('Tie-breakers changed');
    expect(actionLabel('knockout.reseed')).toBe('Knockout reseeded');
  });

  it('makes an action it does not know readable', () => {
    expect(actionLabel('some.new_action')).toBe('Some new action');
    expect(actionLabel('')).toBe('Change');
  });
});

describe('tiebreakLabel and whoLine', () => {
  it('names the four tie-breakers', () => {
    expect(tiebreakLabel('goal_difference')).toBe('Goal difference');
    expect(tiebreakLabel('head_to_head')).toBe('Head-to-head (two teams level)');
    expect(tiebreakLabel('luck')).toBe('luck');
  });

  it('puts the name and the code together, and the system alone', () => {
    expect(whoLine({ user_name: 'Test Scorer', user_code: 'TP9002' })).toBe('Test Scorer · TP9002');
    expect(whoLine({ user_name: 'System', user_code: null })).toBe('System');
    expect(whoLine({ user_name: null, user_code: null })).toBe('Someone');
  });
});

describe('formatValue', () => {
  it('says nothing as a dash', () => {
    expect(formatValue('venue', null, context)).toBe('–');
    expect(formatValue('venue', '', context)).toBe('–');
  });

  it('names a team, a country and a status', () => {
    expect(formatValue('winner_team_id', 1, context)).toBe('Team A');
    expect(formatValue('sf_home', '2', context)).toBe('Team B');
    expect(formatValue('home_team_id', 99, context)).toBe('99');
    expect(formatValue('country_code', 'lk', context)).toBe('Sri Lanka');
    expect(formatValue('country_code', 'xx', context)).toBe('XX');
    expect(formatValue('status', 'completed', context)).toBe('Full time');
    expect(formatValue('status', 'upcoming', context)).toBe('Scheduled');
  });

  it('says yes or no for extra time and reads the kick-off as one line', () => {
    expect(formatValue('extra_time', true, context)).toBe('yes');
    expect(formatValue('extra_time', false, context)).toBe('no');
    expect(formatValue('kickoff_at', '2026-11-23T18:00', context)).toBe('2026-11-23 18:00');
  });

  it('writes a list of tie-breakers or teams with arrows between', () => {
    expect(formatValue('tiebreak_order', ['wins', 'goal_difference'], context)).toBe('Most wins > Goal difference');
    expect(formatValue('order', [2, 1], context)).toBe('Team B > Team A');
  });
});

describe('diffLines', () => {
  it('lists the fields that changed, in the order they were recorded', () => {
    const lines = diffLines(
      {
        before: { status: 'upcoming', home_score: null, away_score: null, venue: 'Test Ground' },
        after: { status: 'completed', home_score: 2, away_score: 1, venue: 'Test Ground' },
      },
      context,
    );
    expect(lines).toEqual([
      { label: 'Status', before: 'Scheduled', after: 'Full time' },
      { label: 'Home goals', before: '–', after: '2' },
      { label: 'Away goals', before: '–', after: '1' },
    ]);
  });

  it('reads a team change by name', () => {
    const lines = diffLines({ before: { name: 'Team C', country_code: null }, after: { name: 'Sri Lanka', country_code: 'lk' } }, context);
    expect(lines).toEqual([
      { label: 'Name', before: 'Team C', after: 'Sri Lanka' },
      { label: 'Country', before: '–', after: 'Sri Lanka' },
    ]);
  });

  it('reads a tie as an order of teams', () => {
    const lines = diffLines({ before: [], after: [{ order: [2, 1] }] }, context);
    expect(lines).toEqual([{ label: 'Order', before: '–', after: 'Team B > Team A' }]);
  });

  it('reads the seats of a reseed', () => {
    const lines = diffLines(
      { before: { semifinal: { home_team_id: null, away_team_id: null }, final: { home_team_id: null } }, after: { semifinal: { home_team_id: 2, away_team_id: 3 }, final: { home_team_id: 1 } } },
      context,
    );
    expect(lines).toEqual([
      { label: 'Semi home team', before: '–', after: 'Team B' },
      { label: 'Semi away team', before: '–', after: 'Team C' },
      { label: 'Final home team', before: '–', after: 'Team A' },
    ]);
  });

  it('says nothing for an entry that recorded nothing', () => {
    expect(diffLines({ before: null, after: null }, context)).toEqual([]);
    expect(diffLines({ before: undefined, after: 'text' }, context)).toEqual([]);
  });
});

describe('revertQuestion', () => {
  it('says what goes back to what, by whom and when', () => {
    expect(revertQuestion({ subject: 'Match 01 · Team A v Team B', user_name: 'Test Scorer', at_label: '22 Nov 2026 · 14:05' })).toBe(
      'Match 01 · Team A v Team B goes back to how it was before Test Scorer changed it on 22 Nov 2026 · 14:05.',
    );
  });

  it('copes with a missing subject, name or time', () => {
    expect(revertQuestion({ subject: null, user_name: null, at_label: null })).toBe('This change goes back to how it was before someone changed it.');
  });
});
