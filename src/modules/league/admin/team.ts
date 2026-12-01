/**
 * The team sheet's rules (task D-APP-07, NL-06): which countries a team may pick, what a team is called when it picks one,
 * and the body of `PATCH /league/teams/{id}`. Pure functions: `team.test.ts`.
 */
import type { LeagueState, LeagueTeam } from '../schemas';

export interface CountryOption {
  code: string;
  name: string;
  /** The letter of the other team that already plays as this country; null when it is free. A country plays as one team. */
  takenBy: string | null;
}

/** The countries the picker offers, in the order of the state, each marked with the team that already has it. */
export function countryOptions(state: Pick<LeagueState, 'countries' | 'teams'>, teamId: number): CountryOption[] {
  return Object.entries(state.countries ?? {}).map(([code, name]) => {
    const holder = state.teams.find((team) => team.id !== teamId && team.country_code === code);
    return { code, name, takenBy: holder ? holder.code : null };
  });
}

/** "Team A": what a team is called until an editor names it. */
export function defaultTeamName(team: Pick<LeagueTeam, 'code'>): string {
  return `Team ${team.code}`;
}

/**
 * The name a team gets when its country is picked. Picking a country names the team after it, unless an editor has typed a
 * name of their own: a name counts as "not typed" when it is empty, the drawn "Team A", the name of the country the team had,
 * or the name the last pick gave it (`autoName`). With no country the team goes back to "Team A".
 */
export function nameAfterCountryPick(args: {
  team: Pick<LeagueTeam, 'code' | 'country_name'>;
  currentName: string;
  nextCountry: string;
  countries: Readonly<Record<string, string>> | null;
  /** The name the previous pick gave, if the editor has picked in this sheet before. */
  autoName: string | null;
}): string {
  const current = args.currentName.trim();
  const untouched =
    current === '' || current === defaultTeamName(args.team) || current === (args.team.country_name ?? '') || current === args.autoName;
  if (!untouched) return args.currentName;
  if (args.nextCountry === '') return defaultTeamName(args.team);
  return args.countries?.[args.nextCountry] ?? (current || defaultTeamName(args.team));
}

/** The body of the save: the name with its spaces collapsed, and `null` for "no country". */
export function teamPatch(values: { name: string; country_code: string }): { name: string; country_code: string | null } {
  return { name: values.name.replace(/\s+/g, ' ').trim(), country_code: values.country_code === '' ? null : values.country_code };
}

/** True when the sheet's values differ from what the team has now. */
export function teamChanged(team: Pick<LeagueTeam, 'name' | 'country_code'>, values: { name: string; country_code: string }): boolean {
  return values.name.trim() !== team.name || values.country_code !== (team.country_code ?? '');
}
