import {
  parseActionSummaries,
  parseActionSummary,
  parseActivityRows,
  parseAuditEmployees,
  parseAuditUsers,
  parseCreatedInspection,
  parseDashboard,
  parseInspection,
  parseInspectionSummaries,
  parseInspectionSummary,
  parseIssueSummaries,
  parseLocations,
  parseSearchResults,
  parseTemplateSummaries,
  parseUpcoming,
  toFlag,
  toId,
  toNumber,
} from '../schemas';
import { rawActivity, rawInspection, rawSchedule, rawTemplate, rawUser } from '../core/testing/fixtures';

describe('loose values', () => {
  it('reads numbers from numbers and numeric text, and nothing else', () => {
    expect(toNumber(85.5)).toBe(85.5);
    expect(toNumber('85.50')).toBe(85.5);
    expect(toNumber(' 7 ')).toBe(7);
    for (const bad of [null, undefined, '', '  ', 'abc', NaN, Infinity, {}, [], true]) expect(toNumber(bad)).toBeNull();
  });

  it('reads a row id as a whole number of at least 1', () => {
    expect(toId(12)).toBe(12);
    expect(toId('12')).toBe(12);
    for (const bad of [0, -3, 1.5, '1.5', 'x', null, undefined]) expect(toId(bad)).toBeNull();
  });

  it('reads the website flag columns', () => {
    expect([toFlag(1), toFlag('1'), toFlag(true), toFlag('true')]).toEqual([true, true, true, true]);
    expect([toFlag(0), toFlag('0'), toFlag(false), toFlag(null), toFlag(undefined), toFlag('yes'), toFlag(2)]).toEqual([false, false, false, false, false, false, false]);
  });
});

describe('InspectionSummary', () => {
  it('reads a row of the website as it is, with scores as numbers whether they arrive as text or as numbers', () => {
    const row = parseInspectionSummary(rawInspection(12, { status: 'completed', score: '92.50', total_points: '40.00', completed_at: '2026-11-22 10:00:00', duration_seconds: 1800 }));
    expect(row).toMatchObject({
      id: 12,
      template_id: 1,
      title: 'Manager on Duty - 22 Nov 2026',
      status: 'completed',
      score: 92.5,
      total_points: 40,
      duration_seconds: 1800,
      inspector_name: 'Test Inspector',
      location_name: null,
      villa_selection: null,
      started_at: '2026-11-22 09:30:00',
      completed_at: '2026-11-22 10:00:00',
    });
    expect(parseInspectionSummary(rawInspection(13, { score: 71 }))?.score).toBe(71);
    expect(parseInspectionSummary(rawInspection(14, { score: null }))?.score).toBeNull();
  });

  it('keeps keys the app does not read', () => {
    const row = parseInspectionSummary({ ...rawInspection(1), brand_new_column: 'x' });
    expect(row).toHaveProperty('brand_new_column', 'x');
  });

  it('turns a status or villa it does not know into the plainest value', () => {
    expect(parseInspectionSummary(rawInspection(1, { status: 'archived' }))?.status).toBe('in_progress');
    expect(parseInspectionSummary(rawInspection(1, { villa_selection: 'XX' }))?.villa_selection).toBeNull();
    expect(parseInspectionSummary(rawInspection(1, { villa_selection: 'BOTH' }))?.villa_selection).toBe('BOTH');
  });

  it('drops a row with no usable id from a list, and keeps the rest', () => {
    const rows = parseInspectionSummaries([rawInspection(1), { title: 'no id' }, rawInspection(0), null, 'x', { ...rawInspection(3), id: '3' }]);
    expect(rows.map((row) => row.id)).toEqual([1, 3]);
    expect(parseInspectionSummaries(undefined)).toEqual([]);
    expect(parseInspectionSummaries({})).toEqual([]);
  });

  it('never throws on a missing or broken field', () => {
    const row = parseInspectionSummary({ id: 5, title: 7, started_at: 12, score: 'n/a', status: null });
    expect(row).toMatchObject({ id: 5, title: '7', started_at: null, score: null, status: 'in_progress' });
  });
});

