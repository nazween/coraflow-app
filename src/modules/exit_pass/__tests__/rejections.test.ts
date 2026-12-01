import {
  FORBIDDEN_SENTENCE,
  GENERIC_SENTENCE,
  INVALID_SENTENCE,
  LOCKED_SENTENCE,
  NOT_FOUND_SENTENCE,
  OPEN_PASS_SENTENCE,
  STALE_SENTENCE,
  forgetRejection,
  recordRejection,
  rejectionFromEntry,
  rejectionFromError,
  rejectionOf,
  resetRejections,
  sentenceFor,
} from '../rejections';
import { pendingItemsOf } from '../hooks';
import type { OutboxEntry } from '@/lib/outbox';

const entry = (overrides: Partial<OutboxEntry> = {}): OutboxEntry => ({
  id: 'entry-1',
  userId: '9004',
  module: 'exit_pass',
  kind: 'create',
  method: 'POST',
  path: '/exit-passes',
  body: null,
  files: [],
  dependsOn: null,
  notBefore: null,
  createdAt: 1000,
  attempts: 1,
  nextAt: null,
  state: 'dead',
  lastError: '409 conflict open_pass_exists',
  ...overrides,
});

afterEach(() => resetRejections());

describe('what the server said', () => {
  it("uses the server's own sentence when there is one, with a 422's field messages", () => {
    const rejection = rejectionFromError({ status: 422, code: 'validation_failed', message: ' Please check the pass. ', fields: { destination: ['Too long.'] } });
    expect(rejection.message).toBe('Please check the pass.');
    expect(rejection.fields).toEqual({ destination: ['Too long.'] });
  });

  it('words a refusal itself when the server sent no sentence', () => {
    expect(sentenceFor(409, 'conflict', 'open_pass_exists')).toBe(OPEN_PASS_SENTENCE);
    expect(sentenceFor(409, 'conflict', 'locked')).toBe(LOCKED_SENTENCE);
    expect(sentenceFor(409, 'stale', undefined)).toBe(STALE_SENTENCE);
    expect(sentenceFor(403, 'forbidden', undefined)).toBe(FORBIDDEN_SENTENCE);
    expect(sentenceFor(404, 'not_found', undefined)).toBe(NOT_FOUND_SENTENCE);
    expect(sentenceFor(422, 'validation_failed', undefined)).toBe(INVALID_SENTENCE);
    expect(sentenceFor(400, 'bad', undefined)).toBe(GENERIC_SENTENCE);
    expect(rejectionFromError({ status: 409, reason: 'locked', message: '  ' }).message).toBe(LOCKED_SENTENCE);
  });

  it('reads the status, code and reason back from a dead entry when the memory of the sentence is gone', () => {
    expect(rejectionFromEntry({ lastError: '409 conflict open_pass_exists' })).toMatchObject({ status: 409, code: 'conflict', reason: 'open_pass_exists', message: OPEN_PASS_SENTENCE });
    expect(rejectionFromEntry({ lastError: '422 validation_failed' }).message).toBe(INVALID_SENTENCE);
    expect(rejectionFromEntry({ lastError: null }).message).toBe(GENERIC_SENTENCE);
    expect(rejectionFromEntry({ lastError: 'no answer network_error' }).message).toBe(GENERIC_SENTENCE);
  });

  it('keeps what was recorded until it is forgotten, and falls back to the entry after that', () => {
    recordRejection('entry-1', { message: 'Spoken by the server.', fields: {} });
    expect(rejectionOf(entry()).message).toBe('Spoken by the server.');
    forgetRejection('entry-1');
    expect(rejectionOf(entry()).message).toBe(OPEN_PASS_SENTENCE);
  });
});

describe('the writes that show on the hub', () => {
  it('lists new requests and requests for people, newest first, and nothing else', () => {
    const items = pendingItemsOf([
      entry({ id: 'a', kind: 'create', state: 'pending', createdAt: 1 }),
      entry({ id: 'b', kind: 'on_behalf', state: 'sending', createdAt: 3 }),
      entry({ id: 'c', kind: 'create', state: 'dead', createdAt: 2 }),
      entry({ id: 'd', kind: 'update', state: 'pending', createdAt: 4 }),
      entry({ id: 'e', kind: 'delete', state: 'pending', createdAt: 5 }),
      entry({ id: 'f', kind: 'create', state: 'done', createdAt: 6 }),
      entry({ id: 'g', module: 'wifi', kind: 'create', state: 'pending', createdAt: 7 }),
    ]);
    expect(items.map((item) => [item.entry.id, item.failed])).toEqual([
      ['b', false],
      ['c', true],
      ['a', false],
    ]);
  });
});
