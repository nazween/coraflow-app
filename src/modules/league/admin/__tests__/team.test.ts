import { countryOptions, defaultTeamName, nameAfterCountryPick, teamChanged, teamPatch } from '../team';

const countries = { mv: 'Maldives', lk: 'Sri Lanka', in: 'India' };
const teams = [
  { id: 1, code: 'A', country_code: 'mv' },
  { id: 2, code: 'B', country_code: 'lk' },
  { id: 3, code: 'C', country_code: null },
] as never;

describe('countryOptions', () => {
  it('lists every country and marks the ones another team plays as', () => {
    expect(countryOptions({ countries, teams }, 3)).toEqual([
      { code: 'mv', name: 'Maldives', takenBy: 'A' },
      { code: 'lk', name: 'Sri Lanka', takenBy: 'B' },
      { code: 'in', name: 'India', takenBy: null },
    ]);
  });

  it('does not mark the team that holds the country itself', () => {
    expect(countryOptions({ countries, teams }, 1)[0]).toEqual({ code: 'mv', name: 'Maldives', takenBy: null });
  });

  it('is empty for a state with no country list (a person who is not an editor)', () => {
    expect(countryOptions({ countries: null, teams }, 1)).toEqual([]);
  });
});

describe('nameAfterCountryPick', () => {
  const team = { code: 'C', country_name: null };

  it('names an untouched team after the country', () => {
    expect(nameAfterCountryPick({ team, currentName: 'Team C', nextCountry: 'in', countries, autoName: null })).toBe('India');
    expect(nameAfterCountryPick({ team, currentName: '  ', nextCountry: 'in', countries, autoName: null })).toBe('India');
  });

  it('keeps a name the editor typed', () => {
    expect(nameAfterCountryPick({ team, currentName: 'Blue Sharks', nextCountry: 'in', countries, autoName: null })).toBe('Blue Sharks');
  });

  it('follows the country again while the name is the one the last pick gave', () => {
    expect(nameAfterCountryPick({ team, currentName: 'India', nextCountry: 'lk', countries, autoName: 'India' })).toBe('Sri Lanka');
  });

  it('follows the country when the name is the name of the old country of the team', () => {
    const old = { code: 'A', country_name: 'Maldives' };
    expect(nameAfterCountryPick({ team: old, currentName: 'Maldives', nextCountry: 'in', countries, autoName: null })).toBe('India');
  });

  it('goes back to the drawn name when the country is cleared', () => {
    expect(nameAfterCountryPick({ team, currentName: 'India', nextCountry: '', countries, autoName: 'India' })).toBe('Team C');
    expect(defaultTeamName(team)).toBe('Team C');
  });
});

describe('teamPatch and teamChanged', () => {
  it('collapses the spaces of the name and sends null for no country', () => {
    expect(teamPatch({ name: '  Blue   Sharks ', country_code: '' })).toEqual({ name: 'Blue Sharks', country_code: null });
    expect(teamPatch({ name: 'India', country_code: 'in' })).toEqual({ name: 'India', country_code: 'in' });
  });

  it('sees a change in the name or the country', () => {
    const team = { name: 'Team C', country_code: null };
    expect(teamChanged(team, { name: 'Team C', country_code: '' })).toBe(false);
    expect(teamChanged(team, { name: 'India', country_code: '' })).toBe(true);
    expect(teamChanged(team, { name: 'Team C', country_code: 'in' })).toBe(true);
  });
});
