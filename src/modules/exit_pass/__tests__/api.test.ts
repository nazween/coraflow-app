import { createEntry, changedFields, deleteEntry, fieldsOf, onBehalfEntry, updateEntry } from '../api';

const values = {
  departure_date: '2026-11-24',
  return_date: '2026-11-26',
  destination: '  Test Atoll ',
  transfer_mode: 'Boat',
  leave_type: 'Annual Leave',
};

describe('the writes as outbox entries', () => {
  it('makes a create with the five fields, the destination trimmed, and the person it is for only when there is one', () => {
    expect(createEntry(values)).toEqual({
      module: 'exit_pass',
      kind: 'create',
      method: 'POST',
      path: '/exit-passes',
      body: { ...values, destination: 'Test Atoll' },
    });
    expect((createEntry(values, 'TEST0011').body as Record<string, unknown>).for_staff_id).toBe('TEST0011');
    expect(createEntry(values, null).body).not.toHaveProperty('for_staff_id');
    expect(createEntry(values, '').body).not.toHaveProperty('for_staff_id');
  });

  it('makes an update that carries only what changed', () => {
    expect(updateEntry(12, { destination: 'Elsewhere' })).toEqual({
      module: 'exit_pass',
      kind: 'update',
      method: 'PATCH',
      path: '/exit-passes/12',
      body: { destination: 'Elsewhere' },
    });
  });

  it('makes a delete with no body', () => {
    expect(deleteEntry(12)).toEqual({ module: 'exit_pass', kind: 'delete', method: 'DELETE', path: '/exit-passes/12' });
  });

  it('makes an on-behalf request with the staff IDs and the five fields', () => {
    expect(onBehalfEntry(['TEST0011', 'TEST0012'], values)).toEqual({
      module: 'exit_pass',
      kind: 'on_behalf',
      method: 'POST',
      path: '/exit-passes/on-behalf',
      body: { staff_ids: ['TEST0011', 'TEST0012'], ...fieldsOf(values) },
    });
  });

  it('finds the fields that changed, comparing the trimmed destination', () => {
    const original = fieldsOf(values);
    expect(changedFields(original, values)).toEqual({});
    expect(changedFields(original, { ...values, return_date: '2026-11-27', leave_type: 'Off Day' })).toEqual({
      return_date: '2026-11-27',
      leave_type: 'Off Day',
    });
  });
});
