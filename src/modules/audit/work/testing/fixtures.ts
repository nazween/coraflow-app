/**
 * The rows of corrective actions, issues and investigations as the website's tables give them, for tests of this task (C-APP-AUD-03).
 * Tests only: the app never imports them.
 *
 * Like the core's rows this file imports nothing from the app, so a pure test (a schema, a formatter) can use the rows without loading the
 * app shell. Every person in them is made up (`TEST0001` style ids). Dates are the website's texts ("Y-m-d H:i:s" and "Y-m-d").
 */
import { TEST_META, rawInspection, rawUser, type Row } from '../../core/testing/fixtures';

export { TEST_META, rawInspection, rawUser, type Row };

/** The website's address of a stored audit file. Nothing is behind it: a test renderer draws no picture. */
export const FILE = 'https://portal.example.test/audit/';

export function rawAction(id: number, over: Row = {}): Row {
  return {
    id,
    inspection_id: 31,
    answer_id: 412,
    title: `Test action ${id}`,
    description: 'Fix the item the inspection flagged.',
    priority: 'medium',
    status: 'open',
    assigned_to: 7,
    assigned_name: 'Test Person 7',
    due_date: '2026-12-05',
    completed_at: null,
    created_by: 2,
    creator_name: 'Test Person 2',
    created_at: '2026-11-20 08:30:00',
    ...over,
  };
}

export function rawActionComment(id: number, over: Row = {}): Row {
  return {
    id,
    action_id: 1,
    user_id: 7,
    comment: `Test comment ${id}`,
    created_at: '2026-11-21 09:00:00',
    user_name: 'Test Person 7',
    ...over,
  };
}

/** A photo of an action itself (`ca_action_photos`). The linked question's inspection photos carry `source: "inspection"`. */
export function rawActionPhoto(id: number, over: Row = {}): Row {
  return {
    id,
    action_id: 1,
    file_path: `${FILE}photos/actions/test-${id}.jpg`,
    caption: null,
    created_at: '2026-11-21 09:00:00',
    ...over,
  };
}

export function rawIssue(id: number, over: Row = {}): Row {
  return {
    id,
    title: `Test issue ${id}`,
    description: 'Something that needs attention.',
    category: 'maintenance',
    priority: 'high',
    status: 'open',
    location_id: 1,
    location_name: 'Main kitchen',
    reported_by: 7,
    reporter_name: 'Test Person 7',
    assigned_to: null,
    assigned_name: null,
    due_date: null,
    created_at: '2026-11-21 10:00:00',
    resolved_at: null,
    ...over,
  };
}

export function rawIssueComment(id: number, over: Row = {}): Row {
  return {
    id,
    issue_id: 1,
    user_id: 7,
    comment: `Test issue comment ${id}`,
    created_at: '2026-11-21 10:30:00',
    user_name: 'Test Person 7',
    ...over,
  };
}

export function rawIssuePhoto(id: number, over: Row = {}): Row {
  return {
    id,
    issue_id: 1,
    file_path: `${FILE}photos/issues/test-${id}.jpg`,
    caption: '',
    created_at: '2026-11-21 10:00:00',
    ...over,
  };
}

export function rawInvestigation(id: number, over: Row = {}): Row {
  return {
    id,
    title: `Test investigation ${id}`,
    issue_id: null,
    description: 'What happened, as it was first reported.',
    severity: 'medium',
    status: 'open',
    lead_user_id: 7,
    root_cause_category: null,
    root_cause_description: null,
    corrective_actions_json: null,
    resolution: null,
    created_by: 2,
    created_at: '2026-11-21 11:00:00',
    updated_at: '2026-11-21 11:00:00',
    lead_name: 'Test Person 7',
    issue_title: null,
    ...over,
  };
}

export function rawEvidence(id: number, over: Row = {}): Row {
  return {
    id,
    investigation_id: 1,
    file_path: `${FILE}evidence/test-${id}.pdf`,
    description: 'Test evidence',
    uploaded_by: 7,
    created_at: '2026-11-21 11:30:00',
    uploader_name: 'Test Person 7',
    ...over,
  };
}

/**
 * An inspection as `get_inspection` answers it: the row of the core's fixture, with two sections. The first holds question 412 (a Yes/No
 * question answered "No", with a photo) and question 413; the second holds question 511.
 */
export function rawInspectionDetail(id: number, over: Row = {}): Row {
  return {
    ...rawInspection(id, { title: 'Manager on Duty - 21 Nov 2026', status: 'completed', started_at: '2026-11-21 09:30:00', completed_at: '2026-11-21 10:10:00' }),
    ...over,
    sections: [
      {
        id: 11,
        template_id: 1,
        name: 'Kitchen',
        sort_order: 1,
        repeat_enabled: 0,
        questions: [
          {
            id: 412,
            section_id: 11,
            type: 'yes_no_na',
            label: 'Are the fridge temperatures logged?',
            required: 1,
            scoring_weight: '1.00',
            auto_fail: 0,
            logic_json: null,
            options_json: null,
            sort_order: 1,
            answer: { id: 9001, inspection_id: id, question_id: 412, section_id: 11, answer_value: 'No', score: '0.00', is_flagged: 1, notes: 'Log sheet missing for two days', created_at: '2026-11-21 09:40:00' },
            answer_value: 'No',
            answer_score: '0.00',
            answer_notes: 'Log sheet missing for two days',
            is_flagged: 1,
            photos: [{ id: 61, inspection_id: id, question_id: 412, answer_id: 9001, file_path: `${FILE}photos/inspections/test-61.jpg`, caption: '', created_at: '2026-11-21 09:41:00' }],
          },
          { id: 413, section_id: 11, type: 'text', label: 'Any other remarks?', required: 0, scoring_weight: '1.00', auto_fail: 0, logic_json: null, options_json: null, sort_order: 2, answer: null, answer_value: null, answer_score: null, answer_notes: null, is_flagged: 0, photos: [] },
        ],
      },
      { id: 12, template_id: 1, name: 'Stores', sort_order: 2, repeat_enabled: 0, questions: [{ id: 511, section_id: 12, type: 'yes_no_na', label: 'Are the store doors locked?', required: 1, scoring_weight: '1.00', auto_fail: 0, logic_json: null, options_json: null, sort_order: 1, answer: null, answer_value: null, answer_score: null, answer_notes: null, is_flagged: 0, photos: [] }] },
    ],
  };
}
