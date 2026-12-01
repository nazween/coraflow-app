import { api } from '@/lib/api';

import { leagueState } from '../../testing/fixtures';
import {
  fetchAudit,
  removeTeamLogo,
  removeTrophy,
  reseed,
  resolveTie,
  revertAudit,
  updateMatch,
  updateSettings,
  updateTeam,
  uploadTeamLogo,
  uploadTrophy,
  type MatchPatch,
} from '../api';
import { auditEntry } from '../testing/fakeLeague';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn(), upload: jest.fn() } };
});

const verbs = api as unknown as Record<'get' | 'post' | 'patch' | 'delete' | 'upload', jest.Mock>;
const written = (message = 'Saved.') => ({ data: { changed: true, message, log_id: 5, state: leagueState({ revision: 9, canEdit: true }) }, meta: {} });

beforeEach(() => {
  for (const verb of Object.values(verbs)) verb.mockReset();
});

const patch: MatchPatch = {
  status: 'completed',
  home_score: 2,
  away_score: 1,
  extra_time: false,
  home_penalties: null,
  away_penalties: null,
  kickoff_at: '2026-11-23T18:00',
  venue: 'Test Ground',
  version: 3,
};

describe('the writes: paths, verbs and bodies', () => {
  it('PATCH /league/matches/{id} with the whole body, and answers with the new state', async () => {
    verbs.patch.mockResolvedValue(written('Match 01 saved.'));
    const answer = await updateMatch(101, { ...patch, confirm_overwrite: true, override_reason: 'Referee report' });
    expect(verbs.patch).toHaveBeenCalledWith('/league/matches/101', { ...patch, confirm_overwrite: true, override_reason: 'Referee report' });
    expect(answer.message).toBe('Match 01 saved.');
    expect(answer.state?.revision).toBe(9);
  });

  it('PATCH /league/teams/{id} with the name and the country (null for none)', async () => {
    verbs.patch.mockResolvedValue(written());
    await updateTeam(3, { name: 'India', country_code: 'in' });
    expect(verbs.patch).toHaveBeenCalledWith('/league/teams/3', { name: 'India', country_code: 'in' });
    await updateTeam(3, { name: 'Team C', country_code: null });
    expect(verbs.patch).toHaveBeenLastCalledWith('/league/teams/3', { name: 'Team C', country_code: null });
  });

  it('uploads a logo and the trophy as multipart, and removes them with DELETE', async () => {
    const form = new FormData();
    verbs.upload.mockResolvedValue(written());
    verbs.delete.mockResolvedValue(written());

    await uploadTeamLogo(4, form);
    expect(verbs.upload).toHaveBeenLastCalledWith('/league/teams/4/logo', form);
    await uploadTrophy(form);
    expect(verbs.upload).toHaveBeenLastCalledWith('/league/trophy', form);
    await removeTeamLogo(4);
    expect(verbs.delete).toHaveBeenLastCalledWith('/league/teams/4/logo');
    await removeTrophy();
    expect(verbs.delete).toHaveBeenLastCalledWith('/league/trophy');
  });

  it('PATCH /league/settings with the order, and the reason only when there is one', async () => {
    verbs.patch.mockResolvedValue(written());
    await updateSettings(['wins', 'goal_difference', 'goals_for', 'head_to_head']);
    expect(verbs.patch).toHaveBeenLastCalledWith('/league/settings', { tiebreak_order: ['wins', 'goal_difference', 'goals_for', 'head_to_head'] });
    await updateSettings(['goal_difference', 'goals_for', 'wins', 'head_to_head'], 'Referee report');
    expect(verbs.patch).toHaveBeenLastCalledWith('/league/settings', {
      tiebreak_order: ['goal_difference', 'goals_for', 'wins', 'head_to_head'],
      override_reason: 'Referee report',
    });
  });

  it('POST /league/ties with the team ids, best first', async () => {
    verbs.post.mockResolvedValue(written());
    await resolveTie([3, 1, 2]);
    expect(verbs.post).toHaveBeenLastCalledWith('/league/ties', { order: [3, 1, 2] });
    await resolveTie([3, 1], 'Drawn by the committee');
    expect(verbs.post).toHaveBeenLastCalledWith('/league/ties', { order: [3, 1], override_reason: 'Drawn by the committee' });
  });

  it('POST /league/reseed with confirm true and the reason', async () => {
    verbs.post.mockResolvedValue(written());
    await reseed('Final table checked');
    expect(verbs.post).toHaveBeenCalledWith('/league/reseed', { confirm: true, reason: 'Final table checked' });
  });

  it('POST /league/audit/{id}/revert with an empty body, or the reason', async () => {
    verbs.post.mockResolvedValue(written('Change undone.'));
    await revertAudit(108);
    expect(verbs.post).toHaveBeenLastCalledWith('/league/audit/108/revert', {});
    await revertAudit(108, 'Wrong match');
    expect(verbs.post).toHaveBeenLastCalledWith('/league/audit/108/revert', { override_reason: 'Wrong match' });
  });

  it('does not take an answer that is not the contract', async () => {
    verbs.patch.mockResolvedValue({ data: { changed: true, state: { revision: 1 } }, meta: {} });
    await expect(updateMatch(101, patch)).rejects.toThrow();
  });
});

describe('fetchAudit', () => {
  it('GETs /league/audit and reads the entries', async () => {
    verbs.get.mockResolvedValue({ data: [auditEntry(2), auditEntry(1)], meta: {} });
    const signal = new AbortController().signal;
    const entries = await fetchAudit(signal);
    expect(verbs.get).toHaveBeenCalledWith('/league/audit', { signal });
    expect(entries.map((entry) => entry.id)).toEqual([2, 1]);
  });
});
