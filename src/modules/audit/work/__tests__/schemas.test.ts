/**
 * The readers of corrective actions, issues and investigations (acceptance 8: mappers). The answers are the website's own JSON: snake_case
 * keys, scores and flags as MySQL sends them, dates as text, and the empty JSON object that arrives as an empty list.
 */
import { rawAction, rawActionComment, rawActionPhoto, rawEvidence, rawInvestigation, rawIssue, rawIssueComment, rawIssuePhoto } from '../testing/fixtures';
import {
  INVESTIGATION_STATUSES,
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  ROOT_CAUSE_CATEGORIES,
  actionFormSchema,
  actionPayload,
  detailsOf,
  investigationFormSchema,
  investigationPayload,
  investigationStepPayload,
  issueFormSchema,
  issuePayload,
  issueStatusPayload,
  parseActionDetail,
  parseInvestigation,
  parseInvestigations,
  parseIssueDetail,
  parseWorkComments,
  parseWorkPhotos,
} from '../schemas';

describe('parseActionDetail (get_action)', () => {
  it('reads the action with its comments, oldest first, and its photos', () => {
    const detail = parseActionDetail({
      ...rawAction(3, { priority: 'high', status: 'in_progress', due_date: '2026-11-30', completed_at: null }),
      comments: [rawActionComment(1), rawActionComment(2, { comment: 'Ordered the part', user_id: 2, user_name: 'Test Person 2' })],
      photos: [rawActionPhoto(4), { id: 61, inspection_id: 31, question_id: 412, answer_id: 9001, file_path: 'https://portal.example.test/audit/photos/inspections/test-61.jpg', caption: '', created_at: '2026-11-21 09:41:00', source: 'inspection' }],
    });
    expect(detail).not.toBeNull();
    if (detail === null) return;
    expect(detail.id).toBe(3);
    expect(detail.title).toBe('Test action 3');
    expect(detail.priority).toBe('high');
    expect(detail.status).toBe('in_progress');
    expect(detail.assigned_to).toBe(7);
    expect(detail.assigned_name).toBe('Test Person 7');
    expect(detail.due_date).toBe('2026-11-30');
    expect(detail.comments.map((comment) => comment.id)).toEqual([1, 2]);
    expect(detail.comments[1]).toMatchObject({ user_id: 2, user_name: 'Test Person 2', comment: 'Ordered the part' });
    expect(detail.photos.map((photo) => photo.id)).toEqual([4, 61]);
    // The action's own photo has no source; the linked question's inspection photo says where it comes from.
    expect(detail.photos[0].source).toBeNull();
    expect(detail.photos[1].source).toBe('inspection');
    expect(detail.photos[1].question_id).toBe(412);
  });

  it('answers with empty lists when the answer has no comments or photos', () => {
    const detail = parseActionDetail(rawAction(1));
    expect(detail?.comments).toEqual([]);
    expect(detail?.photos).toEqual([]);
  });

  it('is null for an answer that is not an action', () => {
    expect(parseActionDetail(null)).toBeNull();
    expect(parseActionDetail({})).toBeNull();
    expect(parseActionDetail({ id: 0, title: 'No id' })).toBeNull();
  });

  it('shows a status or a priority it does not know as the plainest one', () => {
    const detail = parseActionDetail(rawAction(1, { status: 'paused', priority: 'urgent' }));
    expect(detail?.status).toBe('open');
    expect(detail?.priority).toBe('medium');
  });
});