describe('Inspection (get_inspection)', () => {
  const question = {
    id: 31,
    section_id: 4,
    type: 'yes_no_na',
    label: 'Is the lobby clean?',
    required: 1,
    scoring_weight: '1.00',
    auto_fail: 0,
    logic_json: null,
    options_json: { options: ['Yes', 'No', 'N/A'], scores: { Yes: 1, No: 0 } },
    sort_order: 1,
    answer: { id: 90, inspection_id: 12, question_id: 31, section_id: 4, answer_value: 'No', score: '0', is_flagged: 1, notes: 'Wet floor' },
    answer_value: 'No',
    answer_score: '0',
    answer_notes: 'Wet floor',
    is_flagged: 1,
    photos: [{ id: 5, answer_id: 90, inspection_id: 12, question_id: 31, file_path: 'https://portal.example.test/audit/photos/a.jpg', caption: null }, { no: 'id' }],
  };

  const raw = {
    ...rawInspection(12),
    sections: [{ id: 4, template_id: 1, name: 'Lobby', sort_order: 1, repeat_enabled: 0, questions: [question, { label: 'no id' }] }],
    signatures: [{ id: 2, inspection_id: 12, signer_name: 'Test Inspector', signer_role: 'Manager', file_path: 'https://portal.example.test/audit/signatures/s.png', signed_at: '2026-11-22 10:05:00' }],
    actions: [{ id: 8, answer_id: 31, title: 'Mop the floor', status: 'open', priority: 'high', assigned_to: 7 }],
    template_question_count: '32',
    stale_answer_count: 0,
  };

  it('reads the sections, questions, answers, photos, signatures and linked actions', () => {
    const inspection = parseInspection(raw);
    expect(inspection?.id).toBe(12);
    expect(inspection?.sections).toHaveLength(1);
    const [q] = inspection?.sections[0].questions ?? [];
    expect(q).toMatchObject({ id: 31, type: 'yes_no_na', required: true, scoring_weight: 1, auto_fail: false, answer_value: 'No', answer_score: 0, is_flagged: true });
    expect(q.answer).toMatchObject({ id: 90, answer_value: 'No', is_flagged: true, notes: 'Wet floor' });
    expect(q.options_json).toEqual({ options: ['Yes', 'No', 'N/A'], scores: { Yes: 1, No: 0 } });
    expect(q.photos).toHaveLength(1);
    expect(inspection?.signatures[0]).toMatchObject({ id: 2, signer_name: 'Test Inspector' });
    expect(inspection?.actions[0]).toMatchObject({ id: 8, status: 'open', priority: 'high', assigned_to: 7 });
    expect(inspection?.template_question_count).toBe(32);
    expect(inspection?.sections[0].questions).toHaveLength(1);
  });

  it('reads an unanswered question as no answer, and an empty options_json ([] on the wire) as none', () => {
    const inspection = parseInspection({ ...raw, sections: [{ id: 4, name: 'Lobby', questions: [{ ...question, answer: null, answer_value: null, answer_score: null, is_flagged: 0, options_json: [], photos: [] }] }] });
    const [q] = inspection?.sections[0].questions ?? [];
    expect(q.answer).toBeNull();
    expect(q.answer_value).toBeNull();
    expect(q.is_flagged).toBe(false);
    expect(q.options_json).toBeNull();
  });

  it('is null for something that is not an inspection, and empty lists for missing nests', () => {
    expect(parseInspection(null)).toBeNull();
    expect(parseInspection({ title: 'no id' })).toBeNull();
    expect(parseInspection({ id: 3 })).toMatchObject({ id: 3, sections: [], signatures: [], actions: [], template_question_count: 0 });
  });
});

describe('the other shared entities', () => {
  it('reads templates with their counts and flags', () => {
    const [template] = parseTemplateSummaries([rawTemplate(2, { name: 'Snagging', is_published: '1', section_count: '3', question_count: 18 })]);
    expect(template).toMatchObject({ id: 2, name: 'Snagging', is_published: true, is_archived: false, section_count: 3, question_count: 18, creator_name: 'Test Admin' });
  });

  it('reads actions with a status and priority from the known sets', () => {
    const row = parseActionSummary({ id: 4, inspection_id: 12, answer_id: 31, title: 'Fix it', status: 'on_hold', priority: 'critical', assigned_to: 7, assigned_name: 'Test Inspector', due_date: '2026-11-30', created_by: 1 });
    expect(row).toMatchObject({ id: 4, status: 'on_hold', priority: 'critical', due_date: '2026-11-30', answer_id: 31 });
    expect(parseActionSummary({ id: 5, status: 'odd', priority: 'odd' })).toMatchObject({ status: 'open', priority: 'medium' });
    expect(parseActionSummaries([{ id: 1 }, { nope: true }])).toHaveLength(1);
  });

  it('reads issues, keeping the website\'s own status word', () => {
    const [issue] = parseIssueSummaries([{ id: 9, title: 'Leak', status: 'resolved', priority: 'high', reporter_name: 'Test Person 1', resolved_at: '2026-11-22 12:00:00' }]);
    expect(issue).toMatchObject({ id: 9, status: 'resolved', priority: 'high', reporter_name: 'Test Person 1', resolved_at: '2026-11-22 12:00:00' });
  });

  it('reads audit users with their users.id and staff ID, and employees with no staff ID', () => {
    const [user] = parseAuditUsers([rawUser(7, { audit_management: '1' })]);
    expect(user).toMatchObject({ id: 7, user_id: 'TEST0007', name: 'Test Person 7', audit_role: 'inspector', audit_management: true });
    const [employee] = parseAuditEmployees([{ id: 8, name: 'Test Person 8', department: 'Front Office' }, { name: 'no id' }]);
    expect(employee).toEqual({ id: 8, name: 'Test Person 8', department: 'Front Office' });
  });

  it('reads locations, upcoming schedules and activity rows', () => {
    expect(parseLocations([{ id: 1, name: 'Main kitchen', parent_id: null, sort_order: '2', is_active: 1 }])[0]).toMatchObject({ id: 1, name: 'Main kitchen', sort_order: 2, is_active: true });
    expect(parseUpcoming([rawSchedule(3)])[0]).toMatchObject({ id: 3, template_id: 1, next_due: '2026-11-23 09:00:00', assigned_name: 'Test Inspector', is_active: true });
    expect(parseActivityRows([rawActivity(1)])[0]).toMatchObject({ id: 1, action: 'inspection_started', user_name: 'Test Inspector' });
  });
});

