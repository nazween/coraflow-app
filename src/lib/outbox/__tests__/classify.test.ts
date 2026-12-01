import { MAX_UNEXPECTED_ATTEMPTS, classifyResult, describeFailure } from '../classify';

const result = (status: number, code?: string, extra: Record<string, unknown> = {}) => ({
  status,
  ...(code ? { error: { code, message: 'Plain sentence.' } } : {}),
  ...extra,
});

describe('classifyResult', () => {
  it.each([200, 201, 202, 204])('treats %i as done and passes the data on', (status) => {
    expect(classifyResult({ status, data: { id: 9 } }, 1)).toEqual({ type: 'done', data: { id: 9 } });
  });

  it.each([
    [422, 'validation_failed'],
    [422, 'idempotency_key_reused'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [409, 'stale'],
    [409, 'already_handled'],
    [400, 'bad_request'],
    [405, 'bad_request'],
    [413, 'validation_failed'],
  ])('kills %i %s', (status, code) => {
    const outcome = classifyResult(result(status, code), 1);
    expect(outcome.type).toBe('dead');
    expect(outcome).toMatchObject({ error: { status, code } });
  });

  it('keeps the fields of a 422 on the error', () => {
    const outcome = classifyResult(
      { status: 422, error: { code: 'validation_failed', message: 'Fix it.', fields: { note: ['Too long.'] } } },
      1,
    );
    expect(outcome).toMatchObject({ type: 'dead', error: { fields: { note: ['Too long.'] } } });
  });

  it('pauses on 401, on the forced first-login and new-PIN screens, and on 426', () => {
    expect(classifyResult(result(401, 'unauthenticated'), 1).type).toBe('pause');
    expect(classifyResult(result(409, 'first_login'), 1).type).toBe('pause');
    expect(classifyResult(result(409, 'new_pin'), 1).type).toBe('pause');
    expect(classifyResult(result(426, 'upgrade_required'), 1).type).toBe('pause');
  });

  it.each([
    [409, 'idempotency_in_progress'],
    [429, 'rate_limited'],
    [503, 'busy'],
    [503, 'maintenance'],
    [502, undefined],
    [504, undefined],
    [522, undefined],
    [524, undefined],
    [408, undefined],
    [0, undefined],
  ])('retries %i %s', (status, code) => {
    expect(classifyResult(result(status, code), 1).type).toBe('retry');
  });

  it('retries gateway answers and a missing answer without limit', () => {
    for (const status of [0, 502, 503, 504, 429, 408]) {
      expect(classifyResult(result(status), 500).type).toBe('retry');
    }
  });

  it('passes Retry-After on with a retry', () => {
    expect(classifyResult(result(429, 'rate_limited', { retryAfter: 30 }), 1)).toMatchObject({
      type: 'retry',
      retryAfter: 30,
    });
  });

  it('retries a 500 a few times and then gives up', () => {
    expect(classifyResult(result(500, 'server_error'), MAX_UNEXPECTED_ATTEMPTS - 1).type).toBe('retry');
    expect(classifyResult(result(500, 'server_error'), MAX_UNEXPECTED_ATTEMPTS)).toMatchObject({
      type: 'dead',
      error: { status: 500, code: 'server_error' },
    });
  });

  it('treats an answer it does not understand like a 500', () => {
    expect(classifyResult(result(302), 1).type).toBe('retry');
    expect(classifyResult(result(302), MAX_UNEXPECTED_ATTEMPTS).type).toBe('dead');
  });

  it('turns a missing or broken status into a network failure', () => {
    const outcome = classifyResult({ status: Number.NaN }, 1);
    expect(outcome).toMatchObject({ type: 'retry', error: { status: 0, code: 'network_error' } });
  });
});

describe('describeFailure', () => {
  it('gives status and code only', () => {
    expect(describeFailure({ status: 422, code: 'validation_failed', message: 'Secret-looking text' })).toBe(
      '422 validation_failed',
    );
  });

  it('says "no answer" for status 0 and leaves the status out when there is none', () => {
    expect(describeFailure({ status: 0, code: 'timeout' })).toBe('no answer timeout');
    expect(describeFailure({ code: 'dependency_failed', reason: 'e1' })).toBe('dependency_failed e1');
    expect(describeFailure({})).toBe('failed');
  });

  it('adds the reason', () => {
    expect(describeFailure({ status: 403, code: 'forbidden', reason: 'recent_auth_required' })).toBe(
      '403 forbidden recent_auth_required',
    );
  });
});
