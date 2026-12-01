/**
 * The one `save_template` payload (acceptance 3): built from a template the way the website's builder sends it, key for key.
 *
 * The expected payload below is the structure of the website's own save, read from `template_builder.blade.php` (the view loads
 * `public/audit/js/template-builder.js`; its `save()` is lines 909-932) and from `AuditController::saveTemplate` (lines 702-796).
 */
import { adoptIds, buildSavePayload, refusalTargets, rowShape, sameRows, sameTemplate, toBuilderState, validateTemplate } from '../builder/payload';
import { addQuestion, addSection, emptyTemplate, moveQuestionToSection, moveSectionTo } from '../builder/reducer';
import type { BuilderState } from '../builder/types';

/** The responses of a Yes / No / N/A question, as the website's builder stores them. */
const RESPONSES = {
  options: ['Yes', 'No', 'N/A'],
  scoring_enabled: true,
  scores: { Yes: 1, No: 0, 'N/A': 1 },
  colors: { Yes: '#04BFAE', No: '#E53935', 'N/A': '#888' },
  flagged: { No: true },
};

const LOGIC = { enabled: true, condition: 'any', action: 'show', rules: [{ question_id: 101, operator: 'equals', value: 'No' }] };

/** A template as `get_template` answers it: snake_case keys, a DECIMAL as text, flags as 0 and 1, an empty JSON object as `[]`. */
function templateFromServer(): Record<string, unknown> {
  return {
    id: 7,
    name: 'Room checklist',
    description: 'Walk every villa.',
    category: 'Housekeeping',
    icon_color: '#04BFAE',
    created_by: 3,
    is_published: 1,
    is_archived: 0,
    version: 3,
    scoring_enabled: 1,
    auto_fail_enabled: 0,
    created_at: '2026-11-01 08:00:00',
    updated_at: '2026-11-20 09:30:00',
    sections: [
      {
        id: 11,
        template_id: 7,
        name: 'Arrival',
        sort_order: 0,
        repeat_enabled: 0,
        created_at: '2026-11-01 08:00:00',
        questions: [
          {
            id: 101,
            section_id: 11,
            type: 'yes_no_na',
            label: 'Is the door clean?',
            required: 1,
            scoring_weight: '1.00',
            auto_fail: 1,
            logic_json: null,
            options_json: RESPONSES,
            sort_order: 0,
            created_at: '2026-11-01 08:00:00',
          },
          {
            id: 102,
            section_id: 11,
            type: 'slider',
            label: 'How full is the minibar?',
            required: 0,
            scoring_weight: 2.5,
            auto_fail: 0,
            logic_json: LOGIC,
            options_json: { min: 0, max: 10, step: 1 },
            sort_order: 1,
            created_at: '2026-11-01 08:00:00',
          },
        ],
      },
      { id: 12, template_id: 7, name: 'Departure', sort_order: 1, repeat_enabled: 1, created_at: '2026-11-01 08:00:00', questions: [] },
      { id: 13, template_id: 7, name: '', sort_order: 2, repeat_enabled: 0, created_at: '2026-11-01 08:00:00', questions: [{ id: 104, section_id: 13, type: 'text', label: '', required: 0, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: [], sort_order: 0, created_at: '2026-11-01 08:00:00' }] },
    ],
  };
}

/** Every key of a value, nested: what "the same payload" means when the website sends it and the app sends it. */
function keyTree(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(keyTree);
  if (typeof value === 'object' && value !== null) {
    const tree: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) tree[key] = keyTree(inner);
    return tree;
  }
  return null;
}

/**
 * The website's own `save()` object for the template above, key for key and value for value (template-builder.js lines 909-932).
 * One value is written as the app sends it: the website passes the weight column's text "1.00" back as it came, the app sends 1.
 */
const WEBSITE_PAYLOAD = {
  id: 7,
  name: 'Room checklist',
  description: 'Walk every villa.',
  category: 'Housekeeping',
  icon_color: '#04BFAE',
  sections: [
    {
      id: 11,
      name: 'Arrival',
      sort_order: 0,
      repeat_enabled: 0,
      questions: [
        { id: 101, type: 'yes_no_na', label: 'Is the door clean?', required: 1, scoring_weight: 1, auto_fail: 1, logic_json: null, options_json: RESPONSES, sort_order: 0 },
        { id: 102, type: 'slider', label: 'How full is the minibar?', required: 0, scoring_weight: 2.5, auto_fail: 0, logic_json: LOGIC, options_json: { min: 0, max: 10, step: 1 }, sort_order: 1 },
      ],
    },
    { id: 12, name: 'Departure', sort_order: 1, repeat_enabled: 1, questions: [] },
    { id: 13, name: 'Section 3', sort_order: 2, repeat_enabled: 0, questions: [{ id: 104, type: 'text', label: 'Untitled Question', required: 0, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: null, sort_order: 0 }] },
  ],
};