describe('the dashboard', () => {
  it('maps dashboard_stats: the four numbers, the recent lists and a list per template family', () => {
    const dashboard = parseDashboard({
      status: 'ok',
      inspections_this_month: 7,
      avg_score: '88.5',
      open_actions: '3',
      active_templates: 4,
      recent_inspections: [rawInspection(1), rawInspection(2)],
      recent_by_template: { snagging: [rawInspection(3, { template_name: 'Snagging' })], mod: [], minibar_checklist: [rawInspection(4)] },
      recent_activity: [rawActivity(1), rawActivity(2)],
    });
    expect(dashboard.inspectionsThisMonth).toBe(7);
    expect(dashboard.avgScore).toBe(88.5);
    expect(dashboard.openActions).toBe(3);
    expect(dashboard.activeTemplates).toBe(4);
    expect(dashboard.recentInspections.map((row) => row.id)).toEqual([1, 2]);
    expect(Object.keys(dashboard.recentByTemplate)).toEqual(['snagging', 'mod', 'minibar_checklist']);
    expect(dashboard.recentByTemplate.snagging[0].id).toBe(3);
    expect(dashboard.recentByTemplate.mod).toEqual([]);
    expect(dashboard.recentActivity).toHaveLength(2);
  });

  // The dashboard is cached and written to disk, so other staff members' addresses and log details must not ride along.
  it('drops ip_address and details_json from the recent activity, keeping the rest of the row', () => {
    const dashboard = parseDashboard({ recent_activity: [rawActivity(1, { ip_address: '10.0.0.9', details_json: '{"status":"completed"}' })] });
    const [row] = dashboard.recentActivity;
    expect(row).toMatchObject({ id: 1, user_id: 7, user_name: 'Test Inspector', action: 'inspection_started', resource_type: 'inspection', resource_id: 1 });
    expect(row).not.toHaveProperty('ip_address');
    expect(row).not.toHaveProperty('details_json');
    expect(JSON.stringify(dashboard)).not.toContain('10.0.0.9');
  });

  it('keeps the families the server sends, whatever their names', () => {
    const dashboard = parseDashboard({ recent_by_template: { deep_clean: [rawInspection(9)] } });
    expect(Object.keys(dashboard.recentByTemplate)).toEqual(['deep_clean']);
  });

  it('is zeros and empty lists for an answer with nothing usable in it', () => {
    for (const bad of [null, undefined, 'x', [], {}, { recent_by_template: [] }, { recent_inspections: 'x', recent_by_template: 'x' }]) {
      expect(parseDashboard(bad)).toEqual({ inspectionsThisMonth: 0, avgScore: 0, openActions: 0, activeTemplates: 0, recentInspections: [], recentByTemplate: {}, recentActivity: [] });
    }
  });
});

describe('search and create_inspection answers', () => {
  it('keeps the hits of the three kinds the app has, with their website addresses', () => {
    const hits = parseSearchResults([
      { type: 'template', title: 'Snagging', subtitle: 'Template', url: 'https://portal.example.test/audit/template_builder?id=2' },
      { type: 'inspection', title: 'Snagging - 22 Nov 2026', subtitle: 'Completed', url: 'https://portal.example.test/audit/report/5' },
      { type: 'issue', title: 'Not a kind the app has', url: 'x' },
      { type: 'action', title: '', url: 'x' },
      { type: 'action', title: 'Mop the floor', url: '' },
      { type: 'action', title: 'Mop the floor', url: 'https://portal.example.test/audit/actions?highlight=7' },
      'x',
      null,
    ]);
    expect(hits.map((hit) => hit.type)).toEqual(['template', 'inspection', 'action']);
    expect(hits[2]).toEqual({ type: 'action', title: 'Mop the floor', subtitle: '', url: 'https://portal.example.test/audit/actions?highlight=7' });
    expect(parseSearchResults('x')).toEqual([]);
  });

  it('reads the new inspection, or the one the person already has in progress', () => {
    expect(parseCreatedInspection({ id: 12 })).toEqual({ inspectionId: 12, existing: false, message: null });
    expect(parseCreatedInspection({ existing_id: 9, title: 'x', started_at: 'y', message: 'You already have an active inspection for this template' })).toEqual({
      inspectionId: 9,
      existing: true,
      message: 'You already have an active inspection for this template',
    });
    expect(parseCreatedInspection({ existing_id: '9' })).toEqual({ inspectionId: 9, existing: true, message: null });
    expect(parseCreatedInspection({})).toBeNull();
    expect(parseCreatedInspection(null)).toBeNull();
    expect(parseCreatedInspection({ id: 'x' })).toBeNull();
  });
});