describe('parseWorkComments and parseWorkPhotos', () => {
  it('keep the website order and drop a row without an id', () => {
    const comments = parseWorkComments([rawActionComment(2), { comment: 'No id' }, rawActionComment(1), 'text', null]);
    expect(comments.map((comment) => comment.id)).toEqual([2, 1]);
    const photos = parseWorkPhotos([rawIssuePhoto(5), { id: 0, file_path: 'x' }, rawIssuePhoto(4)]);
    expect(photos.map((photo) => photo.id)).toEqual([5, 4]);
  });

  it('answer an empty list for anything that is not a list', () => {
    expect(parseWorkComments(undefined)).toEqual([]);
    expect(parseWorkPhotos({})).toEqual([]);
  });

  it('read a file path that is already a full address and one that is missing', () => {
    const [photo] = parseWorkPhotos([rawActionPhoto(1, { file_path: undefined })]);
    expect(photo.file_path).toBe('');
    const [issue] = parseWorkPhotos([rawIssuePhoto(2)]);
    expect(issue.file_path).toBe('https://portal.example.test/audit/photos/issues/test-2.jpg');
    expect(issue.source).toBeNull();
  });
});

describe('parseIssueDetail (get_issue)', () => {
  it('reads the issue with its comments and photos, keeping the status word the website writes', () => {
    const detail = parseIssueDetail({
      ...rawIssue(5, { status: 'in_progress', category: 'safety', priority: 'critical', resolved_at: null }),
      comments: [rawIssueComment(9)],
      photos: [rawIssuePhoto(3), rawIssuePhoto(4)],
    });
    expect(detail).not.toBeNull();
    if (detail === null) return;
    expect(detail.status).toBe('in_progress');
    expect(detail.category).toBe('safety');
    expect(detail.priority).toBe('critical');
    expect(detail.location_id).toBe(1);
    expect(detail.comments).toHaveLength(1);
    expect(detail.comments[0].user_name).toBe('Test Person 7');
    expect(detail.photos.map((photo) => photo.id)).toEqual([3, 4]);
  });

  it('keeps a status the app has no pill for, as text', () => {
    expect(parseIssueDetail(rawIssue(1, { status: 'on hold' }))?.status).toBe('on hold');
  });

  it('is null for an answer that is not an issue', () => {
    expect(parseIssueDetail(undefined)).toBeNull();
    expect(parseIssueDetail({ id: 'abc', title: 'x' })).toBeNull();
  });
});

describe('parseInvestigation (get_investigation, get_investigations)', () => {
  it('reads the row of the list: lead, linked issue and status', () => {
    const [row] = parseInvestigations([rawInvestigation(2, { severity: 'high', status: 'review', issue_id: 5, issue_title: 'Test issue 5' })]);
    expect(row).toMatchObject({ id: 2, severity: 'high', status: 'review', issue_id: 5, issue_title: 'Test issue 5', lead_user_id: 7, lead_name: 'Test Person 7' });
  });

  it('reads the detail with its evidence and keeps the corrective actions as they came', () => {
    const detail = parseInvestigation({ ...rawInvestigation(2, { creator_name: 'Test Person 2' }), corrective_actions_json: [{ what: 'Retrain the team' }], evidence: [rawEvidence(8)] });
    expect(detail?.evidence.map((piece) => piece.id)).toEqual([8]);
    expect(detail?.evidence[0].uploader_name).toBe('Test Person 7');
    expect(detail?.corrective_actions_json).toEqual([{ what: 'Retrain the team' }]);
    // The website's empty JSON object arrives as an empty list: it is the same as "nothing".
    expect(parseInvestigation(rawInvestigation(3, { corrective_actions_json: [] }))?.corrective_actions_json).toBeNull();
  });

  it('drops a row without an id and shows an unknown severity as the plainest one', () => {
    expect(parseInvestigations([{ title: 'No id' }, rawInvestigation(1, { severity: 'severe' })]).map((row) => [row.id, row.severity])).toEqual([[1, 'medium']]);
  });

  it('is null for an answer that is not an investigation', () => {
    expect(parseInvestigation({ id: 1 })).toBeNull();
    expect(parseInvestigation('x')).toBeNull();
  });
});

describe('detailsOf (the details of an activity row)', () => {
  it('reads an object, a JSON text and nothing', () => {
    expect(detailsOf({ status: 'completed' })).toEqual({ status: 'completed' });
    expect(detailsOf('{"status":"in_progress"}')).toEqual({ status: 'in_progress' });
    expect(detailsOf('[]')).toBeNull();
    expect(detailsOf([])).toBeNull();
    expect(detailsOf(null)).toBeNull();
    expect(detailsOf('not json')).toBeNull();
    expect(detailsOf('[1,2]')).toBeNull();
  });
});