describe('the save payload', () => {
  const state = toBuilderState(templateFromServer());
  const payload = buildSavePayload(state);

  it('has exactly the keys the website sends, in the same nesting and the same order', () => {
    expect(keyTree(payload)).toEqual(keyTree(WEBSITE_PAYLOAD));
    expect(Object.keys(payload)).toEqual(['id', 'name', 'description', 'category', 'icon_color', 'sections']);
    expect(Object.keys(payload.sections[0])).toEqual(['id', 'name', 'sort_order', 'repeat_enabled', 'questions']);
    expect(Object.keys(payload.sections[0].questions[0])).toEqual(['id', 'type', 'label', 'required', 'scoring_weight', 'auto_fail', 'logic_json', 'options_json', 'sort_order']);
  });

  it('carries the same values: a blank section name and a blank question get the website stand-ins, and the order is the place in the list', () => {
    expect(payload).toEqual(WEBSITE_PAYLOAD);
  });

  it('sends the local ids as 0 and trims the name, as the website does, for a template that is not saved yet', () => {
    let fresh: BuilderState = { ...emptyTemplate(), name: '  Pool checklist  ', sections: [] };
    fresh = addSection(fresh).state;
    const arrival = fresh.sections[0];
    fresh = addQuestion(fresh, arrival.key).state;
    expect(buildSavePayload(fresh)).toEqual({
      id: 0,
      name: 'Pool checklist',
      description: '',
      category: '',
      icon_color: '#F3955F',
      sections: [{ id: 0, name: 'Section 1', sort_order: 0, repeat_enabled: 0, questions: [{ id: 0, type: 'yes_no_na', label: 'Untitled Question', required: 0, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: null, sort_order: 0 }] }],
    });
  });

  it('numbers the places again after a move, and keeps every id with its own section', () => {
    const [first, second, third] = state.sections;
    const moved = moveSectionTo(state, third.key, 0);
    expect(buildSavePayload(moved).sections.map((section) => [section.id, section.name, section.sort_order])).toEqual([
      [13, 'Section 1', 0],
      [11, 'Arrival', 1],
      [12, 'Departure', 2],
    ]);
    expect(moved.sections[2].key).toBe(second.key);
    expect(moved.sections[1].key).toBe(first.key);
  });
});

describe('reading a template from the server', () => {
  it('gives every section and question a key of its own, and reads numbers and flags either way', () => {
    const state = toBuilderState(templateFromServer());
    expect(state.sections.map((section) => section.key)).toEqual(['sec-11', 'sec-12', 'sec-13']);
    const [first] = state.sections;
    expect(first.questions.map((question) => question.key)).toEqual(['q-101', 'q-102']);
    expect(first.questions[0]).toMatchObject({ id: 101, type: 'yes_no_na', required: true, auto_fail: true, scoring_weight: 1 });
    expect(first.questions[1].scoring_weight).toBe(2.5);
    expect(state.sections[1].repeat_enabled).toBe(true);
    expect(state.id).toBe(7);
  });

  it("turns the `[]` of an empty JSON object into nothing, so the website's `|| null` rule sends null", () => {
    const state = toBuilderState(templateFromServer());
    expect(state.sections[2].questions[0].options).toBeNull();
  });

  it('keeps keys it does not know inside options and logic, and a question type it does not know', () => {
    const state = toBuilderState({
      id: 1,
      name: 'X',
      sections: [{ id: 1, name: 'S', questions: [{ id: 1, type: 'rating', label: 'Rate it', options_json: { options: ['a'], future_key: { deep: [1, 2] } }, logic_json: { enabled: true, condition: 'all', rules: [], extra: 1 } }] }],
    });
    const question = state.sections[0].questions[0];
    expect(question.type).toBe('rating');
    expect(question.options).toEqual({ options: ['a'], future_key: { deep: [1, 2] } });
    expect(question.logic).toEqual({ enabled: true, condition: 'all', rules: [], extra: 1 });
    expect(buildSavePayload(state).sections[0].questions[0]).toMatchObject({ type: 'rating', options_json: { options: ['a'], future_key: { deep: [1, 2] } } });
  });

  it('starts a new template the way the website does: no id, one empty first section', () => {
    expect(emptyTemplate()).toEqual({
      id: null,
      name: '',
      description: '',
      category: '',
      icon_color: '#F3955F',
      sections: [{ key: 'sec-new-1', id: null, name: 'Section 1', repeat_enabled: false, questions: [] }],
    });
  });
});

