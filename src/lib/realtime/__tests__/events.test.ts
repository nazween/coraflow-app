import { parseChangeEvent } from '../events';

const data = {
  version: 4711,
  spread: 10,
  notices: [
    { module: 'exit_pass', entity: 'pass', id: 123, action: 'approved' },
    { module: 'feed', entity: 'post', id: null, action: 'created' },
  ],
};

describe('parseChangeEvent', () => {
  it('gives every notice the version and spread of the event', () => {
    expect(parseChangeEvent(data)).toEqual([
      { module: 'exit_pass', entity: 'pass', id: 123, action: 'approved', version: 4711, spread: 10 },
      { module: 'feed', entity: 'post', id: null, action: 'created', version: 4711, spread: 10 },
    ]);
  });

  it('reads the JSON string form of the data', () => {
    expect(parseChangeEvent(JSON.stringify(data))).toHaveLength(2);
    expect(parseChangeEvent('{not json')).toEqual([]);
  });

  it('clamps the spread to 1-60 and defaults it to 3', () => {
    expect(parseChangeEvent({ ...data, spread: 900 })[0].spread).toBe(60);
    expect(parseChangeEvent({ ...data, spread: 0 })[0].spread).toBe(1);
    expect(parseChangeEvent({ ...data, spread: undefined })[0].spread).toBe(3);
  });

  it('ignores an event without a usable version, and non-events', () => {
    expect(parseChangeEvent({ ...data, version: undefined })).toEqual([]);
    expect(parseChangeEvent({ ...data, version: 'abc' })).toEqual([]);
    expect(parseChangeEvent({ ...data, notices: 'x' })).toEqual([]);
    expect(parseChangeEvent(null)).toEqual([]);
    expect(parseChangeEvent(42)).toEqual([]);
    expect(parseChangeEvent([])).toEqual([]);
  });

  it('accepts a version sent as digits in a string', () => {
    expect(parseChangeEvent({ ...data, version: '4712' })[0].version).toBe(4712);
  });

  it('skips a malformed notice and keeps the good ones', () => {
    const out = parseChangeEvent({
      version: 1,
      notices: [
        null,
        'x',
        { module: '', entity: 'pass', action: 'created' },
        { module: 'feed', action: 'created' },
        { module: 'feed', entity: 'post' },
        { module: 'feed', entity: 'post', id: { nested: true }, action: 'created' },
        { module: 'task', entity: 'task', id: '9', action: 'updated' },
      ],
    });
    expect(out).toEqual([
      { module: 'feed', entity: 'post', id: null, action: 'created', version: 1, spread: 3 },
      { module: 'task', entity: 'task', id: '9', action: 'updated', version: 1, spread: 3 },
    ]);
  });
});
