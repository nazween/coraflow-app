import { ApiError } from '@/lib/api';

import { ANY, createRetryKeys, isFinalAnswer, REUSE_WINDOW_MS } from '../retryKey';

const failure = (status: number, code: string) => new ApiError({ status, code, message: 'Test sentence.' });

describe('what counts as a final answer', () => {
  it('is a refusal the server keeps against the key: it would replay it for the same key', () => {
    expect(isFinalAnswer(failure(422, 'validation_failed'))).toBe(true);
    expect(isFinalAnswer(failure(404, 'not_found'))).toBe(true);
    expect(isFinalAnswer(failure(403, 'forbidden'))).toBe(true);
    expect(isFinalAnswer(failure(409, 'conflict'))).toBe(true);
    expect(isFinalAnswer(failure(400, 'bad_request'))).toBe(true);
  });

  it('is not a lost answer, a busy moment or a failure of the server: the write may still have gone through', () => {
    expect(isFinalAnswer(failure(0, 'network'))).toBe(false);
    expect(isFinalAnswer(failure(0, 'timeout'))).toBe(false);
    expect(isFinalAnswer(failure(429, 'rate_limited'))).toBe(false);
    expect(isFinalAnswer(failure(409, 'idempotency_in_progress'))).toBe(false);
    expect(isFinalAnswer(failure(500, 'server_error'))).toBe(false);
    expect(isFinalAnswer(failure(503, 'busy'))).toBe(false);
  });

  it('is not an error that is not the server\'s (an answer the app could not read)', () => {
    expect(isFinalAnswer(new Error('not the envelope'))).toBe(false);
    expect(isFinalAnswer(null)).toBe(false);
  });
});