describe('what is checked before anything is sent', () => {
  it('asks for a name, because the server fails on a template without one', () => {
    expect(validateTemplate({ ...emptyTemplate(), name: '   ' })).toEqual([{ message: 'Please enter a template name.' }]);
  });

  it('asks for at least one section', () => {
    expect(validateTemplate({ ...emptyTemplate(), name: 'Pool', sections: [] })).toEqual([{ message: 'A template needs at least one section.' }]);
  });

  it('names the question whose scoring weight the column cannot hold', () => {
    const base = toBuilderState(templateFromServer());
    const [first] = base.sections;
    const bad: BuilderState = { ...base, sections: [{ ...first, questions: [{ ...first.questions[0], scoring_weight: Number.NaN }, first.questions[1]] }, ...base.sections.slice(1)] };
    expect(validateTemplate(bad)).toEqual([{ message: 'The scoring weight must be a number from 0 to 999.99.', section: 'sec-11', question: 'q-101' }]);
    // 0 is a real weight (a question that carries no points), so it does not stop a save. A weight below 0 does.
    expect(validateTemplate({ ...base, sections: [{ ...first, questions: [{ ...first.questions[0], scoring_weight: 0 }, first.questions[1]] }, ...base.sections.slice(1)] })).toEqual([]);
    expect(validateTemplate({ ...base, sections: [{ ...first, questions: [{ ...first.questions[0], scoring_weight: -1 }, first.questions[1]] }, ...base.sections.slice(1)] })).toHaveLength(1);
    const heavy: BuilderState = { ...base, sections: [{ ...first, questions: [{ ...first.questions[0], scoring_weight: 1000 }, first.questions[1]] }, ...base.sections.slice(1)] };
    expect(validateTemplate(heavy)[0]).toMatchObject({ question: 'q-101' });
    expect(validateTemplate(base)).toEqual([]);
  });

  it('keeps a weight of 0 read from the server: the "0.00" of the column goes out as 0, and a new question starts at 1', () => {
    const state = toBuilderState({
      id: 9,
      name: 'Minibar checklist',
      sections: [{ id: 31, name: 'Room', questions: [{ id: 301, type: 'text', label: 'Room status', scoring_weight: '0.00' }, { id: 302, type: 'yes_no_na', label: 'Is the fridge full?', scoring_weight: '1.00' }] }],
    });
    expect(state.sections[0].questions[0].scoring_weight).toBe(0);
    expect(validateTemplate(state)).toEqual([]);
    const payload = buildSavePayload(state);
    expect(payload.sections[0].questions.map((question) => question.scoring_weight)).toEqual([0, 1]);
    const added = addQuestion(state, 'sec-31').state;
    expect(buildSavePayload(added).sections[0].questions[2]?.scoring_weight).toBe(1);
  });

  it('names a question with two responses of the same name, or one without a name, because an answer is matched by the response text', () => {
    const base = toBuilderState({
      id: 5,
      name: 'Pool',
      sections: [{ id: 1, name: 'S', questions: [{ id: 9, type: 'checkbox', label: 'Pick', options_json: { options: ['Clean', 'Clean', ' '] } }] }],
    });
    const problems = validateTemplate(base);
    expect(problems.map((problem) => [problem.section, problem.question])).toEqual([
      ['sec-1', 'q-9'],
      ['sec-1', 'q-9'],
    ]);
    expect(problems.map((problem) => problem.message)).toEqual(['Two responses have the same name. Give each one its own name.', 'Give every response a name.']);
  });
});

describe('a payload the server refuses', () => {
  const state = toBuilderState(templateFromServer());

  it('finds the section a field names by its place in the payload', () => {
    expect(refusalTargets({ 'sections.1.name': 'bad' }, state)).toEqual({ sections: ['sec-12'], questions: [] });
    expect(refusalTargets({ 'sections[2]': 'bad' }, state)).toEqual({ sections: ['sec-13'], questions: [] });
  });

  it('finds the question a field names by its place, inside its section', () => {
    expect(refusalTargets({ 'sections.0.questions.1.label': 'bad' }, state)).toEqual({ sections: [], questions: ['q-102'] });
    expect(refusalTargets({ 'sections[0].questions[0].options_json': 'bad' }, state)).toEqual({ sections: [], questions: ['q-101'] });
  });

  it('finds a question by the id the server knows, and nothing when the field is the template itself, a place that does not exist or a question not saved yet', () => {
    expect(refusalTargets({ 'question.102': 'bad', 'questions.101': 'bad' }, state)).toEqual({ sections: [], questions: ['q-102', 'q-101'] });
    expect(refusalTargets({ name: 'bad', sections: 'bad', 'sections.9': 'bad', 'sections.0.questions.7': 'bad', 'questions.0': 'bad', question_id: 'bad' }, state)).toEqual({
      sections: [],
      questions: [],
    });
    expect(refusalTargets(undefined, state)).toEqual({ sections: [], questions: [] });
  });
});

