import { ApiError } from '@/lib/api';

import { handleLeagueConflict, leagueConflictOf, type LeagueConflictHandlers } from '../conflict';

const conflict = (reason: string | undefined, message = 'The server says so.', data?: Record<string, unknown>) =>
  new ApiError({ status: 409, code: 'conflict', message, reason: reason ?? null, extra: data === undefined ? {} : { data } });

const stale = (message = 'Match 01 was changed by someone else a moment ago.') =>
  new ApiError({ status: 409, code: 'stale', message, reason: 'stale', extra: { data: { match_id: 101 } } });

function handlers(): LeagueConflictHandlers & Record<'onStale' | 'onConfirmOverwrite' | 'onOverrideRequired' | 'onMessage', jest.Mock> {
  return { onStale: jest.fn(), onConfirmOverwrite: jest.fn(), onOverrideRequired: jest.fn(), onMessage: jest.fn() };
}

/** Which handlers ran, by name. */
function called(h: ReturnType<typeof handlers>): string[] {
  return (['onStale', 'onConfirmOverwrite', 'onOverrideRequired', 'onMessage'] as const).filter((name) => h[name].mock.calls.length > 0);
}

describe('leagueConflictOf', () => {
  it('reads a stale answer: code stale, with the match in the data', () => {
    expect(leagueConflictOf(stale())).toEqual({
      kind: 'stale',
      reason: 'stale',
      message: 'Match 01 was changed by someone else a moment ago.',
      data: { match_id: 101 },
    });
  });

  it('reads a conflict by its reason and keeps the data', () => {
    const found = leagueConflictOf(conflict('confirm_overwrite', 'Replace it?', { current: { home_score: 2 } }));
    expect(found).toEqual({ kind: 'confirm_overwrite', reason: 'confirm_overwrite', message: 'Replace it?', data: { current: { home_score: 2 } } });
    expect(leagueConflictOf(conflict('override_required'))?.kind).toBe('override_required');
  });

  it('also reads a stale reason that came with the code conflict', () => {
    expect(leagueConflictOf(conflict('stale'))?.kind).toBe('stale');
  });

  it('always has a sentence and an object for the data', () => {
    const found = leagueConflictOf(conflict('teams_locked', '   '));
    expect(found?.message).toMatch(/another look/);
    expect(found?.data).toEqual({});
  });

  it.each([
    ['a 422', new ApiError({ status: 422, code: 'validation_failed', message: 'No.', fields: { name: ['Bad'] } })],
    ['a 403', new ApiError({ status: 403, code: 'forbidden', message: 'No.' })],
    ['a forced-flow 409', new ApiError({ status: 409, code: 'first_login', message: 'No.' })],
    ['an in-progress 409', new ApiError({ status: 409, code: 'idempotency_in_progress', message: 'No.' })],
    ['a network error', new ApiError({ status: 0, code: 'network', message: 'No.' })],
    ['a plain Error', new Error('boom')],
    ['nothing', undefined],
  ])('is not a league conflict: %s', (_name, error) => {
    expect(leagueConflictOf(error)).toBeNull();
  });
});

describe('handleLeagueConflict', () => {
  it('sends a stale answer to onStale', async () => {
    const h = handlers();
    expect(await handleLeagueConflict(stale(), h)).toBe(true);
    expect(called(h)).toEqual(['onStale']);
    expect(h.onStale.mock.calls[0][0]).toMatchObject({ kind: 'stale', message: expect.stringContaining('changed by someone else') });
  });

  it('sends confirm_overwrite to onConfirmOverwrite', async () => {
    const h = handlers();
    expect(await handleLeagueConflict(conflict('confirm_overwrite', 'Replace it?'), h)).toBe(true);
    expect(called(h)).toEqual(['onConfirmOverwrite']);
  });

  it('sends override_required to onOverrideRequired', async () => {
    const h = handlers();
    expect(await handleLeagueConflict(conflict('override_required', 'Give a reason.'), h)).toBe(true);
    expect(called(h)).toEqual(['onOverrideRequired']);
    expect(h.onOverrideRequired.mock.calls[0][0].message).toBe('Give a reason.');
  });

  it.each(['teams_locked', 'not_ready', 'already_reverted', 'not_revertible', 'something_new'])('shows the server sentence of %s through onMessage', async (reason) => {
    const h = handlers();
    expect(await handleLeagueConflict(conflict(reason, `Sentence for ${reason}.`), h)).toBe(true);
    expect(called(h)).toEqual(['onMessage']);
    expect(h.onMessage.mock.calls[0][0]).toMatchObject({ kind: 'message', reason, message: `Sentence for ${reason}.` });
  });

  it('shows a conflict with no reason through onMessage', async () => {
    const h = handlers();
    expect(await handleLeagueConflict(conflict(undefined, 'That needs another look.'), h)).toBe(true);
    expect(called(h)).toEqual(['onMessage']);
  });

  it('falls back to onMessage when the screen has no handler for a kind', async () => {
    const onMessage = jest.fn();
    expect(await handleLeagueConflict(stale(), { onMessage })).toBe(true);
    expect(await handleLeagueConflict(conflict('confirm_overwrite'), { onMessage })).toBe(true);
    expect(await handleLeagueConflict(conflict('override_required'), { onMessage })).toBe(true);
    expect(onMessage).toHaveBeenCalledTimes(3);
  });

  it('calls nothing and answers false for an error that is not a league conflict', async () => {
    const h = handlers();
    expect(await handleLeagueConflict(new ApiError({ status: 422, code: 'validation_failed', message: 'No.' }), h)).toBe(false);
    expect(await handleLeagueConflict(new Error('boom'), h)).toBe(false);
    expect(called(h)).toEqual([]);
  });

  it('waits for an asynchronous handler to finish', async () => {
    const order: string[] = [];
    const done = handleLeagueConflict(stale(), {
      onStale: async () => {
        await Promise.resolve();
        order.push('handler');
      },
      onMessage: jest.fn(),
    }).then(() => order.push('after'));
    await done;
    expect(order).toEqual(['handler', 'after']);
  });
});
