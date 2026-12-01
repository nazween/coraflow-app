import {
  DEFAULT_PREFIX,
  EMPLOYEE_NUMBER_MAX_LENGTH,
  ID_PREFIXES,
  PREFIX_MENU,
  combineEmployeeId,
  isIdPrefix,
  normaliseEmployeeId,
  prefixLabel,
  splitStaffId,
  stripEmployeeId,
} from '../../employeeId';

// These are the website's own rules (resources/views/auth/login.blade.php): the same cases, the same answers.

describe('the prefixes', () => {
  it('are CCM, TGI, TP and Other, in the website\'s menu order, with Other shown as "Other ID"', () => {
    expect(ID_PREFIXES).toEqual(['CCM', 'TGI', 'TP', 'Other']);
    expect(PREFIX_MENU.map((entry) => entry.label)).toEqual(['CCM', 'TGI', 'TP', 'Other ID']);
    expect(DEFAULT_PREFIX).toBe('CCM');
    expect(prefixLabel('Other')).toBe('Other ID');
    expect(prefixLabel('TP')).toBe('TP');
  });

  it('are told apart from anything else', () => {
    expect(isIdPrefix('TGI')).toBe(true);
    expect(isIdPrefix('tgi')).toBe(false);
    expect(isIdPrefix(null)).toBe(false);
  });

  it('keep the number inside what the server takes', () => {
    expect(EMPLOYEE_NUMBER_MAX_LENGTH + 'CCM'.length).toBeLessThanOrEqual(50);
  });
});

describe('stripEmployeeId: only what the mode allows', () => {
  it.each([
    ['90a0-1 b', 'CCM', '9001'],
    ['90a0-1 b', 'TGI', '9001'],
    ['90a0-1 b', 'TP', '9001'],
    ['gate 4 keeper', 'Other', 'gate4keeper'],
    ['Sys-Admin', 'Other', 'SysAdmin'],
    ['', 'CCM', ''],
  ] as const)('%j under %s is %j', (input, prefix, expected) => {
    expect(stripEmployeeId(input, prefix)).toBe(expected);
  });

  it('treats a missing value as empty', () => {
    expect(stripEmployeeId(null, 'CCM')).toBe('');
    expect(stripEmployeeId(undefined, 'Other')).toBe('');
  });
});

describe('normaliseEmployeeId: what the field holds after a change', () => {
  it.each([
    ['tgi9002', 'CCM', { prefix: 'TGI', value: '9002' }],
    ['TP9001', 'CCM', { prefix: 'TP', value: '9001' }],
    ['  ccm9001  ', 'TGI', { prefix: 'CCM', value: '9001' }],
    ['ccm 9001', 'CCM', { prefix: 'CCM', value: '9001' }],
    ['tp-9001', 'CCM', { prefix: 'TP', value: '9001' }],
  ] as const)('a whole ID %j sets the prefix: %j', (input, current, expected) => {
    expect(normaliseEmployeeId(input, current)).toEqual(expected);
  });

  it.each([
    ['sysadmin', 'CCM'],
    ['Security', 'TGI'],
    ['  gate  ', 'CCM'],
  ] as const)('a whole word of four letters or more (%j) switches to Other ID', (input, current) => {
    expect(normaliseEmployeeId(input, current)).toEqual({ prefix: 'Other', value: input.trim() });
  });

  it('strips letters typed one at a time under a prefix, so they never reach four', () => {
    let state = { prefix: 'CCM' as const, value: '' };
    for (const key of 'abcd') {
      const next = normaliseEmployeeId(state.value + key, state.prefix);
      state = { prefix: next.prefix as 'CCM', value: next.value };
    }
    expect(state).toEqual({ prefix: 'CCM', value: '' });
  });

  it('keeps letters and digits under Other ID, and strips anything else', () => {
    expect(normaliseEmployeeId('ab12-cd', 'Other')).toEqual({ prefix: 'Other', value: 'ab12cd' });
  });

  it.each([
    ['TEST0004', 'CCM'],
    [' test0001 ', 'TGI'],
  ] as const)('a test account ID (%j) switches to Other ID, is kept whole, and is sent in capitals', (input, current) => {
    expect(normaliseEmployeeId(input, current)).toEqual({ prefix: 'Other', value: input.trim() });
    expect(combineEmployeeId('Other', input.trim())).toBe(input.trim().toUpperCase());
  });

  it('keeps the current prefix for anything else, and cleans the number', () => {
    expect(normaliseEmployeeId('90-01', 'TGI')).toEqual({ prefix: 'TGI', value: '9001' });
    expect(normaliseEmployeeId('abc', 'TP')).toEqual({ prefix: 'TP', value: '' });
    expect(normaliseEmployeeId(null, 'CCM')).toEqual({ prefix: 'CCM', value: '' });
  });
});

describe('combineEmployeeId: the one value that is sent', () => {
  it.each([
    ['CCM', '9001', 'CCM9001'],
    ['TGI', '9002', 'TGI9002'],
    ['TP', '9001', 'TP9001'],
    ['Other', 'sysadmin', 'sysadmin'],
    ['CCM', '', ''],
    ['Other', '', ''],
  ] as const)('%s + %j is %j', (prefix, value, expected) => {
    expect(combineEmployeeId(prefix, value)).toBe(expected);
  });
});

describe('splitStaffId: an ID the phone remembered, back into the two fields', () => {
  it.each([
    ['CCM9001', { prefix: 'CCM', value: '9001' }],
    ['tgi9002', { prefix: 'TGI', value: '9002' }],
    ['TP9001', { prefix: 'TP', value: '9001' }],
    ['sysadmin', { prefix: 'Other', value: 'sysadmin' }],
    ['', { prefix: 'CCM', value: '' }],
    [null, { prefix: 'CCM', value: '' }],
    [undefined, { prefix: 'CCM', value: '' }],
    [' CCM9001 ', { prefix: 'CCM', value: '9001' }],
    // IDs the page cannot show as they are start the form empty, never as a different ID.
    ['TEST0001', { prefix: 'Other', value: 'TEST0001' }],
    ['XY12', { prefix: 'CCM', value: '' }],
    ['CCM-12', { prefix: 'CCM', value: '' }],
    ['abc', { prefix: 'CCM', value: '' }],
  ] as const)('%j is %j', (id, expected) => {
    expect(splitStaffId(id)).toEqual(expected);
  });

  it('round-trips with combineEmployeeId', () => {
    for (const id of ['CCM9001', 'TGI9002', 'TP9001', 'sysadmin']) {
      const parts = splitStaffId(id);
      expect(combineEmployeeId(parts.prefix, parts.value)).toBe(id);
    }
  });
});