describe('the vocabulary is the website\'s', () => {
  it('issues: open, in progress, resolved; six categories; investigations: open, in progress, review, closed', () => {
    expect(ISSUE_STATUSES).toEqual(['open', 'in_progress', 'resolved']);
    expect(ISSUE_CATEGORIES).toEqual(['safety', 'maintenance', 'housekeeping', 'fnb', 'guest_complaint', 'other']);
    expect(INVESTIGATION_STATUSES).toEqual(['open', 'in_progress', 'review', 'closed']);
    expect(ROOT_CAUSE_CATEGORIES.map((category) => category.value)).toEqual(['Human Error', 'Equipment', 'Process', 'Environment', 'Training', 'Communication']);
  });
});

describe('the action form', () => {
  const valid = { title: '  Replace the pool ladder  ', description: ' Rust on the steps ', priority: 'high' as const, due_date: '2026-12-01', assigned_to: 7 };

  it('trims the title and refuses an empty one; the due date may be empty', () => {
    expect(actionFormSchema.parse(valid)).toEqual({ title: 'Replace the pool ladder', description: 'Rust on the steps', priority: 'high', due_date: '2026-12-01', assigned_to: 7 });
    expect(actionFormSchema.safeParse({ ...valid, title: '   ' }).success).toBe(false);
    expect(actionFormSchema.safeParse({ ...valid, title: 'a'.repeat(501) }).success).toBe(false);
    expect(actionFormSchema.safeParse({ ...valid, due_date: '', assigned_to: null }).success).toBe(true);
    expect(actionFormSchema.safeParse({ ...valid, priority: 'urgent' }).success).toBe(false);
  });

  it('sends a new action as open, with the fields the website\'s form sends', () => {
    expect(actionPayload(actionFormSchema.parse(valid))).toEqual({ title: 'Replace the pool ladder', description: 'Rust on the steps', priority: 'high', due_date: '2026-12-01', assigned_to: 7, status: 'open' });
  });

  it('sends no assignee and no due date as empty texts, the way the website clears them', () => {
    expect(actionPayload(actionFormSchema.parse({ ...valid, assigned_to: null, due_date: '' }))).toMatchObject({ assigned_to: '', due_date: '' });
  });

  it('keeps the status, the inspection and the question of the action it edits', () => {
    const current = { id: 9, status: 'on_hold' as const, inspection_id: 31, answer_id: 412 };
    expect(actionPayload(actionFormSchema.parse({ ...valid, assigned_to: null }), current)).toEqual({
      id: 9,
      title: 'Replace the pool ladder',
      description: 'Rust on the steps',
      priority: 'high',
      due_date: '2026-12-01',
      assigned_to: '',
      status: 'on_hold',
      inspection_id: 31,
      answer_id: 412,
    });
  });
});

describe('the issue form', () => {
  const valid = { title: ' Cold aisle door left open ', description: '', category: 'maintenance' as const, priority: 'low' as const, location_id: 1, assigned_to: null, due_date: '' };

  it('refuses an empty title and a category the website does not have', () => {
    expect(issueFormSchema.parse(valid).title).toBe('Cold aisle door left open');
    expect(issueFormSchema.safeParse({ ...valid, title: '' }).success).toBe(false);
    expect(issueFormSchema.safeParse({ ...valid, category: 'unknown' }).success).toBe(false);
  });

  it('sends a new issue with the ids of the photos uploaded for it, and none when there are none', () => {
    expect(issuePayload(issueFormSchema.parse(valid), { photoIds: [12, 13] })).toEqual({ title: 'Cold aisle door left open', description: '', category: 'maintenance', priority: 'low', location_id: 1, assigned_to: '', due_date: '', photo_ids: [12, 13] });
    const { photo_ids, ...without } = issuePayload(issueFormSchema.parse(valid));
    expect(photo_ids).toBeUndefined();
    expect(without).toEqual({ title: 'Cold aisle door left open', description: '', category: 'maintenance', priority: 'low', location_id: 1, assigned_to: '', due_date: '' });
  });

  it('sends the id of the issue it edits, and never its status', () => {
    const payload = issuePayload(issueFormSchema.parse({ ...valid, location_id: null }), { id: 4 });
    expect(payload.id).toBe(4);
    expect(payload.location_id).toBe('');
    expect(payload).not.toHaveProperty('status');
  });
});