describe('what the server holds after a save', () => {
  const base = toBuilderState(templateFromServer());
  const added = addSection(addQuestion(base, 'sec-11').state).state;

  /** What `get_template` answers once the dispatcher stored a state's payload: the same rows, each one sent without an id with the id it got. */
  function answered(state: BuilderState): Record<string, unknown> {
    let sectionId = 500;
    let questionId = 5000;
    const payload = buildSavePayload(state);
    return {
      ...payload,
      sections: payload.sections.map((section) => ({
        id: section.id === 0 ? (sectionId += 1) : section.id,
        name: section.name,
        repeat_enabled: section.repeat_enabled,
        questions: section.questions.map((question) => ({ ...question, id: question.id === 0 ? (questionId += 1) : question.id })),
      })),
    };
  }

  it('counts the questions of each section, and two templates with the same rows have the same shape', () => {
    expect(rowShape(base)).toEqual([2, 0, 1]);
    expect(rowShape(added)).toEqual([3, 0, 1, 0]);
    expect(sameRows(added, toBuilderState(answered(added)))).toBe(true);
    expect(sameRows(added, base)).toBe(false);
    // The same number of questions, in other sections: another shape.
    expect(sameRows(base, moveQuestionToSection(base, 'sec-11', 'q-101', 'sec-12'))).toBe(false);
    // Another order is another shape too.
    expect(sameRows(base, moveSectionTo(base, 'sec-13', 0))).toBe(false);
  });

  it('gives the rows sent as new the ids the server gave them, row for row, and keeps the local keys and later text', () => {
    const read = toBuilderState(answered(added));
    const later = { ...added, name: 'Typed while the save was on its way' };
    const adopted = adoptIds(later, added, read);
    expect(adopted).not.toBeNull();
    expect(adopted?.name).toBe('Typed while the save was on its way');
    expect(adopted?.sections.map((section) => [section.key, section.id])).toEqual([
      ['sec-11', 11],
      ['sec-12', 12],
      ['sec-13', 13],
      ['sec-new-1', 501],
    ]);
    expect(adopted?.sections[0]?.questions.map((question) => [question.key, question.id])).toEqual([
      ['q-101', 101],
      ['q-102', 102],
      ['q-new-1', 5001],
    ]);
    // A copy without the rows that were sent, or a draft whose rows moved since: nothing can be adopted.
    expect(adoptIds(added, added, base)).toBeNull();
    expect(adoptIds(moveSectionTo(later, 'sec-13', 0), added, read)).toBeNull();
  });

  it('knows the template the server holds by its fields, with the ids left out and an empty JSON object read as an empty list', () => {
    expect(sameTemplate(added, toBuilderState(answered(added)))).toBe(true);
    // The payload trims the name, as the website does.
    expect(sameTemplate({ ...added, name: ' Room checklist ' }, toBuilderState(answered(added)))).toBe(true);
    // The ids are not part of it: a copy with ids is the same template as the one sent without them.
    expect(sameTemplate(added, adoptIds(added, added, toBuilderState(answered(added))) ?? base)).toBe(true);
    expect(sameTemplate({ ...added, name: 'Another name' }, toBuilderState(answered(added)))).toBe(false);
    expect(sameTemplate(added, base)).toBe(false);

    // A question whose `flagged` is an empty object goes out as `{}` and comes back as `[]` (the gateway decodes it with PHP).
    const [first] = base.sections;
    const own = { options: ['A', 'B'], scoring_enabled: true, scores: { A: 1, B: 0 }, colors: { A: '#04BFAE', B: '#E53935' }, flagged: {} };
    const withEmpty: BuilderState = { ...base, sections: [{ ...first, questions: [{ ...first.questions[0], options: own }] }, ...base.sections.slice(1)] };
    const answer = answered(withEmpty);
    const [section] = answer.sections as { questions: Record<string, unknown>[] }[];
    const [question] = section.questions;
    const asPhpDecodesIt = { ...answer, sections: [{ ...(answer.sections as Record<string, unknown>[])[0], questions: [{ ...question, options_json: { ...own, flagged: [] } }] }, ...(answer.sections as Record<string, unknown>[]).slice(1)] };
    expect(sameTemplate(withEmpty, toBuilderState(asPhpDecodesIt))).toBe(true);
    // A question without responses is not the same template.
    expect(sameTemplate(withEmpty, { ...withEmpty, sections: [{ ...first, questions: [{ ...first.questions[0], options: null }] }, ...base.sections.slice(1)] })).toBe(false);
  });
});
