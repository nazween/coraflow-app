import { toCodeRow } from '../api';
import { codeRowLabel, devicesOnlineText, personMeta, spokenAdminCode, statusLook } from '../format';
import { codeRowSchema } from '../schemas';
import { ALI, codeRow } from '../testing/portal';

describe('the words of the approver screens', () => {
  it('says how many devices are online', () => {
    expect(devicesOnlineText(0)).toBe('No devices online');
    expect(devicesOnlineText(1)).toBe('1 device online');
    expect(devicesOnlineText(3)).toBe('3 devices online');
    expect(devicesOnlineText(-1)).toBe('No devices online');
  });

  it('joins the staff ID and the department, and leaves a missing department out', () => {
    expect(personMeta({ staffId: 'TEST0101', department: 'Housekeeping' })).toBe('TEST0101 · Housekeeping');
    expect(personMeta({ staffId: 'TEST0101', department: null })).toBe('TEST0101');
  });

  it('reads the code in words and digits, one digit at a time', () => {
    expect(spokenAdminCode('coralmoon47')).toBe('WiFi code: coralmoon 4 7');
    expect(spokenAdminCode('lagoonbreeze88')).toBe('WiFi code: lagoonbreeze 8 8');
    expect(spokenAdminCode('plainword')).toBe('WiFi code: plainword');
    expect(spokenAdminCode('12345')).toBe('WiFi code: 12345');
  });

  it('gives every status an icon and a word, never a colour alone', () => {
    expect(statusLook('active')).toEqual({ label: 'Active', icon: 'check', tone: 'teal' });
    expect(statusLook('pending_sync')).toEqual({ label: 'Updating', icon: 'clock', tone: 'sky' });
    expect(statusLook('failed')).toEqual({ label: 'Failed', icon: 'alert', tone: 'danger' });
    expect(statusLook('none')).toEqual({ label: 'No code', icon: 'circle-dash', tone: 'grey' });
  });

  it('describes a row of the list for a screen reader, with the lock in words', () => {
    const open = toCodeRow(codeRowSchema.parse(codeRow(201, ALI)));
    const locked = toCodeRow(codeRowSchema.parse(codeRow(201, ALI, { mac_lock: true, devices_online: 0 })));

    expect(codeRowLabel(open)).toBe('Ali Testson, TEST0101 · Housekeeping, 1 device online, MAC lock off');
    expect(codeRowLabel(locked)).toBe('Ali Testson, TEST0101 · Housekeeping, No devices online, MAC lock on');
  });
});
