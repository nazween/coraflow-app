/**
 * The Idempotency-Key of the admin writes: the same key for a second press on the same write whose answer never came, a new one
 * after the server answered (plan section 5.5), so a new outlet is never added twice. The keys are kept for the app's life, by
 * who sends the write, so they survive the form that sent it.
 */
import { ApiError } from '@/lib/api';

import { REUSE_WINDOW_MS, createRetryKeys, isFinalAnswer, resetSharedRetryKeys, sharedRetryKeys } from '../retryKey';

const lost = () => new Error('Network request failed');
const refused = () => new ApiError({ status: 422, code: 'validation_failed', message: 'Outlet name is required' });

describe('isFinalAnswer', () => {
  it('is true for a refusal the server stores against the key, and for every other 4xx', () => {
    expect(isFinalAnswer(refused())).toBe(true);
    expect(isFinalAnswer(new ApiError({ status: 403, code: 'forbidden', message: 'FSMS admins only' }))).toBe(true);
    expect(isFinalAnswer(new ApiError({ status: 404, code: 'not_found', message: 'Not found' }))).toBe(true);
  });

  it('is false when the write may have gone through and only its answer was lost', () => {
    expect(isFinalAnswer(lost())).toBe(false);
    expect(isFinalAnswer(new ApiError({ status: 0, code: 'network', message: 'No connection' }))).toBe(false);
    expect(isFinalAnswer(new ApiError({ status: 429, code: 'rate_limited', message: 'Too many' }))).toBe(false);
    expect(isFinalAnswer(new ApiError({ status: 503, code: 'unavailable', message: 'Busy' }))).toBe(false);
    expect(isFinalAnswer(new ApiError({ status: 409, code: 'idempotency_in_progress', message: 'In progress' }))).toBe(false);
  });
});

describe('the keys of one screen', () => {
  it('gives a write a new key, and the same one again while its answer is outstanding', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('outlet 2');
    expect(keys.keyFor('outlet 2')).toBe(first);
    expect(keys.keyFor('outlet 3')).not.toBe(first);
  });

  it('keeps the key of a try whose answer was lost, so the next press is the same write', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('new outlet');
    keys.settle('new outlet', lost());
    expect(keys.keyFor('new outlet')).toBe(first);
  });

  it('forgets the key once the write went through, or the server refused it for good', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('new outlet');
    keys.settle('new outlet');
    const second = keys.keyFor('new outlet');
    expect(second).not.toBe(first);
    keys.settle('new outlet', refused());
    expect(keys.keyFor('new outlet')).not.toBe(second);
  });

  it('gives a new key when the next press comes long after the lost one', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('new outlet', 1_000);
    keys.settle('new outlet', lost());
    expect(keys.keyFor('new outlet', 1_000 + REUSE_WINDOW_MS - 1)).toBe(first);
    keys.settle('new outlet', lost());
    expect(keys.keyFor('new outlet', 1_000 + REUSE_WINDOW_MS * 3)).not.toBe(first);
  });

  it('makes keys that are uuids, never one twice', () => {
    const keys = createRetryKeys();
    const made = new Set(Array.from({ length: 50 }, (_, index) => keys.keyFor(`write ${index}`)));
    expect(made.size).toBe(50);
    expect([...made][0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('the shared keys, which outlive the form that sent the write', () => {
  beforeEach(() => resetSharedRetryKeys());

  const outlet = (name: string) => ({ action: 'settings_save' as const, userId: 9001, body: { section: 'outlet', item: { name, is_active: true } } });

  it("gives the same write by the same person the key of the try whose answer was lost: the sheet closed and opened again", () => {
    const write = outlet('Test Kitchen');
    const first = sharedRetryKeys.keyFor(write);
    sharedRetryKeys.settle(write, lost());

    expect(sharedRetryKeys.keyFor(outlet('Test Kitchen'))).toBe(first);
  });

  it('gives another person, or another write, a key of its own', () => {
    const write = outlet('Test Kitchen');
    const first = sharedRetryKeys.keyFor(write);
    sharedRetryKeys.settle(write, lost());

    expect(sharedRetryKeys.keyFor({ ...outlet('Test Kitchen'), userId: 9002 })).not.toBe(first);
    expect(sharedRetryKeys.keyFor(outlet('Test Bakery'))).not.toBe(first);
    expect(sharedRetryKeys.keyFor({ ...outlet('Test Kitchen'), action: 'access_save' })).not.toBe(first);
  });

  it('forgets the key once the write went through, or the server refused it for good', () => {
    const write = outlet('Test Kitchen');
    const first = sharedRetryKeys.keyFor(write);
    sharedRetryKeys.settle(write);
    const second = sharedRetryKeys.keyFor(write);
    sharedRetryKeys.settle(write, refused());

    expect(second).not.toBe(first);
    expect(sharedRetryKeys.keyFor(write)).not.toBe(second);
  });
});