describe('the keys of the writes of a screen', () => {
  it('give a write the same key again until the server has answered it', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('captain:1:31');

    expect(keys.keyFor('captain:1:31')).toBe(first);
    expect(keys.keyFor('captain:1:31')).toBe(first);
  });

  it('give each write its own key', () => {
    const keys = createRetryKeys();
    const made = new Set(['captain:1:31', 'captain:1:32', 'remove:31', 'photo:2:file:///a.jpg'].map((identity) => keys.keyFor(identity)));

    expect(made.size).toBe(4);
    expect([...made].every((key) => typeof key === 'string' && key !== '')).toBe(true);
  });

  it('forget the key when the write went through, so that the next press is a new write', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('remove:31');
    keys.settle('remove:31');

    expect(keys.keyFor('remove:31')).not.toBe(first);
  });

  it('forget the key after a refusal the server keeps, so that a later press is not answered with the old refusal', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('captain:1:31');
    keys.settle('captain:1:31', failure(422, 'validation_failed'));

    expect(keys.keyFor('captain:1:31')).not.toBe(first);
  });

  it('keep the key when the answer was lost, so that the next press replays the first answer', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('photo:2:file:///a.jpg');
    keys.settle('photo:2:file:///a.jpg', failure(0, 'network'));

    expect(keys.keyFor('photo:2:file:///a.jpg')).toBe(first);
  });

  it('keep the key after an answer the app could not read: the server may have made the change', () => {
    const keys = createRetryKeys();
    const first = keys.keyFor('flag:2:"Paint"');
    keys.settle('flag:2:"Paint"', new TypeError('not the envelope'));

    expect(keys.keyFor('flag:2:"Paint"')).toBe(first);
  });

  it('give a new key to a press made long after the lost try: the room may have been changed again since', () => {
    const keys = createRetryKeys();
    const guest = 'occupant:guest:5:"Test Plumber"';
    const lost = keys.keyFor(guest, 1_000);
    keys.settle(guest, failure(0, 'network'));

    // Just inside the window it is the same try again; twice the window later it is a new write.
    expect(keys.keyFor(guest, 1_000 + REUSE_WINDOW_MS - 1)).toBe(lost);
    expect(keys.keyFor(guest, 1_000 + 2 * REUSE_WINDOW_MS)).not.toBe(lost);
  });

  it('say whether the next key is the one of an earlier try', () => {
    const keys = createRetryKeys();
    const flag = { id: 'flag:2:"Paint"', scopes: ['room:2'] };

    expect(keys.holds(flag)).toBe(false);
    keys.keyFor(flag);
    keys.settle(flag, failure(0, 'network'));
    expect(keys.holds(flag)).toBe(true);
    keys.keyFor(flag);
    keys.settle(flag);
    expect(keys.holds(flag)).toBe(false);
  });

  it('forget a held key when another write on the same room went through: its stored answer is out of date', () => {
    const keys = createRetryKeys();
    const two = { id: 'captain:1:31', scopes: ['room:1'] };
    const three = { id: 'captain:1:32', scopes: ['room:1'] };
    const lost = keys.keyFor(two);
    keys.settle(two, failure(0, 'network'));

    keys.keyFor(three);
    keys.settle(three);

    expect(keys.keyFor(two)).not.toBe(lost);
  });

  it('keep a held key when the write that went through was on another room, or was refused', () => {
    const keys = createRetryKeys();
    const two = { id: 'captain:1:31', scopes: ['room:1'] };
    const elsewhere = { id: 'flag:2:"Paint"', scopes: ['room:2'] };
    const refused = { id: 'captain:remove:1', scopes: ['room:1'] };
    const lost = keys.keyFor(two);
    keys.settle(two, failure(0, 'network'));

    keys.keyFor(elsewhere);
    keys.settle(elsewhere);
    keys.keyFor(refused);
    keys.settle(refused, failure(422, 'validation_failed'));

    expect(keys.keyFor(two)).toBe(lost);
  });

  it("forget the held key of a person's move when that person was moved by another write", () => {
    const keys = createRetryKeys();
    const toOne = { id: 'occupant:staff:1:7', scopes: ['room:1', 'person:TEST0007'] };
    const toTwo = { id: 'occupant:staff:2:7', scopes: ['room:2', 'person:TEST0007', 'room:1'] };
    const lost = keys.keyFor(toOne);
    keys.settle(toOne, failure(0, 'timeout'));

    keys.keyFor(toTwo);
    keys.settle(toTwo);

    expect(keys.keyFor(toOne)).not.toBe(lost);
  });

  it('let Rotate captains forget every held key, and be forgotten by any change to a room', () => {
    const keys = createRetryKeys();
    const rotate = { id: 'rotate', scopes: [ANY] };
    const captain = { id: 'captain:1:31', scopes: ['room:1'] };
    const lostCaptain = keys.keyFor(captain);
    keys.settle(captain, failure(0, 'network'));
    keys.keyFor(rotate);
    keys.settle(rotate);
    expect(keys.keyFor(captain)).not.toBe(lostCaptain);

    const lostRotate = keys.keyFor(rotate);
    keys.settle(rotate, failure(503, 'busy'));
    const flag = { id: 'flag:4:"Paint"', scopes: ['room:4'] };
    keys.keyFor(flag);
    keys.settle(flag);
    expect(keys.keyFor(rotate)).not.toBe(lostRotate);
  });

  it('keep the key of a photo upload whose answer was lost when the room changes: the same photo must not be stored twice', () => {
    const keys = createRetryKeys();
    const photo = { id: 'photo:2:"file:///a.jpg"', scopes: ['room:2'], sticky: true };
    const flag = { id: 'flag:2:"Paint"', scopes: ['room:2'] };
    const lost = keys.keyFor(photo);
    keys.settle(photo, failure(0, 'network'));

    keys.keyFor(flag);
    keys.settle(flag);

    expect(keys.keyFor(photo)).toBe(lost);
  });

  it('count the window from each try, so a row of retries stays one row under one key', () => {
    const keys = createRetryKeys();
    const photo = 'photo:2:file:///a.jpg';
    const first = keys.keyFor(photo, 0);
    let at = 0;
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      keys.settle(photo, failure(0, 'timeout'));
      at += REUSE_WINDOW_MS - 10_000;
      expect(keys.keyFor(photo, at)).toBe(first);
    }
  });
});
