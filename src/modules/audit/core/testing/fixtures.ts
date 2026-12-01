/**
 * Rows as the website's tables give them, for tests of the audit module (task C-APP-AUD-01). Tests only: the app never imports them.
 *
 * This file imports nothing from the app, so a pure test (a schema, a formatter) can use the rows without loading the app shell
 * through `@/testing`; `./portal` re-exports them next to its stand-in gateway for the screen tests.
 *
 * Every person in them is made up (`TEST0001` style ids). Scores are text or numbers and flags are 0 and 1, as MySQL sends them; dates
 * are the website's "Y-m-d H:i:s".
 */
export const TEST_META = { tz: 'Indian/Maldives', datetime_format: 'Y-m-d H:i:s' } as const;

export type Row = Record<string, unknown>;

export function rawTemplate(id: number, over: Row = {}): Row {
  return {
    id,
    name: `Test template ${id}`,
    description: null,
    category: null,
    icon_color: '#F3955F',
    created_by: 1,
    is_published: 1,
    is_archived: 0,
    version: 1,
    scoring_enabled: 1,
    auto_fail_enabled: 0,
    created_at: '2026-11-01 08:00:00',
    updated_at: '2026-11-10 08:00:00',
    creator_name: 'Test Admin',
    section_count: 2,
    question_count: 10,
    ...over,
  };
}

export function rawInspection(id: number, over: Row = {}): Row {
  const templateName = (over.template_name as string | undefined) ?? 'Manager on Duty';
  return {
    id,
    template_id: 1,
    template_version: 1,
    title: `${templateName} - 22 Nov 2026`,
    inspector_id: 7,
    location_id: null,
    villa_selection: null,
    status: 'in_progress',
    score: null,
    total_points: null,
    earned_points: null,
    started_at: '2026-11-22 09:30:00',
    completed_at: null,
    duration_seconds: null,
    notes: null,
    latitude: null,
    longitude: null,
    created_at: '2026-11-22 09:30:00',
    template_name: templateName,
    inspector_name: 'Test Inspector',
    location_name: null,
    ...over,
  };
}

export function rawSchedule(id: number, over: Row = {}): Row {
  return {
    id,
    template_id: 1,
    title: `Test schedule ${id}`,
    frequency: 'daily',
    day_of_week: null,
    day_of_month: null,
    time_of_day: '09:00',
    assigned_to: 7,
    location_id: null,
    is_active: 1,
    next_due: '2026-11-23 09:00:00',
    last_run: null,
    created_at: '2026-11-01 08:00:00',
    template_name: 'Manager on Duty',
    assigned_name: 'Test Inspector',
    ...over,
  };
}

export function rawActivity(id: number, over: Row = {}): Row {
  return {
    id,
    user_id: 7,
    action: 'inspection_started',
    resource_type: 'inspection',
    resource_id: 1,
    details_json: null,
    ip_address: '10.0.0.1',
    created_at: '2026-11-22 09:30:00',
    user_name: 'Test Inspector',
    ...over,
  };
}

export function rawUser(id: number, over: Row = {}): Row {
  return {
    id,
    user_id: `TEST${String(id).padStart(4, '0')}`,
    name: `Test Person ${id}`,
    email: `test${id}@example.test`,
    department: 'Quality',
    position: 'Inspector',
    role_name: 'Employee',
    audit_role: 'inspector',
    audit_management: 0,
    avatar: null,
    status: 'Active',
    audit_role_label: 'Inspector',
    ...over,
  };
}

export function defaultTemplates(): Row[] {
  return [
    rawTemplate(1, { name: 'Manager on Duty', section_count: 4, question_count: 32 }),
    rawTemplate(2, { name: 'Snagging', section_count: 3, question_count: 18 }),
    rawTemplate(3, { name: 'Minibar Checklist', section_count: 1, question_count: 12 }),
    rawTemplate(4, { name: 'Draft checklist', is_published: 0, section_count: 1, question_count: 3 }),
  ];
}

export function defaultLocations(): Row[] {
  return [
    { id: 1, name: 'Main kitchen', parent_id: null, type: 'area', sort_order: 1, is_active: 1 },
    { id: 2, name: 'Beach Villa 101', parent_id: null, type: 'villa', sort_order: 2, is_active: 1 },
  ];
}
