/**
 * Made-up rows for schedules, assets and training (task C-APP-AUD-06). Tests only.
 * People are `TEST0001` style. Dates are the website's "Y-m-d H:i:s".
 */
export type Row = Record<string, unknown>;

export function rawAsset(id: number, over: Row = {}): Row {
  return {
    id,
    name: `Test asset ${id}`,
    location_id: null,
    category: 'equipment',
    serial_number: null,
    status: 'active',
    last_inspected: null,
    next_inspection_due: null,
    notes: null,
    created_at: '2026-11-01 08:00:00',
    location_name: null,
    ...over,
  };
}

export function rawProgram(id: number, over: Row = {}): Row {
  return {
    id,
    name: `Test programme ${id}`,
    description: null,
    category: 'Safety',
    duration_hours: 2,
    is_mandatory: 0,
    created_by: 1,
    created_at: '2026-11-01 08:00:00',
    creator_name: 'Test Manager',
    session_count: 0,
    ...over,
  };
}

export function rawSession(id: number, over: Row = {}): Row {
  return {
    id,
    program_id: 1,
    instructor: 'Test Trainer',
    scheduled_date: '2026-12-01 09:00:00',
    location: 'Training room',
    status: 'scheduled',
    notes: null,
    created_at: '2026-11-01 08:00:00',
    program_name: 'Test programme 1',
    ...over,
  };
}

export function rawAttendance(id: number, over: Row = {}): Row {
  return {
    id,
    session_id: 1,
    user_id: 7,
    status: 'attended',
    score: 80,
    certified_until: '2027-01-01',
    created_at: '2026-11-01 08:00:00',
    user_name: 'Test Person 7',
    ...over,
  };
}
