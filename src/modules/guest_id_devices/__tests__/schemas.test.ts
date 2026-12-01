import { deviceListSchema, deviceSchema, groupDevices, ownerLine } from '../schemas';
import { device } from '../testing/portal';

describe('the device schemas', () => {
  it('reads a device of the Admin list', () => {
    const parsed = deviceSchema.parse(device(3, { status: 'approved', approved_by: { id: 1, name: 'Test Admin' }, approved_at: '2026-11-22T14:05:00+05:00' }));
    expect(parsed).toMatchObject({
      id: 3,
      device_name: 'Test Phone 3',
      status: 'approved',
      email_verified: true,
      approved_by: { id: 1, name: 'Test Admin' },
      user: { staff_id: 'TEST7003', name: 'Test Owner 03', department: 'Test Kitchen' },
    });
  });

  it('is forgiving about a missing owner, approver and dates, and strict about the status', () => {
    expect(deviceSchema.parse({ id: 1, status: 'pending' })).toEqual({
      id: 1,
      device_name: '',
      status: 'pending',
      email_verified: false,
      created_at: null,
      approved_at: null,
      last_used_at: null,
      user: null,
      approved_by: null,
    });
    expect(deviceSchema.safeParse({ id: 1, status: 'frozen' }).success).toBe(false);
    expect(deviceListSchema.safeParse(null).success).toBe(false);
  });

  it('has no field that could carry the device secret or the e-mailed code', () => {
    const parsed = deviceSchema.parse({ ...device(1), device_token: 'x'.repeat(64), email_code: '123456', ip_address: '10.0.0.1' });
    expect(Object.keys(parsed).sort()).toEqual(
      ['approved_at', 'approved_by', 'created_at', 'device_name', 'email_verified', 'id', 'last_used_at', 'status', 'user'].sort(),
    );
    expect(JSON.stringify(parsed)).not.toContain('xxxxxxxx');
    expect(JSON.stringify(parsed)).not.toContain('123456');
  });
});

describe('the sections', () => {
  it('groups by status in the order Pending, Approved, Rejected and revoked, and leaves out empty sections', () => {
    const sections = groupDevices([
      device(1, { status: 'pending' }),
      device(2, { status: 'revoked' }),
      device(3, { status: 'approved' }),
      device(4, { status: 'rejected' }),
      device(5, { status: 'pending' }),
    ]);
    expect(sections.map((s) => [s.title, s.devices.map((d) => d.id)])).toEqual([
      ['Pending', [1, 5]],
      ['Approved', [3]],
      ['Rejected and revoked', [2, 4]],
    ]);
    expect(groupDevices([device(1, { status: 'approved' })]).map((s) => s.key)).toEqual(['approved']);
    expect(groupDevices([])).toEqual([]);
  });

  it('writes "owner · department" with a dash for what is missing', () => {
    expect(ownerLine(deviceSchema.parse(device(1)))).toBe('Test Owner 01 · Test Kitchen');
    expect(ownerLine(deviceSchema.parse(device(1, { user: null })))).toBe('— · —');
    expect(ownerLine(deviceSchema.parse(device(1, { user: { id: 1, staff_id: 'TEST1', name: 'Test Owner 09', department: null, role: null } })))).toBe(
      'Test Owner 09 · —',
    );
  });
});