describe('the investigation form', () => {
  const valid = { title: ' Why the chiller tripped ', severity: 'critical' as const, issue_id: 5, lead_user_id: null, description: 'Trip at 02:10', root_cause_category: 'Equipment', root_cause_description: 'Relay stuck', resolution: '' };

  it('refuses an empty title and a root cause category that is not one of the website\'s', () => {
    expect(investigationFormSchema.parse(valid).title).toBe('Why the chiller tripped');
    expect(investigationFormSchema.safeParse({ ...valid, title: ' ' }).success).toBe(false);
    expect(investigationFormSchema.safeParse({ ...valid, root_cause_category: 'Act of God' }).success).toBe(false);
    expect(investigationFormSchema.safeParse({ ...valid, root_cause_category: null }).success).toBe(true);
  });

  it('sends the fields of the website\'s form, with null for nothing chosen', () => {
    expect(investigationPayload(investigationFormSchema.parse(valid))).toEqual({ title: 'Why the chiller tripped', severity: 'critical', issue_id: 5, lead_user_id: null, description: 'Trip at 02:10', root_cause_category: 'Equipment', root_cause_description: 'Relay stuck', resolution: '' });
    expect(investigationPayload(investigationFormSchema.parse({ ...valid, issue_id: null }))).toMatchObject({ issue_id: null, root_cause_category: 'Equipment' });
    expect(investigationPayload(investigationFormSchema.parse({ ...valid, root_cause_category: null }))).toMatchObject({ root_cause_category: null });
  });
});

describe('the body of a status step', () => {
  it('an issue: the next status with only the three fields the dispatcher always writes, a null one left out', () => {
    const issue = parseIssueDetail(rawIssue(4, { status: 'open', description: null, assigned_to: 8, due_date: '2026-12-01' }));
    if (issue === null) throw new Error('The fixture did not read as an issue');
    expect(issueStatusPayload(issue, 'in_progress')).toEqual({
      id: 4,
      status: 'in_progress',
      location_id: 1,
      assigned_to: 8,
      due_date: '2026-12-01',
    });
  });

  it('an investigation: the next status with only the linked issue and the lead, a null one left out', () => {
    const row = parseInvestigation(rawInvestigation(7, { status: 'in_progress', issue_id: 5, description: null, root_cause_category: 'Equipment', resolution: null }));
    if (row === null) throw new Error('The fixture did not read as an investigation');
    expect(investigationStepPayload(row, 'review')).toEqual({
      id: 7,
      status: 'review',
      issue_id: 5,
      lead_user_id: 7,
    });
  });

  it('sends nothing the step does not need: no form field, no photos, no reported-by, no corrective actions', () => {
    const issue = parseIssueDetail({ ...rawIssue(4), comments: [rawIssueComment(1, { issue_id: 4 })], photos: [rawIssuePhoto(2, { issue_id: 4 })] });
    if (issue === null) throw new Error('The fixture did not read as an issue');
    const issueBody = issueStatusPayload(issue, 'open');
    expect(Object.keys(issueBody).sort()).toEqual(['id', 'location_id', 'status']);

    const row = parseInvestigation({ ...rawInvestigation(7), evidence: [rawEvidence(3, { investigation_id: 7 })], corrective_actions_json: { steps: [] } });
    if (row === null) throw new Error('The fixture did not read as an investigation');
    const investigationBody = investigationStepPayload(row, 'closed');
    expect(Object.keys(investigationBody).sort()).toEqual(['id', 'lead_user_id', 'status']);
  });
});
