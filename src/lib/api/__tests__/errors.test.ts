import { ApiError, isApiError } from '../errors';

function make(overrides: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) {
  return new ApiError({ status: 400, code: 'bad_request', message: 'That request could not be understood.', ...overrides });
}

describe('ApiError', () => {
  it('is a real Error that survives instanceof and keeps every field', () => {
    const error = make({
      status: 422,
      code: 'validation_failed',
      message: 'Please check what you entered and try again.',
      fields: { pin: ['The PIN is wrong.'] },
      reason: 'pin_wrong',
      retryAfter: 4,
      extra: { tries_left: 2 },
    });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.name).toBe('ApiError');
    expect(error.message).toBe('Please check what you entered and try again.');
    expect(error.status).toBe(422);
    expect(error.code).toBe('validation_failed');
    expect(error.fields).toEqual({ pin: ['The PIN is wrong.'] });
    expect(error.reason).toBe('pin_wrong');
    expect(error.retryAfter).toBe(4);
    expect(error.extra).toEqual({ tries_left: 2 });
  });

  it('defaults fields to {}, reason and retryAfter to null and extra to {}', () => {
    const error = make();
    expect(error.fields).toEqual({});
    expect(error.reason).toBeNull();
    expect(error.retryAfter).toBeNull();
    expect(error.extra).toEqual({});
  });

  it.each([
    ['unauthenticated'],
    ['account_inactive'],
    ['password_changed'],
    ['token_idle'],
  ])('isAuth is true for a 401 %s', (code) => {
    expect(make({ status: 401, code }).isAuth()).toBe(true);
  });

  it('isAuth is false for other statuses, including 403', () => {
    expect(make({ status: 403, code: 'forbidden' }).isAuth()).toBe(false);
    expect(make({ status: 422, code: 'validation_failed' }).isAuth()).toBe(false);
  });

  it('isForced is true only for a 409 first_login or new_pin', () => {
    expect(make({ status: 409, code: 'first_login' }).isForced()).toBe(true);
    expect(make({ status: 409, code: 'new_pin' }).isForced()).toBe(true);
    expect(make({ status: 409, code: 'conflict' }).isForced()).toBe(false);
    expect(make({ status: 409, code: 'stale' }).isForced()).toBe(false);
    expect(make({ status: 422, code: 'first_login' }).isForced()).toBe(false);
  });

  it('isValidation covers validation_failed (422 and the too-large 413) but not a reused idempotency key', () => {
    expect(make({ status: 422, code: 'validation_failed' }).isValidation()).toBe(true);
    expect(make({ status: 413, code: 'validation_failed', reason: 'too_large' }).isValidation()).toBe(true);
    expect(make({ status: 422, code: 'idempotency_key_reused' }).isValidation()).toBe(false);
  });

  describe('isRetryable', () => {
    it.each([
      [0, 'network'],
      [0, 'timeout'],
      [429, 'rate_limited'],
      [503, 'busy'],
      [503, 'maintenance'],
      [502, 'server_error'],
      [504, 'server_error'],
      [409, 'idempotency_in_progress'],
    ])('is true for %s %s', (status, code) => {
      expect(make({ status, code }).isRetryable()).toBe(true);
    });

    it.each([
      [0, 'aborted'],
      [400, 'bad_request'],
      [401, 'unauthenticated'],
      [403, 'forbidden'],
      [404, 'not_found'],
      [409, 'conflict'],
      [409, 'stale'],
      [409, 'first_login'],
      [422, 'validation_failed'],
      [422, 'idempotency_key_reused'],
      [426, 'upgrade_required'],
      [500, 'server_error'],
    ])('is false for %s %s', (status, code) => {
      expect(make({ status, code }).isRetryable()).toBe(false);
    });
  });

  it('fieldError gives the first message of a field, or undefined', () => {
    const error = make({ fields: { phone: ['Too short.', 'Digits only.'], email: [] } });
    expect(error.fieldError('phone')).toBe('Too short.');
    expect(error.fieldError('email')).toBeUndefined();
    expect(error.fieldError('missing')).toBeUndefined();
  });

  it('has small helpers for the other cases the screens branch on', () => {
    expect(make({ status: 403, code: 'forbidden' }).isForbidden()).toBe(true);
    expect(make({ status: 404, code: 'not_found' }).isNotFound()).toBe(true);
    expect(make({ status: 426, code: 'upgrade_required' }).isUpgradeRequired()).toBe(true);
    expect(make({ status: 409, code: 'conflict' }).isConflict()).toBe(true);
    expect(make({ status: 409, code: 'stale' }).isConflict()).toBe(true);
    expect(make({ status: 409, code: 'first_login' }).isConflict()).toBe(false);
    expect(make({ status: 0, code: 'network' }).isNetwork()).toBe(true);
    expect(make({ status: 0, code: 'timeout' }).isNetwork()).toBe(true);
    expect(make({ status: 0, code: 'aborted' }).isAborted()).toBe(true);
  });
});

describe('isApiError', () => {
  it('recognises an ApiError and rejects everything else', () => {
    expect(isApiError(make())).toBe(true);
    expect(isApiError(new Error('x'))).toBe(false);
    expect(isApiError(null)).toBe(false);
    expect(isApiError({ status: 400, code: 'bad_request' })).toBe(false);
  });

  it('also recognises one created by another copy of the module (isolated registries in tests)', () => {
    let other: typeof ApiError | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      other = require('../errors').ApiError;
    });
    expect(other).not.toBe(ApiError);
    const foreign = new (other as typeof ApiError)({ status: 401, code: 'unauthenticated', message: 'Please sign in again.' });
    expect(foreign instanceof ApiError).toBe(false);
    expect(isApiError(foreign)).toBe(true);
  });
});
