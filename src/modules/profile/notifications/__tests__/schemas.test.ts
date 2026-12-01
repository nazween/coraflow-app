import { CATEGORY_ROWS, createPushPrefsPortal, preferencesAnswer } from '../testing/portal';
import { CATEGORY_KEYS, GENERAL_KEY, isCategoryKey, mutedKeys, parsePushPreferences, pushTestAnswerSchema } from '../schemas';

describe('parsePushPreferences', () => {
  it('reads the contract: the sound and the thirteen groups, in the server order with its labels', () => {
    const parsed = parsePushPreferences(preferencesAnswer(createPushPrefsPortal()));

    expect(parsed.sound).toBe(true);
    expect(parsed.categories.map((category) => category.key)).toEqual(CATEGORY_ROWS.map((row) => row.key));
    expect(parsed.categories.map((category) => category.label)).toEqual(CATEGORY_ROWS.map((row) => row.label));
    expect(parsed.categories.every((category) => category.enabled)).toBe(true);
    expect(parsed.keptMuted).toEqual([]);
    expect([...CATEGORY_KEYS]).toEqual(CATEGORY_ROWS.map((row) => row.key));
  });

  it('keeps the muted state and the sound off', () => {
    const parsed = parsePushPreferences(preferencesAnswer(createPushPrefsPortal({ sound: false, muted: ['wifi', 'feed'] })));

    expect(parsed.sound).toBe(false);
    expect(parsed.categories.filter((category) => !category.enabled).map((category) => category.key)).toEqual(['wifi', 'feed']);
    expect(mutedKeys(parsed)).toEqual(['wifi', 'feed']);
  });

  it('shows general as locked and on, whatever the row says', () => {
    const answer = {
      sound: true,
      categories: [
        { key: 'tasks', label: 'Tasks', enabled: true, locked: false },
        { key: 'general', label: 'General', enabled: false, locked: false },
      ],
    };
    const general = parsePushPreferences(answer).categories.find((category) => category.key === GENERAL_KEY);

    expect(general).toEqual({ key: 'general', label: 'General', enabled: true, locked: true });
  });

  it('drops a group the app does not know, and a row that is not usable', () => {
    const parsed = parsePushPreferences({
      sound: true,
      categories: [
        { key: 'tasks', label: 'Tasks', enabled: true, locked: false },
        { key: 'leave', label: 'Leave', enabled: true, locked: false },
        { key: 'wifi' },
        { label: 'No key', enabled: true, locked: false },
        { key: '', label: 'Empty key', enabled: true, locked: false },
        null,
        'wifi',
        42,
        { key: 'buggy', label: 'Buggy requests', enabled: false, locked: false },
      ],
    });

    expect(parsed.categories.map((category) => category.key)).toEqual(['tasks', 'buggy']);
  });

  it('drops a repeated key and keeps the first', () => {
    const parsed = parsePushPreferences({
      sound: true,
      categories: [
        { key: 'tasks', label: 'Tasks', enabled: false, locked: false },
        { key: 'tasks', label: 'Tasks again', enabled: true, locked: false },
      ],
    });

    expect(parsed.categories).toEqual([{ key: 'tasks', label: 'Tasks', enabled: false, locked: false }]);
  });

  it('falls back to "on" for a flag of the wrong type, so nothing is hidden by a bad value', () => {
    const parsed = parsePushPreferences({
      sound: 'yes',
      categories: [{ key: 'tasks', label: 'Tasks', enabled: 'no', locked: 'maybe' }],
    });

    expect(parsed.sound).toBe(true);
    expect(parsed.categories).toEqual([{ key: 'tasks', label: 'Tasks', enabled: true, locked: false }]);
  });

  it('answers an empty list for categories that are not a list, and never throws for an object', () => {
    expect(parsePushPreferences({ sound: false, categories: 'none' })).toEqual({ sound: false, categories: [], keptMuted: [] });
    expect(parsePushPreferences({})).toEqual({ sound: true, categories: [], keptMuted: [] });
  });

  it('throws only for a body that is not an object', () => {
    expect(() => parsePushPreferences(null)).toThrow();
    expect(() => parsePushPreferences('oops')).toThrow();
    expect(() => parsePushPreferences(undefined)).toThrow();
  });

  it('remembers an unknown group the server holds as muted, so that a save does not switch it on again', () => {
    const parsed = parsePushPreferences({
      sound: true,
      categories: [
        { key: 'tasks', label: 'Tasks', enabled: false, locked: false },
        { key: 'leave', label: 'Leave', enabled: false, locked: false },
        { key: 'payroll', label: 'Payroll', enabled: true, locked: false },
        { key: 'security', label: 'Security', enabled: false, locked: true },
      ],
    });

    expect(parsed.categories.map((category) => category.key)).toEqual(['tasks']);
    expect(parsed.keptMuted).toEqual(['leave']);
    expect(mutedKeys(parsed)).toEqual(['tasks', 'leave']);
  });
});

describe('mutedKeys', () => {
  it('lists the switched-off groups in display order and never the locked one', () => {
    const parsed = parsePushPreferences(preferencesAnswer(createPushPrefsPortal({ muted: ['feed', 'tasks', 'general'] })));
    expect(mutedKeys(parsed)).toEqual(['tasks', 'feed']);
  });
});

describe('isCategoryKey', () => {
  it('knows exactly the thirteen groups', () => {
    expect(CATEGORY_KEYS).toHaveLength(13);
    expect(isCategoryKey('wifi')).toBe(true);
    expect(isCategoryKey('general')).toBe(true);
    expect(isCategoryKey('leave')).toBe(false);
    expect(isCategoryKey('')).toBe(false);
  });
});

describe('pushTestAnswerSchema', () => {
  it('reads the number of devices', () => {
    expect(pushTestAnswerSchema.parse({ devices: 2 })).toEqual({ devices: 2 });
    expect(pushTestAnswerSchema.parse({ devices: 0 })).toEqual({ devices: 0 });
  });

  it('reads anything else as no devices', () => {
    expect(pushTestAnswerSchema.parse(null)).toEqual({ devices: 0 });
    expect(pushTestAnswerSchema.parse({ devices: -1 })).toEqual({ devices: 0 });
    expect(pushTestAnswerSchema.parse({ devices: 'many' })).toEqual({ devices: 0 });
  });
});
