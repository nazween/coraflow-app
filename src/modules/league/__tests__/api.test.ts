import { api } from '@/lib/api';

import { fetchLeague, fetchLeagueState } from '../api';
import { parseLeagueState } from '../schemas';
import { leagueState } from '../testing/fixtures';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn() } };
});

const get = (api as unknown as { get: jest.Mock }).get;

beforeEach(() => {
  get.mockReset();
});

const cachedAt = (revision: number) => parseLeagueState(leagueState({ revision }));

describe('fetchLeague', () => {
  it('asks for the whole state when it holds none: no since', async () => {
    get.mockResolvedValue({ data: leagueState({ revision: 4 }), meta: {} });
    const signal = new AbortController().signal;

    const answer = await fetchLeague(undefined, signal);

    expect(get).toHaveBeenCalledWith('/league', { query: undefined, signal });
    expect(answer.unchanged).toBe(false);
  });

  it('sends the revision it holds as since', async () => {
    get.mockResolvedValue({ data: { unchanged: true, revision: 4 }, meta: {} });

    const answer = await fetchLeague(4);

    expect(get).toHaveBeenCalledWith('/league', { query: { since: 4 }, signal: undefined });
    expect(answer).toEqual({ unchanged: true, revision: 4 });
  });

  it.each([[0], [-3], [Number.NaN]])('never sends a since of %s', async (since) => {
    get.mockResolvedValue({ data: leagueState(), meta: {} });
    await fetchLeague(since);
    expect(get).toHaveBeenCalledWith('/league', { query: undefined, signal: undefined });
  });

  it('refuses an answer that is not the contract', async () => {
    get.mockResolvedValue({ data: { revision: 1 }, meta: {} });
    await expect(fetchLeague(undefined)).rejects.toThrow();
  });
});

describe('fetchLeagueState: the cached-state rule', () => {
  it('takes the new state when the server sends one', async () => {
    get.mockResolvedValue({ data: leagueState({ revision: 6, results: { 1: [1, 0] } }), meta: {} });

    const state = await fetchLeagueState(cachedAt(5));

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/league', { query: { since: 5 }, signal: undefined });
    expect(state.revision).toBe(6);
    expect(state.tournament.matches_completed).toBe(1);
  });

  it('keeps the cached state, the same object, on {unchanged: true}', async () => {
    const cached = cachedAt(5);
    get.mockResolvedValue({ data: { unchanged: true, revision: 5 }, meta: {} });

    const state = await fetchLeagueState(cached);

    expect(state).toBe(cached);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('asks for the whole state once when it holds none (the first read)', async () => {
    get.mockResolvedValue({ data: leagueState({ revision: 5 }), meta: {} });

    const state = await fetchLeagueState(undefined);

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/league', { query: undefined, signal: undefined });
    expect(state.revision).toBe(5);
  });

  it('does not trust a cache that "unchanged" does not match: it reads the full state again, without since', async () => {
    get
      .mockResolvedValueOnce({ data: { unchanged: true, revision: 8 }, meta: {} })
      .mockResolvedValueOnce({ data: leagueState({ revision: 8 }), meta: {} });

    const state = await fetchLeagueState(cachedAt(5));

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenNthCalledWith(1, '/league', { query: { since: 5 }, signal: undefined });
    expect(get).toHaveBeenNthCalledWith(2, '/league', { query: undefined, signal: undefined });
    expect(state.revision).toBe(8);
  });

  it('gives up with an error when the server says "unchanged" to a request that has no revision', async () => {
    get.mockResolvedValue({ data: { unchanged: true, revision: 8 }, meta: {} });
    await expect(fetchLeagueState(undefined)).rejects.toThrow(/unchanged/);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('passes the abort signal to both reads', async () => {
    get
      .mockResolvedValueOnce({ data: { unchanged: true, revision: 8 }, meta: {} })
      .mockResolvedValueOnce({ data: leagueState({ revision: 8 }), meta: {} });
    const signal = new AbortController().signal;

    await fetchLeagueState(cachedAt(5), signal);

    expect(get.mock.calls.map((call) => call[1].signal)).toEqual([signal, signal]);
  });

  it('lets an error through, so the screen shows its error state', async () => {
    get.mockRejectedValue(Object.assign(new Error('Server error'), { status: 500 }));
    await expect(fetchLeagueState(cachedAt(5))).rejects.toThrow('Server error');
  });
});
