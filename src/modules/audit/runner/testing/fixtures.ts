/**
 * A made-up inspection for the tests of the runner and the report (task C-APP-AUD-02), shaped as `get_inspection` answers it
 * (the website's key names, flags as 0 and 1, dates as "Y-m-d H:i:s"). Every person and place in it is made up.
 *
 * This file imports nothing of the app, so a pure test can use it too.
 */
import type { Row } from '../../core/testing/fixtures';

export const INSPECTION_ID = 1;

/** The questions of the first section, in the template's order; the first five are what the offline test answers. */
export const QUESTIONS: Row[] = [
  { id: 101, section_id: 10, type: 'yes_no_na', label: 'Are the steps clean?', required: 1, scoring_weight: '1.00', auto_fail: 0, sort_order: 1 },
  { id: 102, section_id: 10, type: 'yes_no_na', label: 'Is the rail fixed?', required: 0, scoring_weight: '1.00', auto_fail: 1, sort_order: 2 },
  { id: 103, section_id: 10, type: 'text', label: 'Which door is this?', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 3, options_json: { placeholder: 'Door name' } },
  { id: 104, section_id: 11, type: 'number', label: 'Fridge temperature', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 1, options_json: { unit: 'C' } },
  { id: 105, section_id: 11, type: 'checkbox', label: 'Items present', required: 0, scoring_weight: '1.00', auto_fail: 0, sort_order: 2, options_json: { options: ['Kettle', 'Iron', 'Safe'] } },
  { id: 106, section_id: 11, type: 'dropdown', label: 'Condition of the sofa', required: 0, scoring_weight: '2.00', auto_fail: 0, sort_order: 3, options_json: { options: ['Good', 'Fair', 'Poor'], scores: { Good: 1, Fair: '0.5' }, flagged: { Poor: true } } },
  { id: 107, section_id: 11, type: 'date', label: 'Service date', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 4 },
  { id: 108, section_id: 11, type: 'datetime', label: 'Checked at', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 5 },
  { id: 109, section_id: 11, type: 'slider', label: 'Cleanliness, 0 to 5', required: 0, scoring_weight: '1.00', auto_fail: 0, sort_order: 6, options_json: { min: 0, max: 5, step: 1 } },
  { id: 110, section_id: 11, type: 'photo', label: 'Take a photo of the minibar', required: 1, scoring_weight: '0.00', auto_fail: 0, sort_order: 7 },
  { id: 111, section_id: 11, type: 'signature', label: 'Sign for the room', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 8 },
  { id: 112, section_id: 11, type: 'snagging', label: 'Snags found', required: 0, scoring_weight: '1.00', auto_fail: 0, sort_order: 9 },
  { id: 113, section_id: 11, type: 'snagging_choice', label: 'Each snag, with a choice', required: 0, scoring_weight: '1.00', auto_fail: 0, sort_order: 10, options_json: { options: ['Fixed', 'Open'], scores: { Fixed: 1 } } },
  { id: 114, section_id: 11, type: 'checkbox_timed', label: 'Timed checks', required: 0, scoring_weight: '1.00', auto_fail: 0, sort_order: 11, options_json: { options: ['Cleaned', 'Checked'] } },
  { id: 115, section_id: 11, type: 'section_header', label: 'Balcony', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 12 },
  { id: 116, section_id: 11, type: 'instruction', label: 'Check the lock last.', required: 0, scoring_weight: '0.00', auto_fail: 0, sort_order: 13 },
  {
    id: 117,
    section_id: 11,
    type: 'yes_no_na',
    label: 'Was the step repaired?',
    required: 0,
    scoring_weight: '1.00',
    auto_fail: 0,
    sort_order: 14,
    // Shown only when the steps were not clean (question 101 answered No).
    logic_json: { enabled: true, condition: 'all', action: 'show', rules: [{ question_id: 101, operator: 'equals', value: 'No' }] },
  },
];

/** A question as `get_inspection` gives it: unanswered, with no photos. */
export function unanswered(question: Row): Row {
  return { answer: null, answer_value: null, answer_score: null, answer_notes: null, is_flagged: 0, photos: [], ...question };
}

/** The inspection of the runner tests. `over` changes it (a status, a score, answers of some questions). */
export function rawRunnerInspection(over: Row = {}): Row {
  return {
    id: INSPECTION_ID,
    template_id: 1,
    template_version: 1,
    title: 'Test template - 24 Nov 2026',
    template_name: 'Test template',
    inspector_id: 7,
    inspector_name: 'Test Inspector',
    location_id: 2,
    location_name: 'Test Villa 101',
    villa_selection: null,
    status: 'in_progress',
    score: null,
    total_points: null,
    earned_points: null,
    started_at: '2026-11-24 09:30:00',
    completed_at: null,
    duration_seconds: null,
    notes: null,
    latitude: null,
    longitude: null,
    snagging_item_count: 0,
    sections: [
      { id: 10, template_id: 1, name: 'Arrival', sort_order: 1, repeat_enabled: 0, questions: QUESTIONS.filter((question) => question.section_id === 10).map(unanswered) },
      { id: 11, template_id: 1, name: 'Room', sort_order: 2, repeat_enabled: 0, questions: QUESTIONS.filter((question) => question.section_id === 11).map(unanswered) },
    ],
    signatures: [],
    actions: [],
    template_question_count: QUESTIONS.length,
    stale_answer_count: 0,
    ...over,
  };
}

/** The inspection once it is completed and scored, with a few answers, a photo and a signature. */
export function rawCompletedInspection(over: Row = {}): Row {
  const base = rawRunnerInspection();
  const sections = (base.sections as Row[]).map((section) => ({
    ...section,
    questions: (section.questions as Row[]).map((question) => {
      if (question.id === 101) return { ...question, answer_value: 'Yes', answer_score: '1.00', answer_notes: null, is_flagged: 0 };
      if (question.id === 102) {
        return {
          ...question,
          answer_value: 'No',
          answer_score: '0.00',
          answer_notes: 'Rail is loose',
          is_flagged: 1,
          photos: [{ id: 50, answer_id: 9, inspection_id: INSPECTION_ID, question_id: 102, file_path: 'https://portal.example.test/audit/photos/rail.jpg', caption: null, created_at: '2026-11-24 09:40:00' }],
        };
      }
      if (question.id === 105) return { ...question, answer_value: '0||2', answer_score: '2.00', answer_notes: null, is_flagged: 0 };
      if (question.id === 103) return { ...question, answer_value: 'Test Door 2', answer_notes: null, is_flagged: 0 };
      return question;
    }),
  }));
  return {
    ...base,
    status: 'completed',
    score: '88.00',
    total_points: '8.00',
    earned_points: '7.04',
    completed_at: '2026-11-24 10:15:00',
    duration_seconds: 2700,
    sections,
    signatures: [{ id: 5, inspection_id: INSPECTION_ID, signer_name: 'Test Inspector', signer_role: 'Inspector', file_path: 'https://portal.example.test/audit/signatures/sig.png', signed_at: '2026-11-24 10:15:00' }],
    actions: [{ id: 30, answer_id: 102, title: 'Tighten the rail', status: 'open', priority: 'high', assigned_to: 7 }],
    ...over,
  };
}
