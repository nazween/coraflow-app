import { ApiError } from '@/lib/api';

import { describeError, lockoutSentence, retryAfterSeconds, waitText } from '../../components/errors';
import { lockoutError, networkError, validationError } from '../../components/testing';

describe('waitText', () => {
  it.each([
    [0, 'a moment'],
    [Number.NaN, 'a moment'],
    [1, '1 second'],
    [20, '20 seconds'],
    [59.2, '60 seconds'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [840, '14 minutes'],
    [3600, '60 minutes'],
  ])('%s s is "%s"', (seconds, words) => {
    expect(waitText(seconds)).toBe(words);
  });
});

describe('retryAfterSeconds and lockoutSentence', () => {
  it('prefers the Retry-After header, then the retry_after of the error body', () => {
    expect(retryAfterSeconds({ retryAfter: 90, extra: { retry_after: 30 } })).toBe(90);
    expect(retryAfterSeconds({ retryAfter: null, extra: { retry_after: 30 } })).toBe(30);
    expect(retryAfterSeconds({ retryAfter: null, extra: {} })).toBeNull();
    expect(retryAfterSeconds({ retryAfter: 0, extra: { retry_after: 'soon' } })).toBeNull();
  });

  it('writes the wait, and falls back to the server sentence when it gave none', () => {
    expect(lockoutSentence(lockoutError(840))).toBe('Too many tries. Try again in 14 minutes.');
    expect(lockoutSentence(new ApiError({ status: 429, code: 'rate_limited', message: 'Slow down.', retryAfter: null }))).toBe('Slow down.');
  });
});

describe('describeError', () => {
  it('maps 422 fields to the form names and keeps the first message of each', () => {
    const view = describeError(validationError({ user_id: ['Wrong.', 'Also wrong.'], password: ['Short.'] }), {
      user_id: 'staffId',
      password: 'password',
    });
    expect(view).toEqual({ fields: { staffId: 'Wrong.', password: 'Short.' }, banner: null });
  });

  it('shows a field the form does not have as the banner, so no refusal is swallowed', () => {
    const view = describeError(validationError({ device: ['The device id is not valid.'] }), { user_id: 'staffId' });
    expect(view).toEqual({ fields: {}, banner: 'The device id is not valid.' });
  });

  it('turns a 429 into the wait', () => {
    expect(describeError(lockoutError(120))).toEqual({ fields: {}, banner: 'Too many tries. Try again in 2 minutes.' });
  });

  it('uses the client sentence for a lost connection and a timeout', () => {
    expect(describeError(networkError()).banner).toBe("Can't reach CoraFlow. Check your connection and try again.");
    const timeout = new ApiError({ status: 0, code: 'timeout', message: 'This is taking too long. Check your connection and try again.' });
    expect(describeError(timeout).banner).toBe('This is taking too long. Check your connection and try again.');
  });

  it('uses the server sentence for other refusals and a plain one for anything else', () => {
    expect(describeError(new ApiError({ status: 503, code: 'busy', message: 'The system is busy. Please try again in a moment.' })).banner).toBe(
      'The system is busy. Please try again in a moment.',
    );
    expect(describeError(new Error('boom')).banner).toBe('Something went wrong. Please try again.');
    expect(describeError('nope').banner).toBe('Something went wrong. Please try again.');
  });

  it('says nothing for a cancelled call', () => {
    expect(describeError(new ApiError({ status: 0, code: 'aborted', message: 'The request was cancelled.' }))).toEqual({ fields: {}, banner: null });
  });
});
