/**
 * Reading a template with its sections and questions (acceptance 1 and 2: what the list and the builder are given).
 */
import { parseTemplateDetail, questionCount } from '../schemas';
import { YES_NO_NA, poolTemplate, question, section } from '../testing/portal';

describe('a template from get_template', () => {
  it('reads the columns, and the sections with their questions in the answer order', () => {
    const template = parseTemplateDetail({ template: poolTemplate() }.template);
    expect(template).not.toBeNull();
    expect(template).toMatchObject({ id: 7, name: 'Pool safety check', is_published: true, is_archived: false, version: 3, category: 'Operations' });
    expect(template?.sections.map((own) => [own.id, own.name])).toEqual([
      [11, 'Before opening'],
      [12, 'During the day'],
      [13, 'Closing'],
    ]);
    expect(template?.sections[0]?.questions.map((own) => [own.id, own.type])).toEqual([
      [101, 'yes_no_na'],
      [102, 'checkbox'],
    ]);
    expect(questionCount(template ?? { sections: [] })).toBe(4);
  });

  it('reads a flag and a number either way, and keeps a question options as they are', () => {
    const template = parseTemplateDetail({ id: '9', name: 'X', is_published: '0', version: '12', sections: [{ id: 1, name: 'S', questions: [{ id: 2, type: 'yes_no_na', label: 'Q', options_json: YES_NO_NA }] }] });
    expect(template).toMatchObject({ id: 9, is_published: false, version: 12 });
    expect(template?.sections[0]?.questions[0]?.options_json).toEqual(YES_NO_NA);
  });

  it('is no template without an id, and has no sections without a list', () => {
    expect(parseTemplateDetail({ name: 'No id' })).toBeNull();
    expect(parseTemplateDetail(null)).toBeNull();
    expect(parseTemplateDetail({ id: 3, name: 'Empty', sections: 'nope' })?.sections).toEqual([]);
    expect(parseTemplateDetail({ id: 3, name: 'Odd', sections: [{ id: 1, name: 'A' }, 'junk', null] })?.sections).toHaveLength(1);
    expect(parseTemplateDetail({ id: 3, name: 'Odd', sections: [{ id: 1, name: 'A', questions: [question(5, 'text', 'T'), 7] }] })?.sections[0]?.questions).toHaveLength(1);
  });
});

describe('the rows of the tests', () => {
  it('are made-up people only and answer as the website does', () => {
    const template = poolTemplate(8, { name: 'Test template' }, [section(1, 'S', [question(1, 'text', 'Q')])]);
    expect(template.name).toBe('Test template');
    expect(template.sections).toHaveLength(1);
  });
});
